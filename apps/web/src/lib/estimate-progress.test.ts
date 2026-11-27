import { describe, expect, it } from 'vitest'

import { estimatePercent } from './estimate-progress'

describe('estimatePercent', () => {
  it('从 1% 起步，不会一上来就显示 0', () => {
    expect(estimatePercent(0)).toBe(1)
  })

  it('12 秒约过半，之后越来越慢', () => {
    expect(estimatePercent(12_000)).toBe(61)
    expect(estimatePercent(24_000)).toBeGreaterThan(estimatePercent(12_000))
    expect(estimatePercent(36_000) - estimatePercent(24_000)).toBeLessThan(
      estimatePercent(24_000) - estimatePercent(12_000),
    )
  })

  it('封顶 92%，不会假装完成', () => {
    expect(estimatePercent(10 * 60_000)).toBe(92)
    expect(estimatePercent(Number.POSITIVE_INFINITY)).toBe(92)
  })
})
