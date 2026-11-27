import { useRewriteProgress } from '../hooks/use-rewrite-progress'

/** 单章改写中的估算进度条：让“改这一章”的等待不是干转圈 */
export function ChapterProgress({ active }: { active: boolean }) {
  const percent = useRewriteProgress(active)
  if (!active) return null

  return (
    <div className="mt-3 mb-3" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="改写进度">
      <div className="flex items-center justify-between text-[11px] faint">
        <span>正在改写这一章…</span>
        <span className="mono">{percent}%</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'rgba(120,120,128,0.18)' }}>
        <div
          className="h-full rounded-full transition-[width] duration-300"
          style={{ width: `${percent}%`, background: 'linear-gradient(90deg,#0a84ff,#0071e3)' }}
        />
      </div>
      <p className="mt-1 text-[10px] faint">进度按耗时估算，不是模型实时回报。</p>
    </div>
  )
}
