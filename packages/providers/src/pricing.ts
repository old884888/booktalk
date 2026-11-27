export type Currency = 'CNY' | 'USD'

export interface PriceEntry {
  /** 每百万输入 token 单价 */
  inputPerM: number
  /** 每百万输出 token 单价 */
  outputPerM: number
  currency: Currency
}

export type PriceTable = Readonly<Record<string, PriceEntry>>

/**
 * 示例价目表：仅用于跑通"跑之前先告诉用户多少钱"这条链路。
 * 真实价格随时变动，产品里由用户在设置里录入或从远端配置读取，绝不写死在代码里。
 */
export const SAMPLE_PRICE_TABLE: PriceTable = {
  'demo-flash': { inputPerM: 1, outputPerM: 8, currency: 'CNY' },
  'demo-standard': { inputPerM: 4, outputPerM: 16, currency: 'CNY' },
  'demo-frontier': { inputPerM: 20, outputPerM: 80, currency: 'CNY' },
}

export interface UsageLike {
  input: number
  output: number
}

export interface CostEstimate {
  amount: number
  currency: Currency
}

export function estimateCost(table: PriceTable, model: string, usage: UsageLike): CostEstimate | null {
  const entry = table[model]
  if (!entry) return null
  if (usage.input < 0 || usage.output < 0) return null
  const amount = (usage.input / 1_000_000) * entry.inputPerM + (usage.output / 1_000_000) * entry.outputPerM
  return { amount, currency: entry.currency }
}

export function formatCost(estimate: CostEstimate | null): string {
  if (!estimate) return '未配置价目'
  const symbol = estimate.currency === 'CNY' ? '¥' : '$'
  return estimate.amount < 1 ? `${symbol}${estimate.amount.toFixed(4)}` : `${symbol}${estimate.amount.toFixed(2)}`
}

/**
 * 整本书的成本预估：真实消耗约为原文的 2~3 倍输入（上下文注入 + 全书摘要），
 * 输出约等于原文。用于"开跑前确认"。
 */
export function estimateBookCost(
  table: PriceTable,
  model: string,
  sourceTokens: number,
  multiplier = 2.4,
): CostEstimate | null {
  return estimateCost(table, model, { input: Math.ceil(sourceTokens * multiplier), output: sourceTokens })
}
