import { describe, expect, it } from 'vitest'

import { DEFAULT_RETRY_POLICY, backoffDelay, isRetryableStatus, shouldRetry } from './retry'

const policy = DEFAULT_RETRY_POLICY

describe('backoffDelay', () => {
  it('指数增长且封顶', () => {
    expect(backoffDelay(1, policy)).toBe(800)
    expect(backoffDelay(2, policy)).toBe(1_600)
    expect(backoffDelay(3, policy)).toBe(3_200)
    expect(backoffDelay(20, policy)).toBe(policy.maxMs)
  })

  it('抖动由注入的 rng 决定，不用 Math.random', () => {
    const noJitter = backoffDelay(1, policy, () => 0)
    const maxJitter = backoffDelay(1, policy, () => 1)
    expect(noJitter).toBe(800)
    expect(maxJitter).toBe(1_000)
  })

  it('attempt 非法值不会算成负数或 NaN', () => {
    expect(backoffDelay(0, policy)).toBe(800)
    expect(backoffDelay(-5, policy)).toBe(800)
  })
})

describe('isRetryableStatus', () => {
  it('限流与 5xx 可重试', () => {
    expect(isRetryableStatus(429)).toBe(true)
    expect(isRetryableStatus(503)).toBe(true)
  })

  it('参数错误与鉴权失败不可重试', () => {
    expect(isRetryableStatus(400)).toBe(false)
    expect(isRetryableStatus(401)).toBe(false)
    expect(isRetryableStatus(404)).toBe(false)
  })
})

describe('shouldRetry', () => {
  it('达到最大次数后停止', () => {
    expect(shouldRetry(1, policy)).toBe(true)
    expect(shouldRetry(2, policy)).toBe(true)
    expect(shouldRetry(3, policy)).toBe(false)
  })
})
