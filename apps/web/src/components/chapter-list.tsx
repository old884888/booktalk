import type { ChapterStatusView, ChapterSummary } from '../lib/api'
import { ChapterRow } from './chapter-row'

export interface ChapterListProps {
  chapters: ChapterSummary[]
  activeIdx: number | null
  busy: boolean
  /** 当前风格 + 档位下每章的状态，没改过的章节不在表里 */
  statusByIdx: Map<number, ChapterStatusView>
  onSelect: (idx: number) => void
  onRename: (idx: number, title: string) => Promise<void>
  onSplit: (idx: number, title: string) => void
  onDelete: (idx: number) => Promise<void>
}

export function ChapterList(props: ChapterListProps) {
  const { chapters, activeIdx, busy, statusByIdx } = props

  return (
    <ol className="space-y-0.5">
      {chapters.map((chapter) => (
        <ChapterRow
          key={chapter.id}
          chapter={chapter}
          active={chapter.idx === activeIdx}
          busy={busy}
          status={statusByIdx.get(chapter.idx)}
          onSelect={() => props.onSelect(chapter.idx)}
          onRename={(title) => props.onRename(chapter.idx, title)}
          onSplit={() => props.onSplit(chapter.idx, chapter.title)}
          onDelete={() => props.onDelete(chapter.idx)}
        />
      ))}
    </ol>
  )
}

/** 目录顶上的细进度条，省得为了看「改到哪了」专门开一次面板 */
export function ChapterProgress({ done, total }: { done: number; total: number }) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100)
  return (
    <div className="px-2 pb-2 pt-1" title={`${done} / ${total} 章已改写`}>
      <div className="mb-1 flex items-center justify-between mono text-[10px] faint">
        <span>已改 {done}</span>
        <span>
          {total} 章 · {percent}%
        </span>
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: 'rgba(120,120,128,0.18)' }}>
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{ width: `${percent}%`, background: 'linear-gradient(90deg,#0a84ff,#0071e3)' }}
        />
      </div>
    </div>
  )
}
