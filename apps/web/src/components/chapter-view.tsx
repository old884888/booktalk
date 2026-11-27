import { useState } from 'react'

import type { ChapterFile, ChapterStatusView, RewriteModeId } from '../lib/api'
import { Segmented } from '../motion'
import { ChapterPreview } from './chapter-preview'
import { ChapterProgress } from './chapter-progress'
import { ChapterResult } from './chapter-result'

export interface ChapterViewProps {
  bookId: string
  chapter: ChapterFile | null
  loading: boolean
  chapterIdx: number
  total: number
  status: ChapterStatusView | undefined
  revision: number
  styleId: string
  mode: RewriteModeId
  rewriting: boolean
  onRewrite: () => Promise<void>
  onChanged: () => void
  onNavigate: (idx: number) => void
}

type ViewId = 'read' | 'rewrite'

function statusPill(status: ChapterStatusView | undefined): { label: string; className: string } {
  if (!status) return { label: '未改写', className: 'pill' }
  if (status.status === 'ok') return { label: '已改写', className: 'pill pill-green' }
  if (status.status === 'needs_review') {
    return status.reviewed
      ? { label: '已复核', className: 'pill pill-blue' }
      : { label: '已改写 · 待复核', className: 'pill pill-amber' }
  }
  return { label: '改写失败', className: 'pill pill-red' }
}

/** 阅读器：同一章在「原文 / 改写」之间切，改这一章就在旁边 */
export function ChapterView(props: ChapterViewProps) {
  const [view, setView] = useState<ViewId>('read')
  const { chapterIdx, total } = props
  const badge = statusPill(props.status)

  const run = async (): Promise<void> => {
    await props.onRewrite()
    setView('rewrite')
  }

  return (
    <article className="card p-6 xl:p-8">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <span className="mono text-[11px] faint">
          第 {chapterIdx + 1} 章 · 共 {total} 章
        </span>
        <span className={badge.className}>{badge.label}</span>
        {props.status?.status === 'needs_review' && !props.status.reviewed ? (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setView('rewrite')}>
            去复核
          </button>
        ) : null}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented
            ariaLabel="原文与改写"
            value={view}
            onChange={setView}
            items={[
              { id: 'read', label: '原文' },
              { id: 'rewrite', label: '改写' },
            ]}
          />
          <button type="button" className="btn btn-primary btn-sm" disabled={props.rewriting} onClick={() => void run()}>
            {props.rewriting ? '改写中…' : props.status ? '重做这一章' : '改这一章'}
          </button>
        </div>
      </div>

      {props.rewriting ? <ChapterProgress active /> : null}

      {view === 'read' ? (
        <ChapterPreview bookId={props.bookId} chapter={props.chapter} loading={props.loading} />
      ) : (
        <ChapterResult
          bookId={props.bookId}
          chapterIdx={chapterIdx}
          chapter={props.chapter}
          styleId={props.styleId}
          mode={props.mode}
          revision={props.revision}
          onRewrite={() => void run()}
          onChanged={props.onChanged}
          busy={props.rewriting}
        />
      )}

      <div className="hairline mt-10 flex items-center justify-between gap-3 border-t pt-4">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={chapterIdx <= 0}
          onClick={() => props.onNavigate(chapterIdx - 1)}
        >
          ← 上一章
        </button>
        <span className="min-w-0 truncate mono text-[11px] faint">{props.chapter?.title ?? ''}</span>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={chapterIdx >= total - 1}
          onClick={() => props.onNavigate(chapterIdx + 1)}
        >
          下一章 →
        </button>
      </div>
    </article>
  )
}
