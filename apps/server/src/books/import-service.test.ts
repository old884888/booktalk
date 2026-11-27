import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { SqliteDb } from '../db/client'
import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createLogger } from '../log/logger'
import { deleteBook, deleteChapter, mergeWithNext, renameChapterTitle } from './edit-service'
import type { ImportDeps } from './import-service'
import { importBook } from './import-service'
import { readChapterFile } from './storage'

const tempDirs: string[] = []

const BODY =
  '却说那日贾母正与众人说笑，忽见宝玉进来，便问今日读了什么书。宝玉答不上来，只低着头站着。' +
  '贾母见他脸色不好，便道：“罢了罢了，今日且歇着，明日再讲。”宝玉听了，方才慢慢退了出去。'

const SAMPLE_TXT = [
  '第一章 桃园结义',
  '',
  BODY,
  '',
  '第二章 怒鞭督邮',
  '',
  BODY,
  '',
  '第三章 议温明',
  '',
  BODY,
].join('\n')

async function setup(): Promise<{ deps: ImportDeps; raw: SqliteDb }> {
  const dataDir = await mkdtemp(join(tmpdir(), 'booktalk-import-'))
  tempDirs.push(dataDir)
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const logger = createLogger({ level: 'error', sink: () => undefined })
  return { deps: { dataDir, db: db.raw, logger }, raw: db.raw }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('导入 → 落地 → 编辑', () => {
  it('TXT 导入后文件、索引、DB 三处一致', async () => {
    const { deps, raw } = await setup()
    const { book } = await importBook(deps, { filename: '三国.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') })

    expect(book.meta.title).toBe('三国')
    expect(book.chapters).toHaveLength(3)

    const chapter = await readChapterFile(deps.dataDir, book.id, 0)
    expect(chapter.title).toBe('第一章 桃园结义')
    expect(chapter.blocks[0]?.text).toBe('第一章 桃园结义')
    expect(chapter.blocks.length).toBeGreaterThan(1)

    const rows = raw.prepare('SELECT COUNT(*) AS count FROM chapters WHERE book_id = ?').get(book.id) as { count: number }
    expect(rows.count).toBe(3)

    const sourceStat = await stat(join(deps.dataDir, 'books', book.id, 'source', '三国.txt'))
    expect(sourceStat.size).toBeGreaterThan(0)
  })

  it('改标题会同步正文首块，不会出现目录与正文两套标题', async () => {
    const { deps } = await setup()
    const { book } = await importBook(deps, { filename: 'a.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') })

    await renameChapterTitle(deps, book.id, 0, '第一章 三兄弟')
    const chapter = await readChapterFile(deps.dataDir, book.id, 0)
    expect(chapter.title).toBe('第一章 三兄弟')
    expect(chapter.blocks[0]?.text).toBe('第一章 三兄弟')
  })

  it('删章节后重排 idx 与 DB 行', async () => {
    const { deps, raw } = await setup()
    const { book } = await importBook(deps, { filename: 'b.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') })

    const after = await deleteChapter(deps, book.id, 0)
    expect(after.chapters).toHaveLength(2)
    expect(after.chapters[0]?.idx).toBe(0)
    expect(after.chapters[0]?.title).toBe('第二章 怒鞭督邮')

    const rows = raw.prepare('SELECT idx, title FROM chapters WHERE book_id = ? ORDER BY idx').all(book.id) as Array<{
      idx: number
      title: string
    }>
    expect(rows.map((row) => row.idx)).toEqual([0, 1])
    expect(rows[0]?.title).toBe('第二章 怒鞭督邮')
  })

  it('合并下一章后正文拼在一起，章节数减一', async () => {
    const { deps } = await setup()
    const { book } = await importBook(deps, { filename: 'c.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') })
    const before = await readChapterFile(deps.dataDir, book.id, 0)

    const after = await mergeWithNext(deps, book.id, 0)
    expect(after.chapters).toHaveLength(2)

    const merged = await readChapterFile(deps.dataDir, book.id, 0)
    expect(merged.blocks.length).toBeGreaterThan(before.blocks.length)
    expect(merged.title).toBe('第一章 桃园结义')
  })

  it('不能删到一章都不剩', async () => {
    const { deps } = await setup()
    const { book } = await importBook(deps, { filename: 'd.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') })
    await deleteChapter(deps, book.id, 2)
    await deleteChapter(deps, book.id, 1)
    await expect(deleteChapter(deps, book.id, 0)).rejects.toMatchObject({ code: 'E_PARSE_INPUT' })
  })

  it('删书会清掉目录与 DB 行', async () => {
    const { deps, raw } = await setup()
    const { book } = await importBook(deps, { filename: 'e.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') })
    await deleteBook(deps, book.id)

    const rows = raw.prepare('SELECT COUNT(*) AS count FROM books').get() as { count: number }
    expect(rows.count).toBe(0)
    await expect(stat(join(deps.dataDir, 'books', book.id))).rejects.toThrow()
  })

  it('连着导入两本书，章节 id 不会撞主键', async () => {
    const { deps } = await setup()
    const first = await importBook(deps, { filename: 'one.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') })
    const second = await importBook(deps, { filename: 'two.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') })

    expect(first.book.id).not.toBe(second.book.id)
    const firstIds = new Set(first.book.chapters.map((chapter) => chapter.id))
    expect(second.book.chapters.every((chapter) => !firstIds.has(chapter.id))).toBe(true)
  })

  it('解析失败时不留半成品目录', async () => {
    const { deps, raw } = await setup()
    await expect(importBook(deps, { filename: 'bad.epub', buffer: Buffer.from('not a zip') })).rejects.toMatchObject({
      code: 'E_PARSE_EPUB',
    })
    const rows = raw.prepare('SELECT COUNT(*) AS count FROM books').get() as { count: number }
    expect(rows.count).toBe(0)
  })
})
