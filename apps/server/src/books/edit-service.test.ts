import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { buildBookIr } from '@booktalk/core'
import { afterEach, describe, expect, it } from 'vitest'

import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createLogger } from '../log/logger'
import { chapterFingerprint, isRewriteCurrent, rewriteTargets } from './chapter-source'
import { deleteChapter, renameChapterTitle, splitChapter } from './edit-service'
import { bookDir } from './paths'
import type { RewriteVersion } from './rewrite-storage'
import { readRewrite, saveRewrite } from './rewrite-storage'
import { readChapterFile, readIndex, saveBook } from './storage'

const BOOK_ID = '11111111-1111-4111-8111-111111111111'
const tempDirs: string[] = []

async function setup(): Promise<{ dataDir: string; db: ReturnType<typeof openDb>; logger: ReturnType<typeof createLogger> }> {
  const dataDir = await mkdtemp(join(tmpdir(), 'booktalk-edit-'))
  tempDirs.push(dataDir)
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const logger = createLogger({ level: 'error', sink: () => undefined })
  const book = buildBookIr({
    id: BOOK_ID,
    title: '样书',
    author: '',
    lang: 'zh-CN',
    format: 'txt',
    coverPath: null,
    importedAt: '2026-01-01T00:00:00.000Z',
    chapters: [
      { title: '第一章', level: 2, body: '第一章正文甲。\n\n第一章正文乙。', startLine: 1 },
      { title: '第二章', level: 2, body: '第二章正文甲。\n\n第二章正文乙。', startLine: 10 },
    ],
  })
  await saveBook(dataDir, book, { filename: 'a.txt', buffer: Buffer.from('x') })
  db.raw
    .prepare(
      `INSERT INTO books (id, title, author, lang, format, cover_path, status, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, 'imported', ?)`,
    )
    .run(BOOK_ID, book.meta.title, book.meta.author, book.meta.lang, book.meta.format, book.meta.importedAt)
  return { dataDir, db, logger }
}

async function saveResult(dataDir: string, idx: number, bookId: string = BOOK_ID): Promise<void> {
  const chapter = await readChapterFile(dataDir, bookId, idx)
  const version: RewriteVersion = {
    bookId,
    chapterIdx: idx,
    styleId: 'storyteller',
    mode: 'L2',
    status: 'ok',
    issues: [],
    ratio: 1,
    inputChars: 1,
    outputChars: 1,
    blocks: rewriteTargets(chapter).map((target) => ({ id: target.id, original: target.text, rewritten: `【改】${target.text}` })),
    sourceHash: chapterFingerprint(chapter),
    meta: {
      providerId: 'p',
      providerName: 'p',
      model: 'm',
      usage: { input: 0, output: 0 },
      cost: null,
      ms: 0,
      attempts: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    raw: null,
  }
  await saveRewrite(dataDir, version)
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('章节拆分', () => {
  const SPLIT_ID = '22222222-2222-4222-8222-222222222222'

  /** 一章里混着「第一章 被并进来的」这种行：导入时没切干净的典型样子 */
  async function setupSplittable(): Promise<{ dataDir: string; db: ReturnType<typeof openDb>; logger: ReturnType<typeof createLogger> }> {
    const dataDir = await mkdtemp(join(tmpdir(), 'booktalk-split-'))
    tempDirs.push(dataDir)
    const db = openDb(':memory:')
    migrate(db.raw, resolveMigrationsDir())
    const logger = createLogger({ level: 'error', sink: () => undefined })
    const book = buildBookIr({
      id: SPLIT_ID,
      title: '大杂烩',
      author: '',
      lang: 'zh-CN',
      format: 'txt',
      coverPath: null,
      importedAt: '2026-01-01T00:00:00.000Z',
      chapters: [
        { title: '写在前面', level: 2, body: '第一段。\n\n第一章 被并进来的\n\n第二段。\n\n第三段。', startLine: 1 },
        { title: '尾巴', level: 2, body: '尾巴正文。', startLine: 20 },
      ],
    })
    await saveBook(dataDir, book, { filename: 'b.txt', buffer: Buffer.from('x') })
    db.raw
      .prepare(
        `INSERT INTO books (id, title, author, lang, format, cover_path, status, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 'imported', ?)`,
      )
      .run(SPLIT_ID, book.meta.title, book.meta.author, book.meta.lang, book.meta.format, book.meta.importedAt)
    return { dataDir, db, logger }
  }

  it('切在被并进来的章标题上：标题变成新章名，后面的章整体顺延', async () => {
    const h = await setupSplittable()
    const before = await readChapterFile(h.dataDir, SPLIT_ID, 0)
    const at = before.blocks.findIndex((block) => block.text.includes('第一章 被并进来的'))
    expect(at).toBeGreaterThan(0)

    const index = await splitChapter({ dataDir: h.dataDir, db: h.db.raw, logger: h.logger }, SPLIT_ID, 0, at)

    expect(index.chapters).toHaveLength(3)
    expect(index.chapters.map((chapter) => chapter.title)).toEqual(['写在前面', '第一章 被并进来的', '尾巴'])
    // 序号连续、id 唯一：后面的章要整体让位
    expect(index.chapters.map((chapter) => chapter.idx)).toEqual([0, 1, 2])
    expect(new Set(index.chapters.map((chapter) => chapter.id)).size).toBe(3)

    const tail = await readChapterFile(h.dataDir, SPLIT_ID, 1)
    expect(tail.blocks.some((block) => block.text.includes('第一章 被并进来的'))).toBe(false)
    expect(tail.blocks[0]?.text).toBe('第二段。')
    expect(tail.blocks.every((block) => block.kind !== 'heading' || !block.text.includes('被并进来'))).toBe(true)

    // 块 id 要按新章节重排，不能两章撞 id
    const head = await readChapterFile(h.dataDir, SPLIT_ID, 0)
    const ids = [...head.blocks, ...tail.blocks].map((block) => block.id)
    expect(new Set(ids).size).toBe(ids.length)

    expect(index.chapters[2]?.title).toBe('尾巴')
    h.db.raw.close()
  })

  it('切在普通段落上：新章标题兜底成「（续）」', async () => {
    const h = await setupSplittable()
    const before = await readChapterFile(h.dataDir, SPLIT_ID, 0)
    const at = before.blocks.findIndex((block) => block.text === '第二段。')
    expect(at).toBeGreaterThan(1)

    const index = await splitChapter({ dataDir: h.dataDir, db: h.db.raw, logger: h.logger }, SPLIT_ID, 0, at)

    expect(index.chapters.map((chapter) => chapter.title)).toEqual(['写在前面', '写在前面（续）', '尾巴'])
    h.db.raw.close()
  })

  it('位置不合法直接报错，书的结构不动', async () => {
    const h = await setupSplittable()
    const before = await readIndex(h.dataDir, SPLIT_ID)

    await expect(
      splitChapter({ dataDir: h.dataDir, db: h.db.raw, logger: h.logger }, SPLIT_ID, 0, 0),
    ).rejects.toMatchObject({ code: 'E_PARSE_INPUT' })

    const after = await readIndex(h.dataDir, SPLIT_ID)
    expect(after.chapters.map((chapter) => chapter.title)).toEqual(before.chapters.map((chapter) => chapter.title))
    h.db.raw.close()
  })

  it('拆分会让旧改写结果隔离到 out.stale-*', async () => {
    const h = await setupSplittable()
    await saveResult(h.dataDir, 0, SPLIT_ID)

    await splitChapter({ dataDir: h.dataDir, db: h.db.raw, logger: h.logger }, SPLIT_ID, 0, 2)

    const names = await readdir(bookDir(h.dataDir, SPLIT_ID))
    expect(names.some((name) => name.startsWith('out.stale-'))).toBe(true)
    await expect(stat(join(bookDir(h.dataDir, SPLIT_ID), 'out'))).rejects.toThrow()
    h.db.raw.close()
  })
})

describe('章节结构变更', () => {
  it('删章会把旧的 out/ 整体隔离，不会留在原位冒充结果', async () => {
    const h = await setup()
    await saveResult(h.dataDir, 0)
    await saveResult(h.dataDir, 1)

    await deleteChapter({ dataDir: h.dataDir, db: h.db.raw, logger: h.logger }, BOOK_ID, 0)

    const index = await readIndex(h.dataDir, BOOK_ID)
    expect(index.chapters.map((chapter) => chapter.title)).toEqual(['第二章'])
    expect(await readRewrite(h.dataDir, BOOK_ID, 0, 'storyteller', 'L2')).toBeNull()

    const names = await readdir(bookDir(h.dataDir, BOOK_ID))
    expect(names.some((name) => name.startsWith('out.stale-'))).toBe(true)
    await expect(stat(join(bookDir(h.dataDir, BOOK_ID), 'out'))).rejects.toThrow()
    h.db.raw.close()
  })

  it('改名不隔离结果，指纹仍然对得上', async () => {
    const h = await setup()
    await saveResult(h.dataDir, 0)

    await renameChapterTitle({ dataDir: h.dataDir, db: h.db.raw, logger: h.logger }, BOOK_ID, 0, '第一章 新名')

    const chapter = await readChapterFile(h.dataDir, BOOK_ID, 0)
    const version = await readRewrite(h.dataDir, BOOK_ID, 0, 'storyteller', 'L2')
    expect(chapter.title).toBe('第一章 新名')
    expect(version).not.toBeNull()
    expect(isRewriteCurrent(version!, chapter)).toBe(true)
    const names = await readdir(bookDir(h.dataDir, BOOK_ID))
    expect(names).toContain('out')
    h.db.raw.close()
  })
})
