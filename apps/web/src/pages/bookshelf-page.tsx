import { useCallback, useEffect, useState } from 'react'

import { BookCard } from '../components/book-card'
import { UploadDropzone } from '../components/upload-dropzone'
import { importBook, listBooks } from '../lib/api'
import type { BookSummary } from '../lib/api'

function useBookshelf(onOpen: (id: string) => void) {
  const [books, setBooks] = useState<BookSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [importing, setImporting] = useState(false)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setBooks(await listBooks())
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '读取书架失败')
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const upload = useCallback(
    async (file: File): Promise<void> => {
      setImporting(true)
      setError(null)
      setWarnings([])
      try {
        const result = await importBook(file)
        setWarnings(result.warnings)
        await refresh()
        onOpen(result.book.id)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '导入失败')
      } finally {
        setImporting(false)
      }
    },
    [onOpen, refresh],
  )

  return { books, error, warnings, importing, upload }
}

export function BookshelfPage({ onOpen }: { onOpen: (id: string) => void }) {
  const shelf = useBookshelf(onOpen)

  return (
    <div className="space-y-6">
      <UploadDropzone importing={shelf.importing} onFile={(file) => void shelf.upload(file)} />

      {shelf.error ? <p className="pill pill-red w-full justify-start px-3 py-2 text-xs">{shelf.error}</p> : null}

      {shelf.warnings.length > 0 ? (
        <ul className="card space-y-1 px-4 py-3 text-xs" style={{ color: '#b25e00' }}>
          {shelf.warnings.map((warning) => (
            <li key={warning}>· {warning}</li>
          ))}
        </ul>
      ) : null}

      {shelf.books === null ? (
        <p className="py-10 text-center text-sm muted">读取书架…</p>
      ) : shelf.books.length === 0 ? (
        <p className="py-10 text-center text-sm muted">书架还是空的。导入一本试试。</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shelf.books.map((book) => (
            <li key={book.id}>
              <BookCard book={book} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
