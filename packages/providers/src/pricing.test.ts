import { describe, expect, it } from 'vitest'

import { SAMPLE_PRICE_TABLE, estimateBookCost, estimateCost, formatCost } from './pricing'

const table = {
  'm-cheap': { inputPerM: 1, outputPerM: 8, currency: 'CNY' as const },
  'm-pro': { inputPerM: 10, outputPerM: 30, currency: 'USD' as const },
}

describe('estimateCost', () => {
  it('按百万 token 单价折算', () => {
    const estimate = estimateCost(table, 'm-cheap', { input: 500_000, output: 200_000 })
    expect(estimate?.amount).toBeCloseTo(2.1, 6)
    expect(estimate?.currency).toBe('CNY')
  })

  it('未知模型返回 null，而不是默默算成 0', () => {
    expect(estimateCost(table, 'not-configured', { input: 1, output: 1 })).toBeNull()
  })

  it('负用量返回 null', () => {
    expect(estimateCost(table, 'm-cheap', { input: -1, output: 0 })).toBeNull()
  })
})

describe('formatCost', () => {
  it('小于一元保留四位', () => {
    expect(formatCost({ amount: 0.0423, currency: 'CNY' })).toBe('¥0.0423')
  })

  it('大于一元保留两位', () => {
    expect(formatCost({ amount: 12.345, currency: 'USD' })).toBe('$12.35')
  })

  it('未配置价目时明说', () => {
    expect(formatCost(null)).toBe('未配置价目')
  })
})

describe('estimateBookCost', () => {
  it('30 万字的成本落在可解释区间', () => {
    const tokens = 200_000
    const estimate = estimateBookCost(SAMPLE_PRICE_TABLE, 'demo-flash', tokens)
    expect(estimate).not.toBeNull()
    expect(estimate!.amount).toBeGreaterThan(2)
    expect(estimate!.amount).toBeLessThan(10)
  })

  it('默认倍数考虑了摘要与上下文注入', () => {
    const tokens = 100_000
    const withMultiplier = estimateBookCost(table, 'm-cheap', tokens, 2.4)
    const single = estimateCost(table, 'm-cheap', { input: 240_000, output: 100_000 })
    expect(withMultiplier?.amount).toBeCloseTo(single!.amount, 6)
  })
})
