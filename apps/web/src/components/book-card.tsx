import type { BookSummary } from '../lib/api'
import { formatCharCount } from '../lib/api'

export function BookCard({ book, onOpen }: { book: BookSummary; onOpen: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onOpen(book.id)} className="card card-hover h-full w-full p-5 text-left">
      <div className="flex items-start justify-between gap-3">
        <h3 className="line-clamp-2 text-[15px] font-semibold leading-6">{book.title}</h3>
        <span className="pill shrink-0 uppercase">{book.format}</span>
      </div>
      <p className="mt-1 truncate text-xs muted">{book.author || '作者未知'}</p>
      <div className="mt-4 flex items-center gap-2 text-[11px] faint mono">
        <span>{book.chapterCount} 章</span>
        <span className="h-1 w-1 rounded-full bg-[#d2d2d7]" />
        <span>{formatCharCount(book.charCount)}</span>
        <span className="h-1 w-1 rounded-full bg-[#d2d2d7]" />
        <span style={book.rewrittenChapters > 0 ? { color: '#248a3d' } : undefined}>
          改写 {book.rewrittenChapters} 章
        </span>
      </div>
    </button>
  )
}
