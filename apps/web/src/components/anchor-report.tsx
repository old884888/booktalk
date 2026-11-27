import type { AnchorKindView, AnchorReportView } from '../lib/api'

const KIND_LABEL: Record<AnchorKindView, string> = {
  number: '数字',
  percent: '百分比',
  date: '日期',
  name: '专名',
}

const SIDE_STYLE = {
  missing: { background: 'rgba(255,149,0,0.14)', color: '#8a4f00' },
  extra: { background: 'rgba(0,113,227,0.10)', color: '#0062c4' },
} as const

/** 结果卡上的事实锚点：只报告，不参与 status；展开看原文片段 */
export function AnchorReportPanel({ report }: { report?: AnchorReportView | null | undefined }) {
  if (!report) return null
  const missing = report.findings.filter((finding) => finding.side === 'missing').length
  const extra = report.findings.length - missing
  if (missing === 0 && extra === 0) {
    if (report.checked === 0) return null
    return <p className="text-[11px] faint">事实锚点：已核对 {report.checked} 处，未发现缺失或改动。</p>
  }

  const visible = report.findings.slice(0, 20)
  const rest = report.findings.length - visible.length + report.omitted

  return (
    <details className="card-solid px-3 py-2 text-[11px]" style={{ background: 'rgba(0,113,227,0.06)', color: '#0062c4' }}>
      <summary className="cursor-pointer select-none">
        事实锚点：
        {missing > 0 ? `${missing} 处缺失` : ''}
        {missing > 0 && extra > 0 ? '，' : ''}
        {extra > 0 ? `${extra} 处新增` : ''}
        <span className="ml-1 faint">已核对 {report.checked} 处</span>
      </summary>

      <ul className="mt-2 space-y-1.5">
        {visible.map((finding, index) => (
          <li key={`${finding.side}-${finding.kind}-${finding.normalized}-${index}`} className="flex flex-wrap items-baseline gap-1.5">
            <span className="pill" style={{ ...SIDE_STYLE[finding.side], padding: '1px 7px', fontSize: 10 }}>
              {finding.side === 'missing' ? '缺失' : '新增'}
            </span>
            <span>
              {KIND_LABEL[finding.kind]}「{finding.value}」
            </span>
            {finding.snippet ? <span className="faint">{finding.snippet}</span> : null}
          </li>
        ))}
      </ul>

      {rest > 0 ? <p className="mt-2 faint">还有 {rest} 处没列出。</p> : null}
      <p className="mt-2 faint">只提示，不影响这一章的校验状态，导出也不会被拦。</p>
    </details>
  )
}
