import {
  assertChapterBudget,
  buildWholeChapterPrompt,
  buildWholeSecondPassPrompt,
  CHAPTER_INPUT_BUDGET,
  chunkTail,
  cleanWholeText,
  EMPTY_ANCHOR_REPORT,
  planWholeChunks,
  stitchWholeChunks,
  measureRewriteDepth,
  verifyWholeRewrite,
  WHOLE_CHUNK_CHARS,
} from '@booktalk/core'
import type { PromptMessage, RewriteIssue, RewriteTuning, StyleCard, WholeMode, WholeVerifiedRewrite } from '@booktalk/core'
import { createLlmClient, estimateMessagesTokens, timeoutForTokens } from '@booktalk/providers'
import type { LlmClient } from '@booktalk/providers'

import type { ProviderFull } from '../settings/provider-store'
import type { RewriteDeps } from './rewrite-service'

const MAX_ATTEMPTS = 2

export interface WholeRun {
  verified: WholeVerifiedRewrite
  raw: string
  attempts: number
  usage: { input: number; output: number }
}

export interface WholeChunkInput {
  deps: RewriteDeps
  provider: ProviderFull
  style: StyleCard
  mode: WholeMode
  title: string
  /** 整章原文：算总长度、算锚点、拼接失败时的兜底都用它 */
  source: string
  tuning: RewriteTuning | undefined
  signal: AbortSignal | undefined
}

interface ChunkOutcome {
  ok: boolean
  text: string
  raw: string
  attempts: number
  usage: { input: number; output: number }
}

interface ChunkArgs extends WholeChunkInput {
  chunkSource: string
  index: number
  total: number
  previousTail: string | undefined
}

/**
 * 长章分块重写：一块一块发，逐块校验（空输出 / 标记泄漏），最后拼成一章再验长度。
 *
 * 和逐段改写（L1–L3）的区别：这里不要求段落对齐，块内允许合并、拆分段落，
 * 所以接缝只能靠「上一块结尾」和拼接时的去重来兜。
 */
export async function runWholeChunks(input: WholeChunkInput): Promise<WholeRun> {
  const chunks = planWholeChunks(input.source, WHOLE_CHUNK_CHARS)
  const outputs: string[] = []
  const seamed: RewriteIssue[] = []
  const failedRaws: string[] = []
  const usage = { input: 0, output: 0 }
  let attempts = 0
  let failedChunks = 0
  let previousTail: string | undefined

  for (const [offset, chunkSource] of chunks.entries()) {
    const outcome = await runChunk({ ...input, chunkSource, index: offset + 1, total: chunks.length, previousTail })
    attempts += outcome.attempts
    usage.input += outcome.usage.input
    usage.output += outcome.usage.output

    if (outcome.ok) {
      outputs.push(outcome.text)
      previousTail = chunkTail(outcome.text)
      continue
    }

    // 这一块两次都没过：保留原文，别让整章因为一块丢掉
    failedChunks += 1
    failedRaws.push(outcome.raw)
    seamed.push({
      kind: 'missing',
      detail: `第 ${offset + 1}/${chunks.length} 块没通过校验，这一段保留了原文`,
    })
    outputs.push(chunkSource)
    previousTail = chunkTail(chunkSource)
  }

  if (chunks.length === 0) {
    return { verified: emptyVerified(input.source), raw: '', attempts, usage }
  }
  if (failedChunks === chunks.length) {
    return {
      verified: { ...emptyVerified(input.source), issues: [{ kind: 'parse', detail: '所有分块都没通过校验' }] },
      raw: failedRaws.join('\n\n---\n\n'),
      attempts,
      usage,
    }
  }

  const stitched = stitchWholeChunks(outputs)
  const verified = verifyWholeRewrite(stitched, { title: input.title, text: input.source }, { mode: input.mode })
  const merged = seamed.length === 0 ? verified : mergeSeamIssues(verified, seamed)
  return { verified: merged, raw: failedRaws.join('\n\n---\n\n'), attempts, usage }
}

/** 分块特有的问题（有块退回了原文）只降级到「待复核」，别把整章判失败 */
function mergeSeamIssues(verified: WholeVerifiedRewrite, seamed: readonly RewriteIssue[]): WholeVerifiedRewrite {
  return {
    ...verified,
    status: verified.status === 'failed' ? 'failed' : 'needs_review',
    issues: [...seamed, ...verified.issues],
  }
}

function emptyVerified(source: string): WholeVerifiedRewrite {
  return {
    status: 'failed',
    text: '',
    issues: [{ kind: 'empty', detail: '这一章没有可改写的正文' }],
    anchors: EMPTY_ANCHOR_REPORT,
    ratio: 0,
    inputChars: source.length,
    outputChars: 0,
  }
}

/** 一块：最多两次；空输出、标记泄漏、改得太浅才重试（长度留到最后按整章算） */
async function runChunk(args: ChunkArgs): Promise<ChunkOutcome> {
  const build = (deepen: boolean): ReturnType<typeof buildWholeChapterPrompt> =>
    buildWholeChapterPrompt({
      style: args.style,
      mode: args.mode,
      title: args.title,
      text: args.chunkSource,
      ...(args.tuning === undefined ? {} : { tuning: args.tuning }),
      segment: {
        index: args.index,
        total: args.total,
        ...(args.previousTail === undefined ? {} : { previousTail: args.previousTail }),
      },
      ...(deepen ? { deepen: true } : {}),
    })
  const first = build(false)
  assertChapterBudget([{ name: `whole-chunk-${args.index}`, tokens: estimateMessagesTokens(first.messages) }])

  const client = args.deps.clientFactory
    ? args.deps.clientFactory(args.provider)
    : createLlmClient(args.provider, { timeoutMs: timeoutForTokens(first.maxTokens) })

  const usage = { input: 0, output: 0 }
  let lastRaw = ''
  let lastKind = 'empty'

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const deepen = attempt > 1 && lastKind === 'tooSimilar'
    const bundle = deepen ? build(true) : first
    const messages: PromptMessage[] = attempt === 1 ? bundle.messages : withChunkHint(bundle.messages, lastKind)
    const response = await client.chat(
      {
        model: args.provider.model,
        messages,
        temperature: attempt === 1 ? bundle.temperature : deepen ? 0.95 : 0.5,
        maxTokens: bundle.maxTokens,
        jsonMode: false,
      },
      args.signal,
    )
    lastRaw = response.text
    usage.input += response.usage.input
    usage.output += response.usage.output

    const { text, markerLeak } = cleanWholeText(response.text, args.title)
    if (text !== '' && !markerLeak) {
      // 这一块如果几乎照抄原文，先别急着收下：重来一次，带上写死的深度要求
      if (attempt < MAX_ATTEMPTS) {
        const depth = measureRewriteDepth(args.chunkSource, text)
        if (depth.tooShallow) {
          lastKind = 'tooSimilar'
          args.deps.logger.warn('整章分块改得太浅，准备重试', {
            index: args.index,
            total: args.total,
            covered: Number(depth.covered.toFixed(2)),
          })
          continue
        }
      }
      const polished = await applyChunkSecondPass(args, text, client)
      if (polished !== null) return { ok: true, text: polished, raw: '', attempts: attempt + 1, usage }
      return { ok: true, text, raw: '', attempts: attempt, usage }
    }
    lastKind = markerLeak ? 'marker' : 'empty'
    args.deps.logger.warn('整章分块未通过校验，准备重试', { index: args.index, total: args.total, kind: lastKind })
  }

  return { ok: false, text: '', raw: lastRaw, attempts: MAX_ATTEMPTS, usage }
}

/** 二次复核（按块）：原文 + 初稿 → 终稿；超预算或复核不出东西就保留初稿 */
async function applyChunkSecondPass(args: ChunkArgs, draft: string, client: LlmClient): Promise<string | null> {
  if (args.tuning?.secondPass !== true) return null
  const bundle = buildWholeSecondPassPrompt({
    style: args.style,
    mode: args.mode,
    title: args.title,
    original: args.chunkSource,
    draft,
    ...(args.tuning === undefined ? {} : { tuning: args.tuning }),
  })
  if (estimateMessagesTokens(bundle.messages) > CHAPTER_INPUT_BUDGET.hardMax) {
    args.deps.logger.warn('整章二次复核输入超过预算，跳过并保留初稿', { index: args.index, total: args.total })
    return null
  }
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
  const { text, markerLeak } = cleanWholeText(response.text, args.title)
  return text !== '' && !markerLeak ? text : null
}

const CHUNK_HINT: Record<string, string> = {
  empty: '上一次什么都没输出。这次必须写出这一段的完整正文。',
  marker: '上一次用了 @@p 段落标记。整章重写不需要标记，直接输出正文。',
  tooSimilar: '上一次改得太浅，和原文咬得太紧。这次换句子骨架、换叙述入口，不许整句照抄。',
}

function withChunkHint(messages: readonly PromptMessage[], kind: string): PromptMessage[] {
  const hint = CHUNK_HINT[kind] ?? CHUNK_HINT['empty']
  return messages.map((message) =>
    message.role === 'system' ? { ...message, content: `${message.content}\n\n【上一次的问题】\n${hint}` } : message,
  )
}
