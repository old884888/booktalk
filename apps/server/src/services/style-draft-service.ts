import { AppError, analyzeProse, buildStyleBriefPrompt, buildStyleDistillPrompt, checkStyleDraft, parseStyleDraft } from '@booktalk/core'
import type { PromptBundle, ProseStats, StyleDraft } from '@booktalk/core'
import { createLlmClient } from '@booktalk/providers'
import type { CostEstimate, LlmClient, ProviderConfig } from '@booktalk/providers'

import { readChapterFile, readIndex } from '../books/storage'
import type { Logger } from '../log/logger'
import type { ProviderStore } from '../settings/provider-store'
import { costOf } from './pricing'

/** 每段最多给多少字；六段加起来约 6000 字 */
const PASSAGE_CHARS = 1_000
const PASSAGE_COUNT = 6
/** 比这还短的章多半是"故事引申""现实链接"这类小标题，取它等于没取到正文 */
const MIN_CHAPTER_CHARS = 300

/**
 * 前言、推荐序、目录这些不是正文：拿它们去学文风，学到的是"别人夸这本书"的腔调。
 * 允许"珍藏版序言""XX版前言"这类带前缀的写法，所以按"标题里有没有这几个词"判，
 * 但只对短标题生效，免得把正文里带"序言"二字的章也跳掉。
 */
const FRONT_MATTER_WORDS = /序言|前言|写在前面|推荐序|译者序|译序|自序|代序|出版说明|目录|内容简介|内容提要|作者简介|版权|致谢|扉页|折页|献词|导读|附录|插图/
const FRONT_MATTER_EXACT = /^(序|跋|后记|尾声|结语|附录|番外|楔子|引子)$/

/** 哪些标题算前置/后置材料（导出给测试用，读代码的人也能一眼看到规则） */
export function isFrontMatter(title: string): boolean {
  const trimmed = title.trim()
  if (trimmed.length === 0 || trimmed.length > 20) return false
  return FRONT_MATTER_WORDS.test(trimmed) || FRONT_MATTER_EXACT.test(trimmed)
}

export interface StyleDraftDeps {
  dataDir: string
  providers: ProviderStore
  logger: Logger
  /** 测试注入用；生产走 createLlmClient */
  clientFactory?: (config: ProviderConfig) => LlmClient
}

export interface StyleDraftInput {
  /** 用户描述；与 bookId 二选一，brief 优先 */
  brief?: string | undefined
  /** 从这本书取样，反推写法 */
  bookId?: string | undefined
  providerId?: string | undefined
}

/** 取样用了哪几段：界面上要能看见"学的是哪几章"，不然用户没法判断学歪了没有 */
export interface StyleDraftPassage {
  idx: number
  title: string
  chars: number
}

export type StyleDraftSource =
  | { kind: 'brief' }
  | {
      kind: 'book'
      bookTitle: string
      chars: number
      passages: StyleDraftPassage[]
      skippedFrontMatter: number
      /** 样本的写法体检：界面上显示，让用户能核对卡里的判断 */
      stats: ProseStats
    }

export interface StyleDraftOutput {
  card: StyleDraft
  provider: { id: string; name: string; model: string }
  usage: { input: number; output: number }
  cost: CostEstimate | null
  ms: number
  source: StyleDraftSource
  /** 机械体检发现的问题（样例照抄、出现书名、手法只有形容词） */
  warnings: string[]
}

interface ResolvedSource {
  bundle: PromptBundle
  meta: StyleDraftSource
  /** 有原文时用来做机械体检（样例有没有照抄） */
  check?: { excerpt: string; bookTitle?: string | undefined; author?: string | undefined }
}

/**
 * AI 起草风格卡：一句描述，或者从一本书里取样。
 * 只产出草稿，落库必须经过用户确认——模型写的配方经常能看但不好用。
 */
export async function draftStyleCard(deps: StyleDraftDeps, input: StyleDraftInput): Promise<StyleDraftOutput> {
  const provider = input.providerId ? deps.providers.getFull(input.providerId) : deps.providers.first()
  if (!provider) {
    throw new AppError('E_LLM_NOT_CONFIGURED', '还没有配置模型接口，先去设置里填一个', { retriable: false })
  }

  const source = await resolveSource(deps, input)
  const client = (deps.clientFactory ?? createLlmClient)(provider)
  const started = Date.now()

  try {
    const response = await client.chat({
      model: provider.model,
      messages: source.bundle.messages,
      temperature: source.bundle.temperature,
      maxTokens: source.bundle.maxTokens,
      // 不强制 response_format：部分 OpenAI 兼容端点不支持，会直接 400。
      // 提示词已经要求只输出 JSON，解析器也负责剥代码块和前后废话。
      jsonMode: false,
    })
    const parsed = parseStyleDraft(response.text)
    const checked = source.check === undefined ? { draft: parsed, warnings: [] } : checkStyleDraft(parsed, source.check)
    deps.logger.info('风格卡起草完成', {
      kind: source.meta.kind,
      bookId: input.bookId ?? null,
      warnings: checked.warnings.length,
      ms: Date.now() - started,
    })
    return {
      card: checked.draft,
      provider: { id: provider.id, name: provider.name, model: provider.model },
      usage: response.usage,
      cost: costOf(provider, response.usage),
      ms: Date.now() - started,
      source: source.meta,
      warnings: checked.warnings,
    }
  } catch (error) {
    deps.logger.warn('风格卡起草失败', {
      kind: source.meta.kind,
      code: error instanceof AppError ? error.code : 'E_UNKNOWN',
      message: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}

async function resolveSource(deps: StyleDraftDeps, input: StyleDraftInput): Promise<ResolvedSource> {
  const brief = input.brief?.trim() ?? ''
  if (brief !== '') {
    return { bundle: buildStyleBriefPrompt({ brief }), meta: { kind: 'brief' } }
  }
  if (!input.bookId) {
    throw new AppError('E_PARSE_INPUT', '先写一句你想要的风格，或者选一本书')
  }
  const sample = await sampleBook(deps.dataDir, input.bookId)
  const stats = analyzeProse(sample.text)
  return {
    bundle: buildStyleDistillPrompt({ excerpt: sample.text, stats }),
    meta: {
      kind: 'book',
      bookTitle: sample.title,
      chars: sample.text.length,
      passages: sample.passages,
      skippedFrontMatter: sample.skippedFrontMatter,
      stats,
    },
    check: {
      excerpt: sample.text,
      ...(sample.title === '' ? {} : { bookTitle: sample.title }),
      ...(sample.author === '' ? {} : { author: sample.author }),
    },
  }
}

interface BookSample {
  title: string
  author: string
  text: string
  passages: StyleDraftPassage[]
  /** 因为看着像前言/目录而被跳过的章数 */
  skippedFrontMatter: number
}

/**
 * 取样：从**正文**的六个不同位置各取一段，而不是抱着开头六千字不放。
 * 一本 26 章的书，开头常常是推荐序和目录——只学那里，学到的是别人夸这本书的腔调。
 */
async function sampleBook(dataDir: string, bookId: string): Promise<BookSample> {
  const index = await readIndex(dataDir, bookId)
  if (index.chapters.length === 0) throw new AppError('E_PARSE_INPUT', '这本书没有章节')

  const body = index.chapters.filter((chapter) => !isFrontMatter(chapter.title))
  const skippedFrontMatter = index.chapters.length - body.length
  // 太短的章多半是"故事引申""现实链接"这种小标题，取它等于没取到正文
  const substantial = body.filter((chapter) => chapter.charCount >= MIN_CHAPTER_CHARS)
  const pool = substantial.length >= PASSAGE_COUNT ? substantial : body.length > 0 ? body : index.chapters

  const picked = spread(pool, Math.min(PASSAGE_COUNT, pool.length))
  const blocks: string[] = []
  const passages: StyleDraftPassage[] = []

  for (const [offset, chapter] of picked.entries()) {
    const text = await passageOf(dataDir, bookId, chapter.idx, PASSAGE_CHARS)
    if (text === '') continue
    passages.push({ idx: chapter.idx, title: chapter.title, chars: text.length })
    blocks.push(`【片段 ${offset + 1} · 第 ${chapter.idx + 1} 章 ${clip(chapter.title)}】\n${text}`)
  }

  if (blocks.length === 0) throw new AppError('E_PARSE_INPUT', '这本书里没有可分析的正文')
  return {
    title: index.meta.title,
    author: index.meta.author ?? '',
    text: blocks.join('\n\n'),
    passages,
    skippedFrontMatter,
  }
}

/** 均匀挑几章：首尾都取，别全挤在开头 */
function spread<T>(items: readonly T[], count: number): T[] {
  if (count <= 0) return []
  if (items.length <= count) return [...items]
  if (count === 1) return [items[0] as T]
  const step = (items.length - 1) / (count - 1)
  return Array.from({ length: count }, (_, position) => items[Math.round(position * step)] as T)
}

/** 一章里取前面一段正文；标题块、图片、分隔线不进样本 */
async function passageOf(dataDir: string, bookId: string, idx: number, limit: number): Promise<string> {
  const file = await readChapterFile(dataDir, bookId, idx)
  const parts: string[] = []
  let total = 0
  for (const block of file.blocks) {
    if (block.kind !== 'para' && block.kind !== 'quote' && block.kind !== 'list') continue
    const text = block.text.trim()
    if (text === '') continue
    if (total + text.length > limit) {
      if (parts.length === 0) parts.push(text.slice(0, limit))
      break
    }
    parts.push(text)
    total += text.length
  }
  return parts.join('\n\n')
}

function clip(title: string): string {
  const trimmed = title.trim()
  return trimmed.length <= 24 ? trimmed : `${trimmed.slice(0, 24)}…`
}
