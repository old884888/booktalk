export function formatSpan(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  if (total < 60) return `${total} 秒`
  const minutes = total / 60
  if (minutes < 60) return `${minutes.toFixed(minutes < 10 ? 1 : 0)} 分钟`
  return `${Math.floor(minutes / 60)} 小时 ${Math.round(minutes % 60)} 分`
}

/**
 * 按"已完成的比例"推算剩余时间。
 * 前几章太慢，5 秒内先不显示，免得第一眼给出离谱数字。
 */
export function etaText(startedAt: string | null, progress: number): string | null {
  if (!startedAt || progress <= 0 || progress >= 100) return null
  const elapsed = Date.now() - Date.parse(startedAt)
  if (!Number.isFinite(elapsed) || elapsed < 5_000) return null
  const remaining = (elapsed / progress) * (100 - progress)
  return `已跑 ${formatSpan(elapsed)} · 预计还需 ${formatSpan(remaining)}`
}
