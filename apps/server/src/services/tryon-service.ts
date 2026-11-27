import { AppError, buildTryOnPrompt, buildWholeChapterPrompt, isWholeMode, MODE_LABELS } from '@booktalk/core'
import type { RewriteMode, RewriteTuning, StyleCard } from '@booktalk/core'
import { createLlmClient, estimateCost, estimateTokens, timeoutForTokens } from '@booktalk/providers'
import type { CostEstimate, LlmClient, ProviderConfig } from '@booktalk/providers'

import { readChapterFile } from '../books/storage'
import type { ChapterFile } from '../books/storage'
import type { Logger } from '../log/logger'
import type { ProviderStore } from '../settings/provider-store'
import type { StyleResolver } from '../styles/resolve-style'
import { resolveStyle } from '../styles/resolve-style'
import { priceTableOf } from './pricing'

export interface TryOnDeps {
  dataDir: string
  providers: ProviderStore
  logger: Logger
  /** 有它就能用自定义风格卡；不传只认内置卡 */
  styles?: StyleResolver
  /** 测试注入用；生产走 createLlmClient */
  clientFactory?: (config: ProviderConfig) => LlmClient
}

export interface TryOnInput {
  bookId: string
  chapterIdx: number
  styleIds: string[]
  mode?: RewriteMode | undefined
  /** 试穿片段长度，默认 900 字 */
  maxChars?: number | undefined
  providerId?: string | undefined
  /** 高级设置；不传 = 默认行为 */
  tuning?: RewriteTuning | undefined
  /** 浏览器断开时把 4 路试穿一起停掉 */
  signal?: AbortSignal | undefined
}

export interface StyleResult {
  styleId: string
  styleName: string
  ok: boolean
  text: string
  error: string | null
  usage: { input: number; output: number }
  cost: CostEstimate | null
  ms: number
}

export interface TryOnOutput {
  provider: { id: string; name: string; model: string }
  mode: RewriteMode
  modeLabel: string
  sourceChars: number
  original: string
  results: StyleResult[]
}

const DEFAULT_MAX_CHARS = 900
const MAX_STYLES = 4
const DEFAULT_MODE: RewriteMode = 'L2'

export async function runTryOn(deps: TryOnDeps, input: TryOnInput): Promise<TryOnOutput> {
  const styles = resolveStyles(input.styleIds, deps.styles)
  const mode = input.mode ?? DEFAULT_MODE
  const maxChars = Math.min(2_000, Math.max(200, input.maxChars ?? DEFAULT_MAX_CHARS))

  const provider = input.providerId ? deps.providers.getFull(input.providerId) : deps.providers.first()
  if (!provider) {
    throw new AppError('E_LLM_NOT_CONFIGURED', '还没有配置模型接口，先去设置里填一个', { retriable: false })
  }

  const chapter = await readChapterFile(deps.dataDir, input.bookId, input.chapterIdx)
  const original = excerpt(chapter, maxChars)
  if (original.trim() === '') {
    throw new AppError('E_PARSE_INPUT', '这一章没有可试穿的正文')
  }

  const plans = styles.map((style) => ({
    style,
    bundle: buildBundle(style, mode, original, chapter.title, input.tuning),
  }))
  const maxTokens = Math.max(...plans.map((plan) => plan.bundle.maxTokens))
  const client = deps.clientFactory
    ? deps.clientFactory(provider)
    : createLlmClient(provider, { timeoutMs: timeoutForTokens(maxTokens) })
  const priceTable = priceTableOf(provider)
  const started = Date.now()

  const results = await Promise.all(
    plans.map(async ({ style, bundle }) => {
      const promptStarted = Date.now()
      try {
        const response = await client.chat(
          {
            model: provider.model,
            messages: bundle.messages,
            temperature: bundle.temperature,
            maxTokens: bundle.maxTokens,
            jsonMode: false,
          },
          input.signal,
        )
        return {
          styleId: style.id,
          styleName: style.name,
          ok: true,
          text: response.text.trim(),
          error: null,
          usage: response.usage,
          cost: estimateCost(priceTable, provider.model, response.usage),
          ms: Date.now() - promptStarted,
        } satisfies StyleResult
      } catch (error) {
        deps.logger.warn('试穿失败', {
          styleId: style.id,
          code: error instanceof AppError ? error.code : 'E_UNKNOWN',
          message: error instanceof Error ? error.message : String(error),
          context: error instanceof AppError ? error.context : undefined,
        })
        return {
          styleId: style.id,
          styleName: style.name,
          ok: false,
          text: '',
          error: error instanceof Error ? error.message : String(error),
          usage: {
            input: estimateTokens(bundle.messages.map((message) => message.content).join('')),
            output: 0,
          },
          cost: null,
          ms: Date.now() - promptStarted,
        } satisfies StyleResult
      }
    }),
  )

  deps.logger.info('试穿完成', {
    bookId: input.bookId,
    chapterIdx: input.chapterIdx,
    styles: styles.map((style) => style.id),
    ok: results.filter((result) => result.ok).length,
    ms: Date.now() - started,
  })

  return {
    provider: { id: provider.id, name: provider.name, model: provider.model },
    mode,
    modeLabel: MODE_LABELS[mode],
    sourceChars: original.length,
    original,
    results,
  }
}

function resolveStyles(styleIds: readonly string[], resolver: StyleResolver | undefined): StyleCard[] {  const unique = [...new Set(styleIds)].slice(0, MAX_STYLES)
  if (unique.length === 0) throw new AppError('E_PARSE_INPUT', '至少选一种风格')
  return unique.map((id) => {
    const style = resolveStyle(resolver, id)
    if (!style) throw new AppError('E_NOT_FOUND', `没有这个风格：${id}`)
    return style
  })
}

/** 试看也能预览 R1/R2：整章重写档走整章提示词，其余走原来的试看提示词 */
function buildBundle(
  style: StyleCard,
  mode: RewriteMode,
  original: string,
  title: string,
  tuning: RewriteTuning | undefined,
) {
  return isWholeMode(mode)
    ? buildWholeChapterPrompt({ style, mode, title, text: original, ...(tuning ? { tuning } : {}) })
    : buildTryOnPrompt({ style, original, mode, title, ...(tuning ? { tuning } : {}) })
}

/**
 * 取前 N 字，尽量在段落边界断开。
 * 顺带把"标题块"和文件里重复出现的标题行剔掉——标题已经单独给了模型，
 * 正文里再来两遍只会让改写结果开头多两句废话。
 */
export function excerpt(chapter: ChapterFile, maxChars: number): string {
  const titleKey = stripSpaces(chapter.title)
  const parts: string[] = []
  let total = 0
  let droppedTitleLines = 0

  for (const block of chapter.blocks) {
    if (block.kind === 'image' || block.kind === 'divider') continue
    const text = block.text.trim()
    if (text === '') continue
    if (droppedTitleLines < 3 && stripSpaces(text) === titleKey) {
      droppedTitleLines += 1
      continue
    }
    // 常见排版：标题和正文挤在同一行，"第1章 无情挑衅    我一直知道……"
    const cleaned = parts.length === 0 ? stripLeadingTitle(text, chapter.title) : text
    if (cleaned === '') continue
    if (total + cleaned.length > maxChars && parts.length > 0) break
    parts.push(cleaned)
    total += cleaned.length
  }
  return parts.join('\n\n')
}

function stripSpaces(value: string): string {
  return value.replace(/\s/g, '')
}

/** 去掉段首重复的标题（容忍标题里的空格与标点差异） */
function stripLeadingTitle(text: string, title: string): string {
  const expected = stripSpaces(title)
  if (expected === '') return text
  let index = 0
  let matched = 0
  while (index < text.length && matched < expected.length) {
    const char = text[index] ?? ''
    if (/\s/.test(char)) {
      index += 1
      continue
    }
    if (char !== expected[matched]) return text
    index += 1
    matched += 1
  }
  if (matched < expected.length) return text
  return text.slice(index).replace(/^[\s:：、，,。.]+/, '')
}
