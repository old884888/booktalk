import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { LlmClient } from '@booktalk/providers'
import { unzipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'

import { importBook } from '../books/import-service'
import { bookDir } from '../books/paths'
import { readRewrite, saveRewrite } from '../books/rewrite-storage'
import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createLogger } from '../log/logger'
import { rewriteWholeBook } from '../services/book-rewrite'
import { createKeyCipher } from '../settings/crypto'
import { ProviderStore } from '../settings/provider-store'
import type { ExportDeps } from './export-service'
import { exportBook, listExports } from './export-service'

const tempDirs: string[] = []
const PARA = '却说那日天色将晚，风里带着雪，他一个人立在渡口等了半个时辰，船始终没有来。'
const BODY = [PARA, '', PARA.replace('渡口', '河边'), '', PARA.replace('半个', '一个')].join('\n')
const SAMPLE_TXT = ['第一章 甲', '', BODY, '', '第二章 乙', '', BODY, '', '第三章 丙', '', BODY].join('\n')
const FIXED = new Date('2026-11-24T09:30:00.000Z')

function markersFrom(user: string): Array<{ id: string; text: string }> {
  const blocks: Array<{ id: string; text: string }> = []
  let current: { id: string; text: string } | null = null
  for (const line of user.split('\n')) {
    const matched = /^@@p([A-Za-z0-9_-]+)@@[ \t]?(.*)$/.exec(line)
    if (matched) {
      if (current) blocks.push(current)
      current = { id: matched[1] ?? '', text: matched[2] ?? '' }
      continue
    }
    if (current) current.text += `\n${line}`
  }
  if (current) blocks.push(current)
  return blocks
}

/** 给每段加一个前缀，方便断言"成书里用的是改写版" */
const client: LlmClient = {
  chat: async (request) => {
    const blocks = markersFrom(request.messages[1]?.content ?? '')
    return {
      text: blocks.map((block) => `@@p${block.id}@@ 话说，${block.text}`).join('\n\n'),
      usage: { input: 100, output: 100 },
      finishReason: 'stop',
      latencyMs: 2,
    }
  },
  stream: async () => {
    throw new Error('不用流式')
  },
}

interface Harness {
  deps: ExportDeps
  bookId: string
  dataDir: string
  close: () => void
}

async function setup(): Promise<Harness> {
  const dataDir = await mkdtemp(join(tmpdir(), 'booktalk-export-'))
  tempDirs.push(dataDir)
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const logger = createLogger({ level: 'error', sink: () => undefined })
  const { book } = await importBook(
    { dataDir, db: db.raw, logger },
    { filename: '成书样书.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') },
  )
  const providers = new ProviderStore(db.raw, createKeyCipher(Buffer.alloc(32, 5)))
  providers.create({ name: '假端点', baseUrl: 'https://fake.local/v1', model: 'fake-model', apiKey: 'k', priceIn: 1, priceOut: 8 })
  await rewriteWholeBook(
    { dataDir, providers, logger, clientFactory: () => client },
    { bookId: book.id, styleId: 'storyteller', mode: 'L2' },
    { onProgress: () => undefined, signal: new AbortController().signal },
  )
  return { deps: { dataDir, logger, now: () => FIXED }, bookId: book.id, dataDir, close: () => db.raw.close() }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('exportBook', () => {
  it('导出成 EPUB：文件落盘、章节与改写内容都在', async () => {
    const h = await setup()
    const result = await exportBook(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })

    expect(result.chapters).toBe(3)
    expect(result.fallbackChapters).toBe(0)
    expect(result.sizeBytes).toBeGreaterThan(500)
    expect(result.title).toContain('说书人')
    expect(result.fileName).toContain('说书人')
    expect(result.fileName?.endsWith('.epub')).toBe(true)
    // 批次 id 用 UTC：2026-11-24T09:30:00Z → 20261124-093000（界面上显示的时间另算）
    expect(result.id).toBe('storyteller-L2-20261124-093000')

    const bytes = await readFile(join(bookDir(h.dataDir, h.bookId), 'exports', result.id, 'book.epub'))
    const files = unzipSync(new Uint8Array(bytes)) as Record<string, Uint8Array>
    const decoder = new TextDecoder()

    expect(decoder.decode(files['mimetype'])).toBe('application/epub+zip')
    const page = decoder.decode(files['OEBPS/text/ch-0001.xhtml'])
    expect(page).toContain('话说，')
    expect(page).toContain('第一章 甲')
    expect(Object.keys(files)).toContain('OEBPS/notice.xhtml')
    h.close()
  })

  it('没改过的风格照样能导：标题用原文兜底并如实报告章数', async () => {
    const h = await setup()
    const result = await exportBook(h.deps, { bookId: h.bookId, styleId: 'academic', mode: 'L3' })
    expect(result.fallbackChapters).toBe(3)

    const bytes = await readFile(join(bookDir(h.dataDir, h.bookId), 'exports', result.id, 'book.epub'))
    const files = unzipSync(new Uint8Array(bytes)) as Record<string, Uint8Array>
    const page = new TextDecoder().decode(files['OEBPS/text/ch-0001.xhtml'])
    expect(page).toContain('却说那日天色将晚')
    expect(page).not.toContain('话说，')
    h.close()
  })

  it('只导选中的几章：一本大书可以拆成好几册', async () => {
    const h = await setup()
    const result = await exportBook(h.deps, {
      bookId: h.bookId,
      styleId: 'storyteller',
      mode: 'L2',
      chapterIdxs: [0, 1],
      title: '卷一 渡口',
    })

    expect(result.chapters).toBe(2)
    expect(result.title).toBe('卷一 渡口')
    expect(result.range).toEqual({ from: 1, to: 2 })

    const bytes = await readFile(join(bookDir(h.dataDir, h.bookId), 'exports', result.id, 'book.epub'))
    const files = unzipSync(new Uint8Array(bytes)) as Record<string, Uint8Array>
    const chapters = Object.keys(files).filter((name) => /^OEBPS\/text\/ch-\d+\.xhtml$/.test(name))
    expect(chapters).toHaveLength(2)
    h.close()
  })

  it('取消勾选"用原文补"时，没改过的章节直接不进成书', async () => {
    const h = await setup()
    // academic/L3 一章都没改过
    await expect(
      exportBook(h.deps, { bookId: h.bookId, styleId: 'academic', mode: 'L3', includeUnrewritten: false }),
    ).rejects.toMatchObject({ code: 'E_PARSE_INPUT' })
    h.close()
  })

  it('结果指纹对不上时不冒充已改写，按原文补并记下来', async () => {
    const h = await setup()
    const saved = await readRewrite(h.dataDir, h.bookId, 0, 'storyteller', 'L2')
    expect(saved).not.toBeNull()
    await saveRewrite(h.dataDir, { ...saved!, sourceHash: 'deadbeefdeadbeef' })

    const result = await exportBook(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })
    expect(result.staleChapters).toBe(1)
    expect(result.fallbackChapters).toBe(1)

    const bytes = await readFile(join(bookDir(h.dataDir, h.bookId), 'exports', result.id, 'book.epub'))
    const files = unzipSync(new Uint8Array(bytes)) as Record<string, Uint8Array>
    const page = new TextDecoder().decode(files['OEBPS/text/ch-0001.xhtml'])
    expect(page).toContain('却说那日天色将晚')
    expect(page).not.toContain('话说，')
    h.close()
  })

  it('导出记录能列出来，新的在前', async () => {
    const h = await setup()
    await exportBook(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2', title: '第一册' })
    const later = { dataDir: h.dataDir, logger: h.deps.logger, now: () => new Date('2026-11-24T10:00:00.000Z') }
    await exportBook(later, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2', title: '第二册' })

    const list = await listExports({ dataDir: h.dataDir }, h.bookId)
    expect(list.map((item) => item.title)).toEqual(['第二册', '第一册'])
    h.close()
  })

  it('同一套配置导两次会生成两个目录，不覆盖', async () => {
    const h = await setup()
    const first = await exportBook(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })
    const later = { dataDir: h.dataDir, logger: h.deps.logger, now: () => new Date('2026-11-24T09:31:05.000Z') }
    const second = await exportBook(later, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })

    expect(second.id).not.toBe(first.id)
    for (const id of [first.id, second.id]) {
      const bytes = await readFile(join(bookDir(h.dataDir, h.bookId), 'exports', id, 'book.epub'))
      expect(bytes.byteLength).toBeGreaterThan(500)
    }
    h.close()
  })
})
