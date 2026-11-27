import { describe, expect, it } from 'vitest'

import { timeoutForTokens } from './timeout'

describe('timeoutForTokens', () => {
  it('4000 token 给 260 秒，足够 20 token/s 的端点写完', () => {
    expect(timeoutForTokens(4_000)).toBe(260_000)
  })

  it('封顶 10 分钟，不会因为 16000 token 挂一小时', () => {
    expect(timeoutForTokens(16_000)).toBe(600_000)
    expect(timeoutForTokens(100_000)).toBe(600_000)
  })

  it('非法/极小值退回基础 60 秒', () => {
    expect(timeoutForTokens(0)).toBe(60_050)
    expect(timeoutForTokens(Number.NaN)).toBe(60_050)
  })

  it('参数可覆盖，测试里不用真等', () => {
    expect(timeoutForTokens(100, { baseMs: 1_000, perTokenMs: 10, maxMs: 5_000 })).toBe(2_000)
    expect(timeoutForTokens(1_000, { baseMs: 1_000, perTokenMs: 10, maxMs: 5_000 })).toBe(5_000)
  })
})
