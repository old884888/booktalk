import type { ChapterSelection } from '../hooks/use-chapter-selection'
import type { ChapterStatusView, ChapterSummary } from '../lib/api'
import { formatCharCount } from '../lib/api'

const MARK: Record<'ok' | 'needs_review' | 'reviewed' | 'failed', { icon: string; color: string; label: string }> = {
  ok: { icon: '✓', color: '#248a3d', label: '已改写，通过校验' },
  needs_review: { icon: '!', color: '#b25e00', label: '已改写，长度待复核' },
  reviewed: { icon: '✓', color: '#0062c4', label: '待复核版本已人工确认' },
  failed: { icon: '×', color: '#d70015', label: '改写失败' },
}

export interface ChapterPickerProps {
  chapters: ChapterSummary[]
  statusByIdx: Map<number, ChapterStatusView>
  /** 还没改过的章节 idx，用来做「只选未改」 */
  unrewrittenIdx: number[]
  selection: ChapterSelection
}

/** 批量改写的选章列表：勾选在抽屉里做，正文那边不再挂一列勾选框 */
export function ChapterPicker({ chapters, statusByIdx, unrewrittenIdx, selection }: ChapterPickerProps) {
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px]">
        <span className="font-medium" style={{ color: '#0062c4' }}>
          {selection.count === 0 ? '没选章节 = 改整本' : `已选 ${selection.count} 章`}
        </span>
        <span className="faint">共 {chapters.length} 章 · shift 点可连选</span>
        <div className="ml-auto flex gap-1">
          <button type="button" className="btn btn-ghost btn-sm" onClick={selection.selectAll}>
            全选
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={unrewrittenIdx.length === 0}
            onClick={() => selection.selectOnly(unrewrittenIdx)}
          >
            只选未改（{unrewrittenIdx.length}）
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={selection.count === 0} onClick={selection.clear}>
            清空
          </button>
        </div>
      </div>

      <ul className="card-solid max-h-[36vh] overflow-y-auto p-1">
        {chapters.map((chapter) => {
          const selected = selection.isSelected(chapter.idx)
          const status = statusByIdx.get(chapter.idx)
          const mark = status
            ? status.status === 'needs_review' && status.reviewed
              ? MARK.reviewed
              : MARK[status.status]
            : null
          return (
            <li key={chapter.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={selected}
                onClick={(event) => selection.toggle(chapter.idx, event.shiftKey)}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-[7px] text-left transition-colors ${
                  selected ? 'bg-[rgba(0,113,227,0.08)]' : 'hover:bg-[rgba(120,120,128,0.08)]'
                }`}
              >
                <span
                  aria-hidden
                  className={`flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-[5px] border text-[9px] leading-none ${
                    selected ? 'border-[#0071e3] bg-[#0071e3] text-white' : 'border-[#c7c7cc] text-transparent'
                  }`}
                >
                  ✓
                </span>
                <span className="mono w-8 shrink-0 text-[10px] faint">{String(chapter.idx + 1).padStart(3, '0')}</span>
                <span className="min-w-0 flex-1 truncate text-[12px]">{chapter.title}</span>
                {mark ? (
                  <span className="shrink-0 mono text-[11px]" style={{ color: mark.color }} title={mark.label}>
                    {mark.icon}
                  </span>
                ) : null}
                <span className="shrink-0 mono text-[10px] faint">{formatCharCount(chapter.charCount)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
