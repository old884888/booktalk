import {
  AppError,
  assertChapterBudget,
  buildAlignedSecondPassPrompt,
  buildChapterRewritePrompt,
  CHAPTER_INPUT_BUDGET,
  chunkBlocks,
  countChars,
  isWholeMode,
  mergeAnchorReports,
  verifyChapterRewrite,
} from '@booktalk/core'
import type {
  AnchorReport,
  RewriteIssue,
  RewriteMode,
  RewriteStatus,
  RewriteTuning,
  StyleCard,
  VerifiedRewrite,
} from '@booktalk/core'
import { createLlmClient, estimateMessagesTokens, timeoutForTokens } from '@booktalk/providers'
import type { ChatMessage, LlmClient, ProviderConfig } from '@booktalk/providers'

import type { ChapterFile } from '../books/storage'
import { readChapterFile } from '../books/storage'
import type { RewriteVersion } from '../books/rewrite-storage'
import { saveRewrite } from '../books/rewrite-storage'
import { chapterFingerprint, rewriteTargets } from '../books/chapter-source'
import type { Logger } from '../log/logger'
import type { ProviderFull, ProviderStore } from '../settings/provider-store'
import type { StyleResolver } from '../styles/resolve-style'
import { resolveStyle } from '../styles/resolve-style'
import { costOf } from './pricing'
import { readPreviousRewrite } from './rewrite-previous'
import { rewriteWholeChapter } from './whole-rewrite'

export interface RewriteDeps {
  dataDir: string
  providers: ProviderStore
  logger: Logger
  /** 有它就能用自定义风格卡；不传只认内置卡 */
  styles?: StyleResolver
  /** 测试注入用 */
  clientFactory?: (config: ProviderConfig) => LlmClient
}

export interface RewriteInput {
  bookId: string
  chapterIdx: number
  styleId: string
  mode: RewriteMode
  providerId?: string | undefined
  /** 高级设置；不传 = 默认行为 */
  tuning?: RewriteTuning | undefined
  /** 取消信号：一路传到模型请求，别让“取消”只停调度不停请求 */
  signal?: AbortSignal | undefined
}

const MAX_ATTEMPTS = 2
/** 重试时追加的提醒：针对上一次的具体失败原因 */
const RETRY_HINT: Record<string, string> = {
  parse: '上一次的输出没有使用 @@p段落id@@ 标记。这次必须严格按格式逐段输出。',
  missing: '上一次漏掉了部分段落。这次必须把输入的每一个 id 都输出一遍，一个都不能少。',
  extra: '上一次多出了输入里不存在的段落。这次只输出输入里给出的 id。',
  duplicate: '上一次有段落 id 重复。每个 id 只能出现一次。',
  outOfOrder: '上一次段落顺序乱了。这次必须严格按照输入顺序输出。',
  tooSimilar: '上一版改得太浅：和原文咬得太紧。这次必须换句式、换语序，不许连续 12 个字照抄原文，也不要给每段加同一个开头词。',
}

interface ChunkRun {
  verified: VerifiedRewrite
  raw: string
  attempts: number
  usage: { input: number; output: number }
}

/** 下一次重试该怪谁：太浅优先，其次是第一个问题 */
function retryKind(verified: VerifiedRewrite): string {
  const shallow = verified.issues.some((issue) => issue.kind === 'tooSimilar')
  return shallow ? 'tooSimilar' : (verified.issues[0]?.kind ?? 'parse')
}

/** 结构没对齐要重来；改得太浅也值得再来一次，但只比普通失败多给一次机会 */
function shouldRetry(verified: VerifiedRewrite, kind: string): boolean {
  return verified.status === 'failed' || kind === 'tooSimilar'
}

interface ChunkInput {
  deps: RewriteDeps
  provider: ProviderFull
  style: StyleCard
  mode: RewriteMode
  title: string
  blocks: Array<{ id: string; text: string }>
  index: number
  total: number
  tuning: RewriteTuning | undefined
  signal: AbortSignal | undefined
}

export async function rewriteChapter(deps: RewriteDeps, input: RewriteInput): Promise<RewriteVersion> {
  // R1/R2 是另一条流水线：不逐段对齐，走整章重写
  if (isWholeMode(input.mode)) return rewriteWholeChapter(deps, input)

  const style = resolveStyle(deps.styles, input.styleId)
  if (!style) throw new AppError('E_NOT_FOUND', `没有这个风格：${input.styleId}`)

  const provider = input.providerId ? deps.providers.getFull(input.providerId) : deps.providers.first()
  if (!provider) throw new AppError('E_LLM_NOT_CONFIGURED', '还没有配置模型接口，先去设置里填一个')

  const chapter = await readChapterFile(deps.dataDir, input.bookId, input.chapterIdx)
  const targets = rewriteTargets(chapter)
  if (targets.length === 0) throw new AppError('E_PARSE_INPUT', '这一章没有可改写的正文')

  // 已经有过合格版本时，这次重写只允许"更好"，失败不能把好的覆盖掉
  const previous = await readPreviousRewrite(
    {
      dataDir: deps.dataDir,
      logger: deps.logger,
      bookId: input.bookId,
      chapterIdx: input.chapterIdx,
      styleId: input.styleId,
      mode: input.mode,
    },
    chapter,
  )

  const started = Date.now()
  const chunks = chunkBlocks(targets)
  const runs: ChunkRun[] = []
  for (const [index, blocks] of chunks.entries()) {
    runs.push(
      await rewriteChunk({
        deps,
        provider,
        style,
        mode: input.mode,
        title: chapter.title,
        blocks,
        index: index + 1,
        total: chunks.length,
        tuning: input.tuning,
        signal: input.signal,
      }),
    )
  }
  const merged = mergeRuns(runs, targets)
  const ms = Date.now() - started
  const attempts = merged.attempts

  if (merged.verified.status !== 'failed') {
    const version = toVersion({
      input,
      provider,
      styleId: style.id,
      chapter,
      targets,
      verified: merged.verified,
      usage: merged.usage,
      ms,
      attempts,
      raw: merged.verified.status === 'needs_review' ? merged.raw : null,
    })
    await saveRewrite(deps.dataDir, version)
    deps.logger.info('章节改写完成', {
      bookId: input.bookId,
      chapterIdx: input.chapterIdx,
      style: style.id,
      mode: input.mode,
      status: merged.verified.status,
      ratio: Number(merged.verified.ratio.toFixed(2)),
      chunks: chunks.length,
      attempts,
      ms,
    })
    return version
  }

  deps.logger.warn('章节改写未通过校验', {
    bookId: input.bookId,
    chapterIdx: input.chapterIdx,
    chunks: chunks.length,
    issues: merged.verified.issues.map((issue) => issue.kind),
  })
  const failed = toVersion({
    input,
    provider,
    styleId: style.id,
    chapter,
    targets,
    verified: merged.verified,
    usage: merged.usage,
    ms,
    attempts,
    raw: merged.raw,
  })
  return keepPreviousOrSave(deps, input, previous, failed)
}

/** 单块改写：小块也要过校验，失败只重试这一块，不把整章重发一遍 */
async function rewriteChunk(args: ChunkInput): Promise<ChunkRun> {
  const bundle = buildChapterRewritePrompt({
    style: args.style,
    mode: args.mode,
    title: args.title,
    blocks: args.blocks,
    ...(args.tuning ? { tuning: args.tuning } : {}),
    ...(args.total > 1 ? { chunk: { index: args.index, total: args.total } } : {}),
  })
  assertChapterBudget([{ name: `chapter-${args.index}`, tokens: estimateMessagesTokens(bundle.messages) }])

  // 超时跟着输出长度走：60 秒固定值会把正常的长章直接判死
  const client = args.deps.clientFactory
    ? args.deps.clientFactory(args.provider)
    : createLlmClient(args.provider, { timeoutMs: timeoutForTokens(bundle.maxTokens) })

  let lastVerified = verifyChapterRewrite('', args.blocks, { mode: args.mode })
  let lastRaw = ''
  let lastKind = 'parse'
  let attempts = 0
  const usage = { input: 0, output: 0 }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    attempts = attempt
    const messages: ChatMessage[] = attempt === 1 ? bundle.messages : withRetryHint(bundle.messages, lastKind)
    const shallow = attempt > 1 && lastKind === 'tooSimilar'
    const response = await client.chat(
      {
        model: args.provider.model,
        messages,
        // 太浅的时候要升温：低温只会让它更贴着原文
        temperature: attempt === 1 ? bundle.temperature : shallow ? 0.9 : 0.4,
        maxTokens: bundle.maxTokens,
        jsonMode: false,
      },
      args.signal,
    )
    lastRaw = response.text
    usage.input += response.usage.input
    usage.output += response.usage.output

    const verified = verifyChapterRewrite(response.text, args.blocks, { mode: args.mode })
    lastVerified = verified
    lastKind = retryKind(verified)
    if (!shouldRetry(verified, lastKind)) break
  }

  let result: ChunkRun = { verified: lastVerified, raw: lastRaw, attempts, usage }
  if (args.tuning?.secondPass === true && lastVerified.status !== 'failed') {
    const revised = await reviseAlignedChunk(args, lastVerified)
    if (revised !== null && revised.verified.status !== 'failed') {
      result = {
        verified: revised.verified,
        raw: revised.raw,
        attempts: attempts + revised.attempts,
        usage: {
          input: usage.input + revised.usage.input,
          output: usage.output + revised.usage.output,
        },
      }
    } else if (revised !== null) {
      args.deps.logger.warn('二次复核没通过校验，保留初稿', {
        index: args.index,
        total: args.total,
        issues: revised.verified.issues.map((issue) => issue.kind),
      })
    }
  }

  args.deps.logger.debug('分段改写结果', {
    index: args.index,
    total: args.total,
    status: result.verified.status,
    attempts: result.attempts,
  })
  return result
}

/** 二次复核一次：对照原文修事实、补漏、收紧文风；失败就由调用方保留初稿 */
async function reviseAlignedChunk(args: ChunkInput, first: VerifiedRewrite): Promise<ChunkRun | null> {
  const bundle = buildAlignedSecondPassPrompt({
    style: args.style,
    mode: args.mode,
    title: args.title,
    original: args.blocks,
    draft: first.blocks,
    ...(args.tuning ? { tuning: args.tuning } : {}),
    ...(args.total > 1 ? { chunk: { index: args.index, total: args.total } } : {}),
  })
  const promptTokens = estimateMessagesTokens(bundle.messages)
  if (promptTokens > CHAPTER_INPUT_BUDGET.hardMax) {
    args.deps.logger.warn('二次复核输入超过预算，跳过并保留初稿', {
      index: args.index,
      total: args.total,
      tokens: promptTokens,
    })
    return null
  }
  assertChapterBudget([{ name: `second-pass-${args.index}`, tokens: promptTokens }])

  const client = args.deps.clientFactory
    ? args.deps.clientFactory(args.provider)
    : createLlmClient(args.provider, { timeoutMs: timeoutForTokens(bundle.maxTokens) })
  const response = await client.chat(
    {
      model: args.provider.model,
      messages: bundle.messages,
      temperature: bundle.temperature,
      maxTokens: bundle.maxTokens,
      jsonMode: false,
    },
    args.signal,
  )
  const verified = verifyChapterRewrite(response.text, args.blocks, { mode: args.mode })
  return { verified, raw: response.text, attempts: 1, usage: response.usage }
}

/** 把各块结果拼回整章；某块失败时对应段落留空，导出会按原文补 */
function mergeRuns(runs: readonly ChunkRun[], targets: readonly { id: string; text: string }[]): ChunkRun {
  const multi = runs.length > 1
  const blocks = runs.flatMap((run) => run.verified.blocks)
  const issues: RewriteIssue[] = runs.flatMap((run, index) =>
    run.verified.issues.map((issue) => ({
      ...issue,
      detail: multi ? `第 ${index + 1} 块：${issue.detail}` : issue.detail,
    })),
  )
  const failedChunks = runs.filter((run) => run.verified.status === 'failed').length
  if (multi && failedChunks > 0) {
    issues.push({ kind: 'missing', detail: `${failedChunks} 个分段没通过，对应段落会按原文保留` })
  }

  const inputChars = targets.reduce((sum, target) => sum + countChars(target.text), 0)
  const outputChars = blocks.reduce((sum, block) => sum + countChars(block.text), 0)
  const ratio = inputChars === 0 ? 0 : outputChars / inputChars
  const allFailed = runs.every((run) => run.verified.status === 'failed')
  const status: RewriteStatus = allFailed
    ? 'failed'
    : failedChunks > 0 || runs.some((run) => run.verified.status === 'needs_review')
      ? 'needs_review'
      : 'ok'

  return {
    verified: { status, blocks, issues, anchors: mergeAnchorReports(runs.map((run) => run.verified.anchors)), ratio, inputChars, outputChars },
    raw: runs.map((run) => run.raw).filter((text) => text.trim() !== '').join('\n\n'),
    attempts: runs.reduce((sum, run) => sum + run.attempts, 0),
    usage: runs.reduce(
      (sum, run) => ({ input: sum.input + run.usage.input, output: sum.output + run.usage.output }),
      { input: 0, output: 0 },
    ),
  }
}

/**
 * 重写失败时的取舍：磁盘上已经有合格版本就不落盘，别把好的覆盖成坏的。
 * 没有旧版本（或旧版本本来就是失败）才写失败结果，方便用户排查。
 */
async function keepPreviousOrSave(
  deps: RewriteDeps,
  input: RewriteInput,
  previous: RewriteVersion | null,
  failed: RewriteVersion,
): Promise<RewriteVersion> {
  if (previous !== null && previous.status !== 'failed') {
    deps.logger.warn('重新改写未通过校验，保留上一版', {
      bookId: input.bookId,
      chapterIdx: input.chapterIdx,
      previousStatus: previous.status,
    })
    return { ...failed, saved: false }
  }

  await saveRewrite(deps.dataDir, failed)
  deps.logger.error('章节改写失败', { bookId: input.bookId, chapterIdx: input.chapterIdx, attempts: failed.meta.attempts })
  return failed
}

function withRetryHint(messages: readonly ChatMessage[], kind: string): ChatMessage[] {
  const hint = RETRY_HINT[kind] ?? RETRY_HINT.parse
  return messages.map((message) =>
    message.role === 'system' ? { ...message, content: `${message.content}\n\n【上一次的问题】\n${hint}` } : message,
  )
}

interface VersionInput {
  input: RewriteInput
  provider: ProviderFull
  styleId: string
  chapter: ChapterFile
  targets: Array<{ id: string; text: string }>
  verified: {
    status: RewriteVersion['status']
    blocks: Array<{ id: string; text: string }>
    issues: RewriteVersion['issues']
    anchors: AnchorReport
    ratio: number
    inputChars: number
    outputChars: number
  }
  usage: { input: number; output: number }
  ms: number
  attempts: number
  raw: string | null
}

function toVersion(data: VersionInput): RewriteVersion {
  const byId = new Map(data.verified.blocks.map((block) => [block.id, block.text]))
  return {
    bookId: data.input.bookId,
    chapterIdx: data.input.chapterIdx,
    styleId: data.styleId,
    mode: data.input.mode,
    status: data.verified.status,
    issues: data.verified.issues,
    anchors: data.verified.anchors,
    ratio: Number(data.verified.ratio.toFixed(3)),
    inputChars: data.verified.inputChars,
    outputChars: data.verified.outputChars,
    blocks: data.targets.map((target) => ({
      id: target.id,
      original: target.text,
      rewritten: byId.get(target.id) ?? '',
    })),
    sourceHash: chapterFingerprint(data.chapter),
    meta: {
      providerId: data.provider.id,
      providerName: data.provider.name,
      model: data.provider.model,
      usage: data.usage,
      cost: costOf(data.provider, data.usage),
      ms: data.ms,
      attempts: data.attempts,
      createdAt: new Date().toISOString(),
      ...(data.input.tuning ? { tuning: data.input.tuning } : {}),
    },
    raw: data.raw,
  }
}
