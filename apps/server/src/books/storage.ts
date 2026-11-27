import { mkdir, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { AppError } from '@booktalk/core'
import type { BlockIr, BookIr, BookMeta, ChapterIr } from '@booktalk/core'

import { writeFileAtomic } from './atomic-write'
import { bookDir, chapterFile, indexFile, sourceDir } from './paths'

export interface ChapterSummary {
  id: string
  idx: number
  title: string
  level: 1 | 2 | 3
  charCount: number
}

export interface BookIndex {
  id: string
  meta: BookMeta
  chapters: ChapterSummary[]
}

export interface ChapterFile extends ChapterSummary {
  blocks: BlockIr[]
}

export interface SaveBookOptions {
  /** 调用方已经把原文件落盘（导入流程），不要再写第二遍 */
  sourceAlreadySaved?: boolean
}

export async function saveBook(
  dataDir: string,
  book: BookIr,
  source: { filename: string; buffer: Buffer },
  options: SaveBookOptions = {},
): Promise<BookIndex> {
  await mkdir(sourceDir(dataDir, book.id), { recursive: true })
  await mkdir(dirname(chapterFile(dataDir, book.id, 0)), { recursive: true })

  if (options.sourceAlreadySaved !== true) {
    await writeFileAtomic(join(sourceDir(dataDir, book.id), safeFileName(source.filename)), source.buffer)
  }

  // 先写章节、最后写索引：崩在中间只会留下没索引的目录，不会得到“索引里有、文件没有”的书
  for (const chapter of book.chapters) {
    await writeChapterFile(dataDir, book.id, toChapterFile(chapter))
  }
  const index = toIndex(book)
  await writeFileAtomic(indexFile(dataDir, book.id), JSON.stringify(index, null, 2))
  return index
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

export async function readIndex(dataDir: string, bookId: string): Promise<BookIndex> {
  let raw: string
  try {
    raw = await readFile(indexFile(dataDir, bookId), 'utf8')
  } catch (error) {
    if (isMissing(error)) throw new AppError('E_NOT_FOUND', '这本书不在磁盘上', { context: { bookId } })
    throw new AppError('E_PARSE_INPUT', '书的索引文件读不了，可能磁盘出问题了', { cause: error, context: { bookId } })
  }
  try {
    return JSON.parse(raw) as BookIndex
  } catch (error) {
    throw new AppError('E_PARSE_INPUT', '书的索引文件损坏（可能是上次写入中断），原稿还在 source/ 下', {
      cause: error,
      context: { bookId },
    })
  }
}

export async function writeIndex(dataDir: string, index: BookIndex): Promise<void> {
  await mkdir(bookDir(dataDir, index.id), { recursive: true })
  await writeFileAtomic(indexFile(dataDir, index.id), JSON.stringify(index, null, 2))
}

export async function readChapterFile(dataDir: string, bookId: string, idx: number): Promise<ChapterFile> {
  let raw: string
  try {
    raw = await readFile(chapterFile(dataDir, bookId, idx), 'utf8')
  } catch (error) {
    if (isMissing(error)) throw new AppError('E_NOT_FOUND', '章节不存在', { context: { bookId, idx } })
    throw new AppError('E_PARSE_INPUT', '章节文件读不了，可能磁盘出问题了', { cause: error, context: { bookId, idx } })
  }
  try {
    return JSON.parse(raw) as ChapterFile
  } catch (error) {
    throw new AppError('E_PARSE_INPUT', '章节文件损坏（可能是上次写入中断），建议重新导入这本书', {
      cause: error,
      context: { bookId, idx },
    })
  }
}

export async function writeChapterFile(dataDir: string, bookId: string, chapter: ChapterFile): Promise<void> {
  await mkdir(dirname(chapterFile(dataDir, bookId, chapter.idx)), { recursive: true })
  await writeFileAtomic(chapterFile(dataDir, bookId, chapter.idx), JSON.stringify(chapter, null, 2))
}

export async function removeBookDir(dataDir: string, bookId: string): Promise<void> {
  await rm(bookDir(dataDir, bookId), { recursive: true, force: true })
}

export function toIndex(book: BookIr): BookIndex {
  return {
    id: book.id,
    meta: book.meta,
    chapters: book.chapters.map((chapter) => ({
      id: chapter.id,
      idx: chapter.idx,
      title: chapter.title,
      level: chapter.level,
      charCount: chapter.charCount,
    })),
  }
}

export function toChapterFile(chapter: ChapterIr): ChapterFile {
  return {
    id: chapter.id,
    idx: chapter.idx,
    title: chapter.title,
    level: chapter.level,
    charCount: chapter.charCount,
    blocks: chapter.blocks,
  }
}

/** 只留文件名，去掉目录与可疑字符——文件名来自用户上传 */
export function safeFileName(name: string): string {
  const base = name.replaceAll('\\', '/').split('/').pop() ?? 'source'
  return base.replace(/[<>:"|?*\p{Cc}]/gu, '_').slice(0, 120) || 'source'
}
