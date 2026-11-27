import {
  AppError,
  assertChapterBudget,
  buildWholeChapterPrompt,
  buildWholeSecondPassPrompt,
  CHAPTER_INPUT_BUDGET,
  isWholeMode,
  planWholeChunks,
  verifyWholeRewrite,
  WHOLE_CHUNK_CHARS,
  WHOLE_MAX_SOURCE_CHARS,
  WHOLE_MAX_TOTAL_CHARS,
} from '@booktalk/core'
import type { PromptMessage, RewriteTuning, StyleCard, WholeMode, WholeVerifiedRewrite } from '@booktalk/core'
import { createLlmClient, estimateMessagesTokens, timeoutForTokens } from '@booktalk/providers'

import { chapterFingerprint, chapterSourceText } from '../books/chapter-source'
import type { RewriteVersion } from '../books/rewrite-storage'
import { saveRewrite } from '../books/rewrite-storage'
import { readChapterFile } from '../books/storage'
import type { ChapterFile } from '../books/storage'
import type { ProviderFull } from '../settings/provider-store'
import { resolveStyle } from '../styles/resolve-style'
import { costOf } from './pricing'
import { readPreviousRewrite } from './rewrite-previous'
import type { RewriteDeps, RewriteInput } from './rewrite-service'
import type { WholeRun } from './whole-chunked'
import { runWholeChunks } from './whole-chunked'

const MAX_ATTEMPTS = 2

/** 重试时针对上一次的具体问题补一句 */
const RETRY_HINT: Record<string, string> = {
  empty: '上一次什么都没输出。这次必须写出完整正文。',
  parse: '上一次用了 @@p 标记。整章重写不需要标记，直接输出正文。',
  tooShort: '上一次太短了，像摘要。这次要写完整，长度在原文的 0.75～1.25 倍之间。',
  tooLong: '上一次太长了。这次压到原文的 1.25 倍以内，不要注水。',
  tooSimilar: '上一次改得太浅，和原文咬得太紧。这次必须换句子骨架、换叙述入口，不许整句照抄。',
}

/**
 * 整章重写（R1/R2）：不逐段对齐，直接把整章当一篇文章重写。
 * 校验只能验空输出、标记泄漏、长度；内容有没有漏要靠人抽读，界面上要说清。
 */
export async function rewriteWholeChapter(deps: RewriteDeps, input: RewriteInput): Promise<RewriteVersion> {
  if (!isWholeMode(input.mode)) {
    throw new AppError('E_PARSE_INPUT', `不是整章重写档位：${input.mode}`)
  }
  const mode: WholeMode = input.mode

  const style = resolveStyle(deps.styles, input.styleId)
  if (!style) throw new AppError('E_NOT_FOUND', `没有这个风格：${input.styleId}`)

  const provider = input.providerId ? deps.providers.getFull(input.providerId) : deps.providers.first()
  if (!provider) throw new AppError('E_LLM_NOT_CONFIGURED', '还没有配置模型接口，先去设置里填一个')

  const chapter = await readChapterFile(deps.dataDir, input.bookId, input.chapterIdx)
  const source = chapterSourceText(chapter)
  assertWholeSource(source)

  const previous = await readPreviousRewrite(
    {
      dataDir: deps.dataDir,
      logger: deps.logger,
      bookId: input.bookId,
      chapterIdx: input.chapterIdx,
      styleId: input.styleId,
      mode,
    },
    chapter,
  )
  const started = Date.now()
  const run = await runWholeProse({
    deps,
    input,
    provider,
    style,
    chapter,
    source,
    mode,
    chunks: planWholeChunks(source, WHOLE_CHUNK_CHARS).length,
  })
  const ms = Date.now() - started

  if (run.verified.status !== 'failed') {
    const version = toWholeVersion({
      input,
      provider,
      chapter,
      verified: run.verified,
      usage: run.usage,
      ms,
      attempts: run.attempts,
      raw: run.verified.status === 'needs_review' ? run.raw : null,
    })
    await saveRewrite(deps.dataDir, version)
    deps.logger.info('整章重写完成', {
      bookId: input.bookId,
      chapterIdx: input.chapterIdx,
      style: style.id,
      mode,
      status: run.verified.status,
      ratio: Number(run.verified.ratio.toFixed(2)),
      attempts: run.attempts,
      ms,
    })
    return version
  }

  return saveWholeFailure({ deps, input, previous, provider, chapter, run, ms })
}

interface WholeProseArgs {
  deps: RewriteDeps
  input: RewriteInput
  provider: ProviderFull
  style: StyleCard
  chapter: ChapterFile
  source: string
  mode: WholeMode
  /** 预估会切成几块；1 就是一次调用 */
  chunks: number
}

/**
 * 正文重写的主体：一块能装下就一次调用，装不下就按块跑。
 * 两条路返回同一个结构，后面的落盘/保留策略不用分叉。
 */
async function runWholeProse(args: WholeProseArgs): Promise<WholeRun> {
  if (args.chunks > 1) {
    args.deps.logger.info('长章整章重写改为按块进行', {
      bookId: args.input.bookId,
      chapterIdx: args.input.chapterIdx,
      chunks: args.chunks,
      chars: args.source.length,
    })
    return runWholeChunks({
      deps: args.deps,
      provider: args.provider,
      style: args.style,
      mode: args.mode,
      title: args.chapter.title,
      source: args.source,
      tuning: args.input.tuning,
      signal: args.input.signal,
    })
  }

  const first = await runWholeAttempts({
    deps: args.deps,
    provider: args.provider,
    style: args.style,
    title: args.chapter.title,
    text: args.source,
    mode: args.mode,
    tuning: args.input.tuning,
    signal: args.input.signal,
  })
  return applySecondPass(first, {
    deps: args.deps,
    input: args.input,
    provider: args.provider,
    style: args.style,
    chapterTitle: args.chapter.title,
    source: args.source,
    mode: args.mode,
  })
}

interface SecondPassArgs {
  deps: RewriteDeps
  input: RewriteInput
  provider: ProviderFull
  style: StyleCard
  chapterTitle: string
  source: string
  mode: WholeMode
}

/** 初稿成功后才跑可选二次复核；复核失败/超预算都保留初稿 */
async function applySecondPass(run: WholeRun, args: SecondPassArgs): Promise<WholeRun> {
  if (args.input.tuning?.secondPass !== true || run.verified.status === 'failed') return run
  const revised = await reviseWholeRun({
    deps: args.deps,
    provider: args.provider,
    style: args.style,
    title: args.chapterTitle,
    source: args.source,
    draft: run.verified.text,
    mode: args.mode,
    tuning: args.input.tuning,
    signal: args.input.signal,
  })
  if (revised === null) return run
  if (revised.verified.status === 'failed') {
    args.deps.logger.warn('整章二次复核没通过校验，保留初稿', {
      bookId: args.input.bookId,
      chapterIdx: args.input.chapterIdx,
      issues: revised.verified.issues.map((issue) => issue.kind),
    })
    return run
  }
  return {
    verified: revised.verified,
    raw: revised.raw,
    attempts: run.attempts + revised.attempts,
    usage: {
      input: run.usage.input + revised.usage.input,
      output: run.usage.output + revised.usage.output,
    },
  }
}

interface FailureArgs {
  deps: RewriteDeps
  input: RewriteInput
  previous: RewriteVersion | null
  provider: ProviderFull
  chapter: ChapterFile
  run: WholeRun
  ms: number
}

async function saveWholeFailure(args: FailureArgs): Promise<RewriteVersion> {
  const { deps, input, previous, provider, chapter, run, ms } = args
  deps.logger.warn('整章重写未通过校验', {
    bookId: input.bookId,
    chapterIdx: input.chapterIdx,
    issues: run.verified.issues.map((issue) => issue.kind),
  })
  const failed = toWholeVersion({
    input,
    provider,
    chapter,
    verified: run.verified,
    usage: run.usage,
    ms,
    attempts: run.attempts,
    raw: run.raw,
  })
  if (previous !== null && previous.status !== 'failed') {
    deps.logger.warn('整章重写未通过校验，保留上一版', { bookId: input.bookId, chapterIdx: input.chapterIdx })
    return { ...failed, saved: false }
  }
  await saveRewrite(deps.dataDir, failed)
  deps.logger.error('整章重写失败', { bookId: input.bookId, chapterIdx: input.chapterIdx, attempts: run.attempts })
  return failed
}

/**
 * 整章重写的输入边界。
 * 9000 字以内一次调用；更长就走分块（`whole-chunked.ts`），
 * 只有「切不开的超长单段」和「整章总字数爆表」才拒绝。
 */
function assertWholeSource(source: string): void {
  if (source === '') throw new AppError('E_PARSE_INPUT', '这一章没有可改写的正文')
  if (source.length > WHOLE_MAX_TOTAL_CHARS) {
    throw new AppError(
      'E_PARSE_INPUT',
      `这一章 ${source.length} 字，超过整章重写上限 ${WHOLE_MAX_TOTAL_CHARS} 字；先在章节列表里拆章，或用 L1–L3 逐段改`,
      { retriable: false, context: { chars: source.length, limit: WHOLE_MAX_TOTAL_CHARS } },
    )
  }
  if (source.length > WHOLE_MAX_SOURCE_CHARS && planWholeChunks(source, WHOLE_CHUNK_CHARS).length === 1) {
    throw new AppError(
      'E_PARSE_INPUT',
      `这一章 ${source.length} 字，但只有一个段落，切不开；先用 L1–L3 逐段改，或把这一章拆开`,
      { retriable: false, context: { chars: source.length } },
    )
  }
}

interface WholeRevisionInput {
  deps: RewriteDeps
  provider: ProviderFull
  style: ReturnType<typeof resolveStyle>
  title: string
  source: string
  draft: string
  mode: WholeMode
  tuning: RewriteTuning | undefined
  signal: AbortSignal | undefined
}

/** 二次复核（整章）：一次调用，失败就保留初稿 */
async function reviseWholeRun(args: WholeRevisionInput): Promise<WholeRun | null> {
  if (args.style === null) throw new AppError('E_NOT_FOUND', '风格卡片不存在')
  const bundle = buildWholeSecondPassPrompt({
    style: args.style,
    mode: args.mode,
    title: args.title,
    original: args.source,
    draft: args.draft,
    ...(args.tuning ? { tuning: args.tuning } : {}),
  })
  const promptTokens = estimateMessagesTokens(bundle.messages)
  if (promptTokens > CHAPTER_INPUT_BUDGET.hardMax) {
    args.deps.logger.warn('整章二次复核输入超过预算，跳过并保留初稿', {
      tokens: promptTokens,
    })
    return null
  }
  assertChapterBudget([{ name: 'whole-second-pass', tokens: promptTokens }])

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
  const verified = verifyWholeRewrite(response.text, { title: args.title, text: args.source }, { mode: args.mode })
  return { verified, raw: response.text, attempts: 1, usage: response.usage }
}

interface WholeAttemptsInput {
  deps: RewriteDeps
  provider: ProviderFull
  style: StyleCard
  title: string
  text: string
  mode: WholeMode
  tuning: RewriteTuning | undefined
  signal: AbortSignal | undefined
}

/**
 * 最多两次；每次都要过整章校验，失败才补提示重试。
 * 「改得太浅」也算没过——第一次太像原文时，第二次带着写死的深度要求重来。
 */
async function runWholeAttempts(args: WholeAttemptsInput): Promise<WholeRun> {
  const prompt = (deepen: boolean): ReturnType<typeof buildWholeChapterPrompt> =>
    buildWholeChapterPrompt({
      style: args.style,
      mode: args.mode,
      title: args.title,
      text: args.text,
      ...(args.tuning ? { tuning: args.tuning } : {}),
      ...(deepen ? { deepen: true } : {}),
    })
  const first = prompt(false)
  const client = args.deps.clientFactory
    ? args.deps.clientFactory(args.provider)
    : createLlmClient(args.provider, { timeoutMs: timeoutForTokens(first.maxTokens) })

  let lastRaw = ''
  let lastKind = 'empty'
  let attempts = 0
  let lastVerified = verifyWholeRewrite('', { title: args.title, text: args.text }, { mode: args.mode })
  const usage = { input: 0, output: 0 }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    attempts = attempt
    const deepen = attempt > 1 && lastKind === 'tooSimilar'
    const bundle = deepen ? prompt(true) : first
    const messages: PromptMessage[] = attempt === 1 ? bundle.messages : withRetryHint(bundle.messages, lastKind)
    const response = await client.chat(
      {
        model: args.provider.model,
        messages,
        // 太浅的时候别再降温：低温只会让它更贴着原文
        temperature: attempt === 1 ? bundle.temperature : deepen ? 0.95 : 0.5,
        maxTokens: bundle.maxTokens,
        jsonMode: false,
      },
      args.signal,
    )
    lastRaw = response.text
    usage.input += response.usage.input
    usage.output += response.usage.output

    const verified = verifyWholeRewrite(response.text, { title: args.title, text: args.text }, { mode: args.mode })
    lastVerified = verified
    const shallow = verified.issues.some((issue) => issue.kind === 'tooSimilar')
    lastKind = shallow ? 'tooSimilar' : (verified.issues[0]?.kind ?? 'empty')
    if (verified.status !== 'failed' && !shallow) {
      return { verified, raw: response.text, attempts, usage }
    }
    args.deps.logger.warn('整章重写未通过校验，准备重试', { attempt, issues: verified.issues.map((issue) => issue.kind) })
  }

  // 两次都太浅：留最后一版（内容是全的），交给用户判断，别把整章判死
  if (lastVerified.status !== 'failed') return { verified: lastVerified, raw: lastRaw, attempts, usage }
  return { verified: { ...lastVerified, status: 'failed' }, raw: lastRaw, attempts, usage }
}

/** 整章重写的输入；定义收在 chapter-source，保证指纹和提示词用的是同一份正文 */
export function wholeSource(chapter: ChapterFile): string {
  return chapterSourceText(chapter)
}

function withRetryHint(messages: readonly PromptMessage[], kind: string): PromptMessage[] {
  const hint = RETRY_HINT[kind] ?? RETRY_HINT['empty']
  return messages.map((message) =>
    message.role === 'system' ? { ...message, content: `${message.content}\n\n【上一次的问题】\n${hint}` } : message,
  )
}

interface WholeVersionInput {
  input: RewriteInput
  provider: ProviderFull
  chapter: ChapterFile
  verified: WholeVerifiedRewrite
  usage: { input: number; output: number }
  ms: number
  attempts: number
  raw: string | null
}

function toWholeVersion(data: WholeVersionInput): RewriteVersion {
  const tuning: RewriteTuning | undefined = data.input.tuning
  return {
    bookId: data.input.bookId,
    chapterIdx: data.input.chapterIdx,
    styleId: data.input.styleId,
    mode: data.input.mode,
    status: data.verified.status,
    issues: data.verified.issues,
    anchors: data.verified.anchors,
    ratio: Number(data.verified.ratio.toFixed(3)),
    inputChars: data.verified.inputChars,
    outputChars: data.verified.outputChars,
    blocks: [],
    text: data.verified.text,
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
      ...(tuning ? { tuning } : {}),
    },
    raw: data.raw,
  }
}
