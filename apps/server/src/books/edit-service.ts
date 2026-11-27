import { readdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError, asBlockId, asChapterId, chapterIdFor, countChars, makeBlockId, renameChapter, splitChapterBlocks } from '@booktalk/core'
import type { ChapterIr } from '@booktalk/core'

import type { SqliteDb } from '../db/client'
import type { Logger } from '../log/logger'
import { replaceChapterRows, touchBook } from './import-service'
import { bookDir, chapterFile } from './paths'
import type { BookIndex, ChapterFile, ChapterSummary } from './storage'
import { readChapterFile, readIndex, removeBookDir, writeChapterFile, writeIndex } from './storage'

export interface EditDeps {
  dataDir: string
  db: SqliteDb
  logger: Logger
}

async function loadAll(deps: EditDeps, bookId: string): Promise<{ index: BookIndex; chapters: ChapterFile[] }> {
  const index = await readIndex(deps.dataDir, bookId)
  const chapters: ChapterFile[] = []
  for (const summary of index.chapters) {
    chapters.push(await readChapterFile(deps.dataDir, bookId, summary.idx))
  }
  return { index, chapters }
}

function toChapterIr(file: ChapterFile): ChapterIr {
  return {
    id: asChapterId(file.id),
    idx: file.idx,
    title: file.title,
    level: file.level,
    charCount: file.charCount,
    blocks: file.blocks.map((block) => ({ ...block, id: asBlockId(block.id) })),
  }
}

function toSummary(file: ChapterFile): ChapterSummary {
  return { id: file.id, idx: file.idx, title: file.title, level: file.level, charCount: file.charCount }
}

/**
 * 删除或合并后必须整体重排：idx、章节 id、块 id 三者要一起变，
 * 否则磁盘文件、DB 行、后续改写引用的就是三套编号。
 */
function normalize(bookId: string, chapters: readonly ChapterFile[]): ChapterFile[] {
  return chapters.map((chapter, idx) => ({
    ...chapter,
    id: chapterIdFor(bookId, idx),
    idx,
    charCount: chapter.blocks.reduce((sum, block) => sum + countChars(block.text), 0),
    blocks: chapter.blocks.map((block, blockIdx) => ({ ...block, id: makeBlockId(idx, blockIdx) })),
  }))
}

interface PersistOptions {
  /** 删章/合并会重排 idx 与块 id，旧改写结果必须整体失效 */
  structureChanged?: boolean
}

const OUT_DIR = 'out'
const STALE_PREFIX = 'out.stale-'

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/**
 * 结构变更时把旧结果整体挪走，而不是留在原位冒充“这一章已改写”。
 * 保留目录（不删）是给用户留后路：真要找回，手动改名即可。
 */
async function invalidateRewrites(dataDir: string, bookId: string): Promise<string | null> {
  const root = bookDir(dataDir, bookId)
  const names = await readdir(root).catch(() => [] as string[])
  if (!names.includes(OUT_DIR)) return null

  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  for (let attempt = 1; attempt <= 50; attempt += 1) {
    const name = attempt === 1 ? `${STALE_PREFIX}${stamp}` : `${STALE_PREFIX}${stamp}-${attempt}`
    const target = join(root, name)
    if (await exists(target)) continue
    await rename(join(root, OUT_DIR), target)
    return name
  }
  throw new AppError('E_PARSE_INPUT', '旧改写结果太多，暂时无法隔离；先清理 out.stale-* 目录')
}

async function persist(
  deps: EditDeps,
  index: BookIndex,
  chapters: readonly ChapterFile[],
  options: PersistOptions = {},
): Promise<BookIndex> {
  const normalized = normalize(index.id, chapters)
  if (normalized.length === 0) throw new AppError('E_PARSE_INPUT', '至少要保留一章')

  if (options.structureChanged === true) {
    const staleDir = await invalidateRewrites(deps.dataDir, index.id)
    if (staleDir !== null) {
      deps.logger.warn('章节结构变化，旧改写结果已隔离', { bookId: index.id, staleDir })
    }
  }

  for (const chapter of normalized) {
    await writeChapterFile(deps.dataDir, index.id, chapter)
  }
  for (let idx = normalized.length; idx < index.chapters.length; idx += 1) {
    await rm(chapterFile(deps.dataDir, index.id, idx), { force: true })
  }

  const nextIndex: BookIndex = { id: index.id, meta: index.meta, chapters: normalized.map(toSummary) }
  await writeIndex(deps.dataDir, nextIndex)
  replaceChapterRows(deps.db, index.id, normalized.map(toChapterIr))
  touchBook(deps.db, index.id)
  deps.logger.info('章节已更新', { bookId: index.id, chapters: normalized.length })
  return nextIndex
}

export async function renameChapterTitle(deps: EditDeps, bookId: string, idx: number, title: string): Promise<BookIndex> {
  const trimmed = title.trim()
  if (trimmed === '') throw new AppError('E_PARSE_INPUT', '章节标题不能为空')
  const { index, chapters } = await loadAll(deps, bookId)
  const position = chapters.findIndex((chapter) => chapter.idx === idx)
  if (position === -1) throw new AppError('E_NOT_FOUND', '章节不存在', { context: { idx } })

  const current = chapters[position]
  if (!current) throw new AppError('E_NOT_FOUND', '章节不存在', { context: { idx } })
  const renamed = renameChapter(toChapterIr(current), trimmed)
  chapters[position] = { ...current, title: renamed.title, blocks: renamed.blocks }
  return persist(deps, index, chapters)
}

export async function setChapterLevel(
  deps: EditDeps,
  bookId: string,
  idx: number,
  level: 1 | 2 | 3,
): Promise<BookIndex> {
  const { index, chapters } = await loadAll(deps, bookId)
  const position = chapters.findIndex((chapter) => chapter.idx === idx)
  const current = chapters[position]
  if (!current) throw new AppError('E_NOT_FOUND', '章节不存在', { context: { idx } })
  chapters[position] = { ...current, level }
  return persist(deps, index, chapters)
}

export async function deleteChapter(deps: EditDeps, bookId: string, idx: number): Promise<BookIndex> {
  const { index, chapters } = await loadAll(deps, bookId)
  const remaining = chapters.filter((chapter) => chapter.idx !== idx)
  if (remaining.length === chapters.length) throw new AppError('E_NOT_FOUND', '章节不存在', { context: { idx } })
  return persist(deps, index, remaining, { structureChanged: true })
}

/** 合并会把两章的块拼在一起，子标题保留为普通标题块 */
export async function mergeWithNext(deps: EditDeps, bookId: string, idx: number): Promise<BookIndex> {  const { index, chapters } = await loadAll(deps, bookId)
  const position = chapters.findIndex((chapter) => chapter.idx === idx)
  const current = chapters[position]
  const next = chapters[position + 1]
  if (!current) throw new AppError('E_NOT_FOUND', '章节不存在', { context: { idx } })
  if (!next) throw new AppError('E_PARSE_INPUT', '已经是最后一章，没有可合并的下一章')

  const merged: ChapterFile = { ...current, blocks: [...current.blocks, ...next.blocks] }
  const remaining = [...chapters.slice(0, position), merged, ...chapters.slice(position + 2)]
  return persist(deps, index, remaining, { structureChanged: true })
}

/**
 * 拆分：把这一章切成「本章 + 新的一章」，后面的章节整体顺延。
 * 切点上如果是标题行，会把它摘出来当新章的标题（导入时被并进来的章名就是这种）。
 *
 * 结构变了（idx 与块 id 全变），按既有策略把旧改写结果整体隔离到 out.stale-*：
 * 宁可让用户重跑，也不能把上一章的文字装进这一章。
 */
export async function splitChapter(
  deps: EditDeps,
  bookId: string,
  idx: number,
  atBlockIndex: number,
  tailTitle?: string,
): Promise<BookIndex> {
  const { index, chapters } = await loadAll(deps, bookId)
  const position = chapters.findIndex((chapter) => chapter.idx === idx)
  const current = chapters[position]
  if (!current) throw new AppError('E_NOT_FOUND', '章节不存在', { context: { idx } })

  const split = splitChapterBlocks(current.blocks, atBlockIndex, `${current.title}（续）`, tailTitle)
  const head: ChapterFile = { ...current, blocks: split.head }
  const tail: ChapterFile = { ...current, title: split.tailTitle, blocks: split.tail }
  const next = [...chapters.slice(0, position), head, tail, ...chapters.slice(position + 1)]

  const saved = await persist(deps, index, next, { structureChanged: true })
  deps.logger.info('章节已拆分', {
    bookId,
    from: idx,
    atBlockIndex,
    headingTaken: split.headingTaken,
    headBlocks: split.head.length,
    tailBlocks: split.tail.length,
  })
  return saved
}

export async function deleteBook(deps: EditDeps, bookId: string): Promise<void> {
  await readIndex(deps.dataDir, bookId)
  deps.db.prepare('DELETE FROM books WHERE id = ?').run(bookId)
  await removeBookDir(deps.dataDir, bookId)
  deps.logger.info('书已删除', { bookId })
}
