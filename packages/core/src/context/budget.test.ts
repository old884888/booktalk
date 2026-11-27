import { describe, expect, it } from 'vitest'

import { CHAPTER_INPUT_BUDGET, assertChapterBudget, checkChapterBudget, isBudgetDrifting } from './budget'

describe('checkChapterBudget', () => {
  it('正常范围', () => {
    const report = checkChapterBudget([
      { name: 'style', tokens: 600 },
      { name: 'chapter', tokens: 3_500 },
    ])
    expect(report.total).toBe(4_100)
    expect(report.over).toBe(false)
    expect(report.warn).toBe(false)
  })

  it('进入预警区', () => {
    const report = checkChapterBudget([{ name: 'chapter', tokens: CHAPTER_INPUT_BUDGET.warnAt + 1 }])
    expect(report.warn).toBe(true)
    expect(report.over).toBe(false)
  })

  it('超过硬上限', () => {
    const report = checkChapterBudget([{ name: 'chapter', tokens: CHAPTER_INPUT_BUDGET.hardMax + 1 }])
    expect(report.over).toBe(true)
    expect(report.message).toContain('超过上限')
  })

  it('非法 token 数直接报错，而不是静默算成 0', () => {
    expect(() => checkChapterBudget([{ name: 'x', tokens: -1 }])).toThrowError(/非法/)
    expect(() => checkChapterBudget([{ name: 'x', tokens: Number.NaN }])).toThrowError(/非法/)
  })
})

describe('assertChapterBudget', () => {
  it('超限时抛出 E_CTX_BUDGET', () => {
    try {
      assertChapterBudget([{ name: 'chapter', tokens: 99_000 }])
      throw new Error('应当抛错')
    } catch (error) {
      expect((error as { code?: string }).code).toBe('E_CTX_BUDGET')
    }
  })

  it('未超限时返回报告', () => {
    expect(assertChapterBudget([{ name: 'chapter', tokens: 100 }]).total).toBe(100)
  })
})

describe('isBudgetDrifting', () => {
  it('样本不足时不报警', () => {
    expect(isBudgetDrifting([1, 2, 3])).toBe(false)
  })

  it('上下文随章号膨胀时报警', () => {
    expect(isBudgetDrifting([5_000, 5_000, 5_000, 5_000, 5_000, 9_000, 9_000, 9_000, 9_000, 9_000])).toBe(true)
  })

  it('稳定时安静', () => {
    expect(isBudgetDrifting(Array.from({ length: 12 }, () => 5_200))).toBe(false)
  })
})
