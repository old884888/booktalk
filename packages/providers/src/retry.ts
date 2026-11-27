export interface RetryPolicy {
  maxAttempts: number
  baseMs: number
  maxMs: number
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseMs: 800,
  maxMs: 20_000,
}

/** 这些状态码值得重试；4xx 里的参数错误重试只会更糟 */
export const RETRYABLE_STATUS: ReadonlySet<number> = new Set([408, 409, 425, 429, 500, 502, 503, 504])

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUS.has(status)
}

/**
 * 第 attempt 次失败后等多久（attempt 从 1 开始）。
 * rng 必须注入：core/测试里不许用 Math.random。
 */
export function backoffDelay(
  attempt: number,
  policy: RetryPolicy = DEFAULT_RETRY_POLICY,
  rng: () => number = () => 0,
): number {
  const safeAttempt = Math.max(1, Math.floor(attempt))
  const exponential = policy.baseMs * 2 ** (safeAttempt - 1)
  const capped = Math.min(policy.maxMs, exponential)
  const jitter = capped * 0.25 * rng()
  return Math.round(capped + jitter)
}

export function shouldRetry(attempt: number, policy: RetryPolicy = DEFAULT_RETRY_POLICY): boolean {
  return attempt < policy.maxAttempts
}
