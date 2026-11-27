/**
 * 单章改写没有服务端进度回报，这里按耗时估一条曲线：
 * 12 秒约 55%，之后逐渐放缓，封顶 92%，不假装已经 100%。
 */
export function estimatePercent(elapsedMs: number): number {
  const elapsed = Math.max(0, elapsedMs)
  const percent = 1 + 95 * (1 - Math.exp(-elapsed / 12_000))
  return Math.min(92, Math.round(percent))
}
