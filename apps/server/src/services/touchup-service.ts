import { AppError, assertChapterBudget, buildTouchupPrompt, countChars, parseMarked } from '@booktalk/core'
import type { CostEstimate } from '@booktalk/providers'
import { createLlmClient, estimateMessagesTokens, timeoutForTokens } from '@booktalk/providers'
import type { LlmClient, ProviderConfig } from '@booktalk/providers'

import { isRewriteCurrent } from '../books/chapter-source'
import { refreshAnchorReport } from '../books/rewrite-anchors'
import type { RewriteVersion } from '../books/rewrite-storage'
import { readRewrite, saveRewrite } from '../books/rewrite-storage'
import type { ChapterFile } from '../books/storage'
import { readChapterFile } from '../books/storage'
import type { Logger } from '../log/logger'
import type { ProviderStore } from '../settings/provider-store'
import type { StyleResolver } from '../styles/resolve-style'
import { resolveStyle } from '../styles/resolve-style'
import { costOf } from './pricing'

export interface TouchupDeps {
  dataDir: string
  providers: ProviderStore
  logger: Logger
  /** 有它就能用自定义风格卡；不传只认内置卡 */
  styles?: StyleResolver
  /** 测试注入用 */
  clientFactory?: (config: ProviderConfig) => LlmClient
}

export interface TouchupBase {
  bookId: string
  chapterIdx: number
  styleId: string
  mode: RewriteVersion['mode']
  blockId: string
  providerId?: string | undefined
  signal?: AbortSignal | undefined
}

export interface TouchupInput extends TouchupBase {
  /** 用户这一句要求，原样进提示词 */
  instruction: string
}

export interface WriteBlockInput extends TouchupBase {
  /** 直接写进去的正文（手改 / 撤销） */
  text: string
}

interface Loaded {
  version: RewriteVersion
  chapter: ChapterFile
  index: number
}

/**
 * 取这一章的结果并定位要改的那一段。
 * 只做逐段对齐的版本：整章重写（R1/R2）没有段落结构，微调无从下手，直接说清楚。
 */
async function loadBlock(deps: TouchupDeps, input: TouchupBase): Promise<Loaded> {
  const chapter = await readChapterFile(deps.dataDir, input.bookId, input.chapterIdx)
  const version = await readRewrite(deps.dataDir, input.bookId, input.chapterIdx, input.styleId, input.mode)
  if (version === null) throw new AppError('E_NOT_FOUND', '这一章还没有改写结果，先改这一章再微调')
  if ((version.text ?? '').trim() !== '') {
    throw new AppError('E_PARSE_INPUT', '这是整章重写的版本，没有逐段结构；要改内容请整章重跑')
  }
  if (!isRewriteCurrent(version, chapter)) {
    throw new AppError('E_PARSE_INPUT', '原文改过了，这份结果已经过期；先重跑这一章再微调')
  }
  const index = version.blocks.findIndex((block) => block.id === input.blockId)
  if (index < 0) throw new AppError('E_NOT_FOUND', `这一段不在这份结果里：${input.blockId}`)
  return { version, chapter, index }
}

interface Accounting {
  usage: { input: number; output: number }
  cost: CostEstimate | null
}

/** 换掉一段正文，重算字数与锚点，落盘。走这条路只有这一处会写 blocks */
async function commit(deps: TouchupDeps, loaded: Loaded, text: string, accounting: Accounting | null): Promise<RewriteVersion> {
  const { version, chapter, index } = loaded
  const blocks = version.blocks.map((block, blockIndex) => (blockIndex === index ? { ...block, rewritten: text } : block))
  const outputChars = blocks.reduce((sum, block) => sum + countChars(block.rewritten), 0)
  const usage =
    accounting === null
      ? version.meta.usage
      : {
          input: version.meta.usage.input + accounting.usage.input,
          output: version.meta.usage.output + accounting.usage.output,
        }
  const meta: RewriteVersion['meta'] = {
    ...version.meta,
    usage,
    ...(accounting === null ? {} : { cost: accounting.cost }),
    touchups: (version.meta.touchups ?? 0) + 1,
    touchedAt: new Date().toISOString(),
  }
  const next = refreshAnchorReport(
    {
      ...version,
      blocks,
      outputChars,
      ratio: version.inputChars === 0 ? 0 : Number((outputChars / version.inputChars).toFixed(3)),
      meta,
    },
    chapter,
  )
  await saveRewrite(deps.dataDir, next)
  deps.logger.info('单段微调已保存', {
    bookId: version.bookId,
    chapterIdx: version.chapterIdx,
    style: version.styleId,
    mode: version.mode,
    blockId: version.blocks[index]?.id ?? '',
    chars: text.length,
    via: accounting === null ? 'hand' : 'llm',
  })
  return next
}

/** 让模型只重写这一段。空译文 = 补段，走的是同一条路 */
export async function touchupBlock(deps: TouchupDeps, input: TouchupInput): Promise<RewriteVersion> {
  const style = resolveStyle(deps.styles, input.styleId)
  if (!style) throw new AppError('E_NOT_FOUND', `没有这个风格：${input.styleId}`)
  const provider = input.providerId ? deps.providers.getFull(input.providerId) : deps.providers.first()
  if (!provider) throw new AppError('E_LLM_NOT_CONFIGURED', '还没有配置模型接口，先去设置里填一个')

  const loaded = await loadBlock(deps, input)
  const block = loaded.version.blocks[loaded.index]
  if (!block) throw new AppError('E_NOT_FOUND', `这一段不在这份结果里：${input.blockId}`)

  const before = loaded.version.blocks[loaded.index - 1]?.rewritten ?? ''
  const after = loaded.version.blocks[loaded.index + 1]?.rewritten ?? ''
  const tuning = loaded.version.meta.tuning

  const bundle = buildTouchupPrompt({
    style,
    mode: input.mode,
    title: loaded.chapter.title,
    blockId: block.id,
    original: block.original,
    rewritten: block.rewritten,
    instruction: input.instruction,
    ...(before === '' && after === '' ? {} : { context: { before, after } }),
    ...(tuning === undefined ? {} : { tuning }),
  })
  assertChapterBudget([{ name: 'touchup', tokens: estimateMessagesTokens(bundle.messages) }])

  const client = deps.clientFactory
    ? deps.clientFactory(provider)
    : createLlmClient(provider, { timeoutMs: timeoutForTokens(bundle.maxTokens) })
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

  const parsed = parseMarked(response.text)
  if (!parsed.ok) throw new AppError('E_LLM_PARSE', '模型没按「@@p段落id@@ 正文」的格式输出，再试一次')
  const found = parsed.blocks.find((candidate) => candidate.id === block.id)
  if (found === undefined) {
    throw new AppError('E_LLM_PARSE', `模型把这一段改成了别的 id（期望 ${block.id}），再试一次`)
  }
  const text = found.text.trim()
  if (text === '') throw new AppError('E_LLM_PARSE', '模型返回了空段落，再试一次')

  return commit(deps, loaded, text, {
    usage: response.usage,
    cost: costOf(provider, {
      input: loaded.version.meta.usage.input + response.usage.input,
      output: loaded.version.meta.usage.output + response.usage.output,
    }),
  })
}

/** 直接写正文：手改，或者撤销刚才那次模型改动 */
export async function writeBlockText(deps: TouchupDeps, input: WriteBlockInput): Promise<RewriteVersion> {
  const loaded = await loadBlock(deps, input)
  return commit(deps, loaded, input.text.trim(), null)
}
