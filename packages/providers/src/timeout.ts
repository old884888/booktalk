/**
 * 请求超时不能是一个固定值：非流式请求要等模型把整段生成完才返回，
 * 60 秒对 3000 字的章都嫌短，对 1.6 万 token 的上限更是必超时。
 * 这里按 max_tokens 给一个上限：基础 60 秒 + 每 token 50ms（约 20 token/s），
 * 封顶 10 分钟。真正的提前结束靠取消信号，不靠这个超时。
 */
export interface TimeoutOptions {
  baseMs?: number
  perTokenMs?: number
  maxMs?: number
}

const DEFAULT_BASE_MS = 60_000
const DEFAULT_PER_TOKEN_MS = 50
const DEFAULT_MAX_MS = 600_000

export function timeoutForTokens(maxTokens: number, options: TimeoutOptions = {}): number {
  const base = options.baseMs ?? DEFAULT_BASE_MS
  const perToken = options.perTokenMs ?? DEFAULT_PER_TOKEN_MS
  const max = options.maxMs ?? DEFAULT_MAX_MS
  const tokens = Number.isFinite(maxTokens) ? Math.max(1, Math.floor(maxTokens)) : 1
  return Math.min(max, Math.max(base, Math.round(base + tokens * perToken)))
}
