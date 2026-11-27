import { AppError } from '../errors'

/**
 * 单章上下文预算。核心红线（见 docs/技术选型与上下文架构-v0.1.md §B2）：
 * 单章输入 token 不得随章号增长，整本每一章都稳定在 target 附近。
 */
export const CHAPTER_INPUT_BUDGET = {
  target: 6_000,
  warnAt: 8_000,
  hardMax: 12_000,
} as const

export interface TokenSection {
  name: string
  tokens: number
}

export interface BudgetReport {
  total: number
  over: boolean
  warn: boolean
  breakdown: readonly TokenSection[]
  message: string
}

export function checkChapterBudget(
  sections: readonly TokenSection[],
  hardMax: number = CHAPTER_INPUT_BUDGET.hardMax,
): BudgetReport {
  for (const section of sections) {
    if (!Number.isFinite(section.tokens) || section.tokens < 0) {
      throw new AppError('E_CTX_BUDGET', `上下文区块 ${section.name} 的 token 数非法：${section.tokens}`)
    }
  }
  const total = sections.reduce((sum, section) => sum + section.tokens, 0)
  const over = total > hardMax
  const warn = !over && total > CHAPTER_INPUT_BUDGET.warnAt
  const message = over
    ? `单章输入 ${total} token 超过上限 ${hardMax}，装配器需要裁剪`
    : warn
      ? `单章输入 ${total} token 已进入预警区（目标 ${CHAPTER_INPUT_BUDGET.target}）`
      : `单章输入 ${total} token，正常`
  return { total, over, warn, breakdown: sections, message }
}

export function assertChapterBudget(
  sections: readonly TokenSection[],
  hardMax: number = CHAPTER_INPUT_BUDGET.hardMax,
): BudgetReport {
  const report = checkChapterBudget(sections, hardMax)
  if (report.over) {
    throw new AppError('E_CTX_BUDGET', report.message, { context: { total: report.total, hardMax } })
  }
  return report
}

/**
 * 漂移检测：如果后五章的上下文比前五章平均膨胀超过 tolerance，
 * 说明状态层在累积，装配器写错了——这是架构红线，不是性能问题。
 */
export function isBudgetDrifting(perChapterTotals: readonly number[], tolerance = 1.25): boolean {
  if (perChapterTotals.length < 10) return false
  const average = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length
  const head = average(perChapterTotals.slice(0, 5))
  const tail = average(perChapterTotals.slice(-5))
  if (head === 0) return false
  return tail > head * tolerance
}
