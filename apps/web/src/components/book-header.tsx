import type { BookIndex } from '../lib/api'
import { formatCharCount } from '../lib/api'

export interface BookHeaderProps {
  book: BookIndex
  busy: boolean
  onBack: () => void
  onDelete: () => void
}

export function BookHeader({ book, busy, onBack, onDelete }: BookHeaderProps) {
  const totalChars = book.chapters.reduce((sum, chapter) => sum + chapter.charCount, 0)
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <button type="button" onClick={onBack} className="btn btn-ghost mb-2" style={{ padding: '2px 0' }}>
          ← 书架
        </button>
        <h2 className="truncate text-[22px] font-semibold tracking-tight">{book.meta.title}</h2>
        <p className="mt-1 text-[11px] faint mono">
          {book.meta.author || '作者未知'} · {book.chapters.length} 章 · {formatCharCount(totalChars)} ·{' '}
          {book.meta.format.toUpperCase()}
        </p>
      </div>
      <button type="button" disabled={busy} onClick={onDelete} className="btn btn-danger btn-sm">
        删除这本书
      </button>
    </div>
  )
}
