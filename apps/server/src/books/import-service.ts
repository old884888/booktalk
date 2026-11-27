import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'

import { importEpub, importTxt } from '@booktalk/adapters'
import type { ImportedAsset } from '@booktalk/adapters'
import { AppError, buildBookIr } from '@booktalk/core'
import type { BookIr, ChapterIr } from '@booktalk/core'

import type { SqliteDb } from '../db/client'
import type { Logger } from '../log/logger'
import { writeFileAtomic } from './atomic-write'
import { bookDir, sourceDir } from './paths'
import type { BookIndex } from './storage'
import { removeBookDir, safeFileName, saveBook } from './storage'

export interface ImportDeps {
  dataDir: string
  db: SqliteDb
  logger: Logger
}

export interface ImportInput {
  filename: string
  buffer: Buffer
}

export interface ImportOutput {
  book: BookIndex
  warnings: string[]
}

export async function importBook(deps: ImportDeps, input: ImportInput): Promise<ImportOutput> {
  if (input.buffer.length === 0) throw new AppError('E_PARSE_INPUT', '文件是空的')
  const format = detectFormat(input.filename, input.buffer)
  const bookId = randomUUID()
  await mkdir(sourceDir(deps.dataDir, bookId), { recursive: true })
  const savedPath = join(sourceDir(deps.dataDir, bookId), safeFileName(input.filename))
  await writeFileAtomic(savedPath, input.buffer)

  try {
    const imported = format === 'epub' ? await importEpub(savedPath) : await importTxt(savedPath, stemOf(input.filename))
    const book = buildIr(bookId, format, imported)
    // 原文件上面已经落盘了，saveBook 不要再写第二遍
    const index = await saveBook(deps.dataDir, book, { filename: input.filename, buffer: input.buffer }, { sourceAlreadySaved: true })
    const assets = await saveAssets(deps.dataDir, bookId, imported.assets ?? [])
    insertRows(deps.db, book)
    deps.logger.info('导入完成', {
      bookId,
      format,
      chapters: book.chapters.length,
      chars: book.chapters.reduce((sum, chapter) => sum + chapter.charCount, 0),
      assets,
    })
    return { book: index, warnings: imported.warnings }
  } catch (error) {
    // 半成品不入库：目录也一起清掉，避免留下孤儿文件
    await removeBookDir(deps.dataDir, bookId).catch(() => undefined)
    throw error
  }
}

export function detectFormat(filename: string, buffer: Buffer): 'txt' | 'epub' {
  const ext = extname(filename).toLowerCase()
  if (ext === '.epub') return 'epub'
  if (ext === '.txt') return 'txt'
  // 扩展名不可信时看魔数：zip 头即 EPUB（M1 只支持这两种）
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) return 'epub'
  if (ext === '.mobi' || ext === '.azw3' || ext === '.pdf') {
    throw new AppError('E_PARSE_INPUT', `暂不支持 ${ext} 格式，请先转成 TXT 或 EPUB`)
  }
  return 'txt'
}

function buildIr(bookId: string, format: 'txt' | 'epub', imported: Awaited<ReturnType<typeof importTxt>>): BookIr {  return buildBookIr({
    id: bookId,
    title: imported.title,
    author: imported.author,
    lang: imported.lang,
    format,
    coverPath: null,
    importedAt: new Date().toISOString(),
    chapters: imported.chapters,
  })
}

/** 文件名去掉扩展名，用作 TXT 的默认书名 */
function stemOf(filename: string): string {
  const base = filename.replaceAll('\\', '/').split('/').pop() ?? filename
  return base.replace(/\.[^.]+$/, '') || '未命名'
}

/** 图片资源：只接受适配器给的 assets/<name>，别的一律不落盘（路径穿越防线） */
const ASSET_PATH = /^assets\/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/

async function saveAssets(dataDir: string, bookId: string, assets: readonly ImportedAsset[]): Promise<number> {
  let saved = 0
  for (const asset of assets) {
    if (!ASSET_PATH.test(asset.path)) continue
    const target = join(bookDir(dataDir, bookId), asset.path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, asset.bytes)
    saved += 1
  }
  return saved
}

function insertRows(db: SqliteDb, book: BookIr): void {
  const insertBook = db.prepare(
    `INSERT INTO books (id, title, author, lang, format, cover_path, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'imported', ?)`,
  )
  const insertChapter = db.prepare(
    `INSERT INTO chapters (id, book_id, idx, title, level, char_count, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
  )
  db.transaction(() => {
    insertBook.run(book.id, book.meta.title, book.meta.author, book.meta.lang, book.meta.format, book.meta.coverPath, book.meta.importedAt)
    for (const chapter of book.chapters) {
      insertChapter.run(chapter.id, book.id, chapter.idx, chapter.title, chapter.level, chapter.charCount)
    }
  })()
}

/** 用整章重写的方式更新 DB，保证 idx 与文件始终一致 */
export function replaceChapterRows(db: SqliteDb, bookId: string, chapters: readonly ChapterIr[]): void {
  const remove = db.prepare('DELETE FROM chapters WHERE book_id = ?')
  const insert = db.prepare(
    `INSERT INTO chapters (id, book_id, idx, title, level, char_count, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
  )
  db.transaction(() => {
    remove.run(bookId)
    for (const chapter of chapters) {
      insert.run(chapter.id, bookId, chapter.idx, chapter.title, chapter.level, chapter.charCount)
    }
  })()
}

export function touchBook(db: SqliteDb, bookId: string): void {
  db.prepare(`UPDATE books SET status = 'edited' WHERE id = ?`).run(bookId)
}
