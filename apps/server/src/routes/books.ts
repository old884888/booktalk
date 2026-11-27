import { readFile } from 'node:fs/promises'

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import type { SqliteDb } from '../db/client'
import type { Logger } from '../log/logger'
import { deleteBook, deleteChapter, mergeWithNext, renameChapterTitle, setChapterLevel } from '../books/edit-service'
import type { EditDeps } from '../books/edit-service'
import { importBook } from '../books/import-service'
import { assetFile } from '../books/paths'
import { countRewrittenChapters } from '../books/rewrite-count'
import { readChapterFile, readIndex } from '../books/storage'
import { readStyleUsage } from '../books/style-usage'
import { registerChapterSplitRoutes } from './chapter-split'

export interface BookDeps {
  dataDir: string
  db: SqliteDb
  logger: Logger
}

interface BookRow {
  id: string
  title: string
  author: string
  lang: string
  format: string
  status: string
  created_at: string
  chapter_count: number
  char_count: number
}

const patchSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
})

function parseIdx(raw: string): number {
  const idx = Number.parseInt(raw, 10)
  if (!Number.isInteger(idx) || idx < 0) {
    throw Object.assign(new Error('章节序号不合法'), { statusCode: 400 })
  }
  return idx
}

export function registerBookRoutes(app: FastifyInstance, deps: BookDeps): void {
  const edit: EditDeps = { dataDir: deps.dataDir, db: deps.db, logger: deps.logger }
  registerChapterSplitRoutes(app, { dataDir: deps.dataDir, edit })

  app.post('/api/books/import', async (request, reply) => {
    if (!request.isMultipart()) return reply.code(400).send({ error: '请用 multipart/form-data 上传文件' })
    const upload = await request.file()
    if (!upload) return reply.code(400).send({ error: '没有收到文件' })
    const buffer = await upload.toBuffer()
    const result = await importBook(deps, { filename: upload.filename, buffer })
    return reply.code(201).send(result)
  })

  app.get('/api/books', async () => {
    const rows = deps.db
      .prepare(
        `SELECT b.id, b.title, b.author, b.lang, b.format, b.status, b.created_at,
                COUNT(c.id) AS chapter_count, COALESCE(SUM(c.char_count), 0) AS char_count
         FROM books b LEFT JOIN chapters c ON c.book_id = b.id
         GROUP BY b.id ORDER BY b.created_at DESC`,
      )
      .all() as BookRow[]
    return {
      books: await Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          title: row.title,
          author: row.author,
          lang: row.lang,
          format: row.format,
          status: row.status,
          createdAt: row.created_at,
          chapterCount: row.chapter_count,
          charCount: row.char_count,
          rewrittenChapters: await countRewrittenChapters(deps.dataDir, row.id),
        })),
      ),
    }
  })

  app.get('/api/books/:id', async (request) => {
    const { id } = request.params as { id: string }
    return { book: await readIndex(deps.dataDir, id) }
  })

  // 风格下拉框的「本书改过 N 章」标签：只扫 out/ 文件名，不读结果内容
  app.get('/api/books/:id/style-usage', async (request) => {
    const { id } = request.params as { id: string }
    return { usage: await readStyleUsage(deps.dataDir, id) }
  })

  app.get('/api/books/:id/chapters/:idx', async (request) => {
    const { id, idx } = request.params as { id: string; idx: string }
    return { chapter: await readChapterFile(deps.dataDir, id, parseIdx(idx)) }
  })

  app.patch('/api/books/:id/chapters/:idx', async (request) => {
    const { id, idx } = request.params as { id: string; idx: string }
    const patch = patchSchema.parse(request.body ?? {})
    const chapterIdx = parseIdx(idx)

    if (patch.title !== undefined) {
      await renameChapterTitle(edit, id, chapterIdx, patch.title)
    }
    if (patch.level !== undefined) {
      await setChapterLevel(edit, id, chapterIdx, patch.level)
    }
    return { book: await readIndex(deps.dataDir, id) }
  })

  app.delete('/api/books/:id/chapters/:idx', async (request) => {
    const { id, idx } = request.params as { id: string; idx: string }
    return { book: await deleteChapter(edit, id, parseIdx(idx)) }
  })

  app.post('/api/books/:id/chapters/:idx/merge-next', async (request) => {
    const { id, idx } = request.params as { id: string; idx: string }
    return { book: await mergeWithNext(edit, id, parseIdx(idx)) }
  })

  app.delete('/api/books/:id', async (request) => {
    const { id } = request.params as { id: string }
    await deleteBook(edit, id)
    return { ok: true }
  })

  // 原书图片只读：本地预览用，导出时再从磁盘原样拷回去
  app.get('/api/books/:id/assets/:name', async (request, reply) => {
    const { id, name } = request.params as { id: string; name: string }
    try {
      const bytes = await readFile(assetFile(deps.dataDir, id, name))
      return reply.type(mimeOfAsset(name)).header('Cache-Control', 'private, max-age=3600').send(bytes)
    } catch {
      return reply.code(404).send({ error: '图片不存在' })
    }
  })
}

const ASSET_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
}

function mimeOfAsset(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  return ASSET_MIME[ext] ?? 'application/octet-stream'
}
