import { parseMarked, checkCoverage } from '../../protocol/markers'
import type { MarkedBlock } from '../../protocol/markers'
import { countChars } from '../../text/stats'
import type { RewriteMode } from '../../style/types'
import type { AnchorReport } from './anchors-types'
import { checkAnchorBlocks, EMPTY_ANCHOR_REPORT } from './anchors-check'
import { measureRewriteDepth } from './rewrite-depth'

export type IssueKind =
  | 'parse'
  | 'missing'
  | 'extra'
  | 'duplicate'
  | 'outOfOrder'
  | 'empty'
  | 'tooShort'
  | 'tooLong'
  /** 改得太浅：和原文几乎一样（同义替换、整句照抄、每段套同一个开头词） */
  | 'tooSimilar'

export interface RewriteIssue {
  kind: IssueKind
  detail: string
}

export type RewriteStatus = 'ok' | 'needs_review' | 'failed'

export interface VerifiedRewrite {
  status: RewriteStatus
  blocks: MarkedBlock[]
  issues: RewriteIssue[]
  /** 事实锚点报告：只提示，不参与 status 判定 */
  anchors: AnchorReport
  /** 输出字数 / 输入字数 */
  ratio: number
  inputChars: number
  outputChars: number
}

/** 各档位的长度窗口。越出窗口说明模型要么偷工要么注水（R1/R2 走整章校验，这里只是占位） */
export const MODE_LENGTH_WINDOW: Record<RewriteMode, readonly [number, number]> = {
  L1: [0.9, 1.15],
  L2: [0.8, 1.3],
  L3: [0.8, 1.6],
  R1: [0.75, 1.25],
  R2: [0.75, 1.25],
}

/**
 * 少于这么多字就不按窗口判长度。
 * 三十几个字的「现实链接」扩到八十几字是正常发挥，按 0.8～1.6 卡只会天天报「待复核」——
 * 小章节只防一件事：塌成摘要（不到原文一半）。
 */
export const LENGTH_WINDOW_MIN_CHARS = 200
/** 小章节的下限：写出不到一半就是漏内容了，不是风格问题 */
export const SHORT_CHAPTER_MIN_RATIO = 0.5

export interface VerifyOptions {
  mode: RewriteMode
  /** 允许的输出长度偏差，默认用档位窗口 */
  window?: readonly [number, number]
  /** 低于这个字数不判长度；测试里可以调小 */
  minChars?: number
}

/**
 * 四道闸里的前三道在这里一次做完：
 * 结构对齐（id 一一对应）、漏段/加戏、长度窗口。
 * 解析失败属于"模型没按协议来"，直接判 failed，让上层重试。
 */
export function verifyChapterRewrite(
  raw: string,
  expected: readonly { id: string; text: string }[],
  options: VerifyOptions,
): VerifiedRewrite {
  const inputChars = expected.reduce((sum, block) => sum + countChars(block.text), 0)
  const parsed = parseMarked(raw)

  if (!parsed.ok) {
    return {
      status: 'failed',
      blocks: [],
      issues: parsed.failures.map((failure) => ({ kind: 'parse' as const, detail: describeFailure(failure) })),
      anchors: EMPTY_ANCHOR_REPORT,
      ratio: 0,
      inputChars,
      outputChars: 0,
    }
  }

  // 机械能修的先修：多出的 id 丢掉、顺序按原文排回去。
  // 只有“缺段/解析失败”才值得再花一次模型调用。
  const aligned = alignToExpected(expected, parsed.blocks)
  const issues: RewriteIssue[] = []
  const coverage = checkCoverage(
    expected.map((block) => block.id),
    aligned,
  )
  if (coverage.missing.length > 0) {
    issues.push({ kind: 'missing', detail: `漏掉 ${coverage.missing.length} 段：${coverage.missing.slice(0, 5).join('、')}` })
  }
  if (coverage.extra.length > 0) {
    issues.push({ kind: 'extra', detail: `多出 ${coverage.extra.length} 段：${coverage.extra.slice(0, 5).join('、')}` })
  }
  if (coverage.duplicated.length > 0) {
    issues.push({ kind: 'duplicate', detail: `重复 ${coverage.duplicated.length} 段` })
  }
  if (coverage.outOfOrder) {
    issues.push({ kind: 'outOfOrder', detail: '段落顺序与原文不一致' })
  }

  const emptyBlocks = aligned.filter((block) => block.text.trim() === '')
  if (emptyBlocks.length > 0) {
    issues.push({ kind: 'empty', detail: `${emptyBlocks.length} 段是空的` })
  }

  const outputChars = aligned.reduce((sum, block) => sum + countChars(block.text), 0)
  const ratio = inputChars === 0 ? 0 : outputChars / inputChars
  const minChars = options.minChars ?? LENGTH_WINDOW_MIN_CHARS
  if (inputChars >= minChars) {
    const [min, max] = options.window ?? MODE_LENGTH_WINDOW[options.mode]
    if (ratio < min) issues.push({ kind: 'tooShort', detail: `输出只有原文的 ${(ratio * 100).toFixed(0)}%（下限 ${(min * 100).toFixed(0)}%）` })
    if (ratio > max) issues.push({ kind: 'tooLong', detail: `输出是原文的 ${(ratio * 100).toFixed(0)}%（上限 ${(max * 100).toFixed(0)}%）` })
  } else if (inputChars > 0 && ratio < SHORT_CHAPTER_MIN_RATIO) {
    issues.push({ kind: 'tooShort', detail: `输出只有原文的 ${(ratio * 100).toFixed(0)}%，小章节也至少要写出原文的一半` })
  }

  // 润色（L1）本来就不许拆句子，别拿"像不像原文"去卡它
  const shallow = depthIssue(expected, aligned, options.mode)
  if (shallow !== null) issues.push(shallow)

  const structural = issues.some(
    (issue) => issue.kind !== 'tooShort' && issue.kind !== 'tooLong' && issue.kind !== 'tooSimilar',
  )
  const status: RewriteStatus = issues.length === 0 ? 'ok' : structural ? 'failed' : 'needs_review'

  // 事实锚点只做报告：不塞进 issues，免得数字缺失把一章直接判失败
  const sourceById = new Map(expected.map((block) => [block.id, block.text]))
  const anchors = checkAnchorBlocks(
    aligned.map((block) => ({ id: block.id, source: sourceById.get(block.id) ?? '', rewritten: block.text })),
  )

  return { status, blocks: aligned, issues, anchors, ratio, inputChars, outputChars }
}

/**
 * 「改得太浅」这一条：把原文和改写放在一起比 12 字片段。
 * L1 是润色，本来就该贴着原文走，不判。
 */
function depthIssue(
  expected: readonly { text: string }[],
  aligned: readonly { text: string }[],
  mode: RewriteMode,
): RewriteIssue | null {
  if (mode === 'L1') return null
  const depth = measureRewriteDepth(
    expected.map((block) => block.text).join('\n\n'),
    aligned.map((block) => block.text).join('\n\n'),
  )
  return depth.tooShallow ? { kind: 'tooSimilar', detail: depth.note } : null
}

/** 按输入 id 顺序取块：多余的丢掉，缺的留空由 coverage 报 */function alignToExpected(
  expected: readonly { id: string }[],
  blocks: readonly MarkedBlock[],
): MarkedBlock[] {
  const byId = new Map<string, MarkedBlock>()
  for (const block of blocks) {
    if (!byId.has(block.id)) byId.set(block.id, block)
  }
  return expected
    .map((target) => byId.get(target.id))
    .filter((block): block is MarkedBlock => block !== undefined)
}

function describeFailure(failure: { kind: string; id?: string }): string {
  switch (failure.kind) {
    case 'empty-input':
      return '模型什么都没返回'
    case 'no-marker':
      return '模型没有按标记协议输出（找不到任何 @@p 标记）'
    case 'duplicate-id':
      return `段落 id 重复：${failure.id ?? ''}`
    case 'empty-body':
      return `段落 ${failure.id ?? ''} 只有标记没有正文`
    default:
      return failure.kind
  }
}
