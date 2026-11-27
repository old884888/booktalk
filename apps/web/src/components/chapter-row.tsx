import { useState } from 'react'

import type { ChapterStatusView, ChapterSummary } from '../lib/api'
import { formatCharCount } from '../lib/api'
import { STRUCTURE_EDIT_VISIBLE } from '../lib/chapter-structure-edit'

export interface ChapterRowProps {
  chapter: ChapterSummary
  active: boolean
  busy: boolean
  status: ChapterStatusView | undefined
  onSelect: () => void
  onRename: (title: string) => Promise<void>
  onSplit: () => void
  onDelete: () => Promise<void>
}

type Tone = 'ok' | 'needs_review' | 'reviewed' | 'failed' | 'none'

const TONE: Record<Tone, { label: string; color: string; row: string; bar: string; pill: string; title: string }> = {
  ok: {
    label: '已改',
    color: '#248a3d',
    row: 'rgba(52,199,89,0.07)',
    bar: 'rgba(52,199,89,0.75)',
    pill: 'rgba(52,199,89,0.16)',
    title: '已改写，通过校验',
  },
  needs_review: {
    label: '待复核',
    color: '#a85a00',
    row: 'rgba(255,159,10,0.13)',
    bar: '#ff9f0a',
    pill: 'rgba(255,159,10,0.22)',
    title: '已改写，长度不在建议区间，等你确认',
  },
  reviewed: {
    label: '已复核',
    color: '#0062c4',
    row: 'rgba(0,113,227,0.07)',
    bar: 'rgba(0,113,227,0.6)',
    pill: 'rgba(0,113,227,0.14)',
    title: '待复核版本已由你人工确认',
  },
  failed: {
    label: '失败',
    color: '#d70015',
    row: 'rgba(255,59,48,0.09)',
    bar: 'rgba(255,59,48,0.7)',
    pill: 'rgba(255,59,48,0.14)',
    title: '改写失败，可以重做这一章',
  },
  none: { label: '', color: '', row: 'transparent', bar: '', pill: '', title: '未改写' },
}

function toneOf(status: ChapterStatusView | undefined): Tone {
  if (!status) return 'none'
  if (status.status === 'needs_review') return status.reviewed ? 'reviewed' : 'needs_review'
  return status.status
}

const TINY = { padding: '1px 5px', fontSize: 10 } as const

function RowActions({
  busy,
  onSplit,
  onEdit,
  onDelete,
}: {
  busy: boolean
  onSplit: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div className="hidden shrink-0 gap-0.5 group-hover:flex">
      {STRUCTURE_EDIT_VISIBLE ? (
        <button type="button" disabled={busy} onClick={onSplit} className="btn btn-ghost btn-sm" style={TINY} title="把这一章拆成两章">
          拆
        </button>
      ) : null}
      <button type="button" disabled={busy} onClick={onEdit} className="btn btn-ghost btn-sm" style={TINY}>
        改名
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onDelete}
        className="btn btn-sm"
        style={{ ...TINY, background: 'rgba(255,59,48,0.10)', color: '#d70015' }}
      >
        删
      </button>
    </div>
  )
}

/** 目录里的一行：整行按状态着色，右侧有文字标签；只负责跳章、改名/删章 */
export function ChapterRow(props: ChapterRowProps) {
  const { chapter, active, busy, status } = props
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(chapter.title)
  const tone = TONE[toneOf(status)]

  const commit = async (): Promise<void> => {
    const title = draft.trim()
    setEditing(false)
    if (title !== '' && title !== chapter.title) await props.onRename(title)
  }

  return (
    <li
      className="group flex items-center gap-1.5 rounded-xl px-2 py-2 transition-colors hover:bg-[rgba(120,120,128,0.08)]"
      style={{
        background: active ? 'rgba(0,113,227,0.10)' : tone.row,
        boxShadow: tone.bar === '' ? undefined : `inset 3px 0 0 ${tone.bar}`,
      }}
      title={tone.title}
    >
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void commit()
            if (event.key === 'Escape') {
              setDraft(chapter.title)
              setEditing(false)
            }
          }}
          className="field min-w-0 flex-1"
          style={{ padding: '4px 8px', fontSize: 12 }}
        />
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={props.onSelect}
            className="flex min-w-0 flex-1 items-baseline gap-2 text-left"
            title={chapter.title}
          >
            <span className={`mono shrink-0 text-[10px] ${active ? 'text-[#0071e3]' : 'faint'}`}>
              {String(chapter.idx + 1).padStart(3, '0')}
            </span>
            <span className={`truncate text-xs ${active ? 'font-medium' : ''}`}>{chapter.title}</span>
          </button>

          {tone.label !== '' ? (
            <span
              className="shrink-0 rounded-md px-1.5 py-[1px] text-[9px] leading-4"
              style={{ background: tone.pill, color: tone.color }}
            >
              {tone.label}
            </span>
          ) : null}

          <span className="shrink-0 mono text-[10px] faint">{formatCharCount(chapter.charCount)}</span>

          <RowActions
            busy={busy}
            onSplit={props.onSplit}
            onEdit={() => setEditing(true)}
            onDelete={() => void props.onDelete()}
          />
        </div>
      )}
    </li>
  )
}
