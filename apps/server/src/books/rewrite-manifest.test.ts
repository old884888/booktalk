import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { buildManifest, manifestFile, readManifest, upsertEntry } from './rewrite-manifest'
import { rewriteDir, rewritePath, saveRewrite } from './rewrite-storage'
import type { RewriteVersion } from './rewrite-storage'

const tempDirs: string[] = []
const BOOK_ID = '22222222-2222-4222-8222-222222222222'

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'booktalk-manifest-'))
  tempDirs.push(dir)
  return dir
}

function versionOf(overrides: Partial<RewriteVersion> = {}): RewriteVersion {
  return {
    bookId: BOOK_ID,
    chapterIdx: 0,
    styleId: 'storyteller',
    mode: 'L2',
    status: 'ok',
    issues: [],
    ratio: 1,
    inputChars: 10,
    outputChars: 10,
    blocks: [{ id: '0-1', original: '原文', rewritten: '改写' }],
    meta: {
      providerId: 'p',
      providerName: 'p',
      model: 'm',
      usage: { input: 7, output: 3 },
      cost: { amount: 0.5, currency: 'CNY' },
      ms: 1,
      attempts: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    raw: null,
    ...overrides,
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('rewrite-manifest', () => {
  it('一章都没改时给空清单，不会顺手建目录', async () => {
    const dataDir = await tempDir()
    const modeDir = rewriteDir(dataDir, BOOK_ID, 'storyteller', 'L2')

    await expect(readManifest(modeDir)).resolves.toBeNull()
    await expect(buildManifest(modeDir)).resolves.toEqual({ entries: {}, skipped: 0 })
    expect(existsSync(modeDir)).toBe(false)
  })

  it('写完一章，清单里立刻能查到，不用再扫文件', async () => {
    const dataDir = await tempDir()
    await saveRewrite(dataDir, versionOf())

    const modeDir = rewriteDir(dataDir, BOOK_ID, 'storyteller', 'L2')
    const entries = await readManifest(modeDir)
    expect(entries?.['0']).toEqual({
      status: 'ok',
      reviewed: false,
      outputChars: 10,
      cost: 0.5,
      tokens: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
  })

  it('重写同一章只更新那一条，条目数不变', async () => {
    const dataDir = await tempDir()
    await saveRewrite(dataDir, versionOf())
    await saveRewrite(dataDir, versionOf({ chapterIdx: 1, outputChars: 99, status: 'needs_review' }))
    await saveRewrite(dataDir, versionOf({ chapterIdx: 1, outputChars: 120, status: 'needs_review' }))

    const modeDir = rewriteDir(dataDir, BOOK_ID, 'storyteller', 'L2')
    const entries = await readManifest(modeDir)
    expect(Object.keys(entries ?? {})).toHaveLength(2)
    expect(entries?.['1']?.outputChars).toBe(120)
    expect(entries?.['1']?.status).toBe('needs_review')
  })

  it('结果文件被外部删掉后，清单对不上就作废，重建里也没有它', async () => {
    const dataDir = await tempDir()
    await saveRewrite(dataDir, versionOf())
    await saveRewrite(dataDir, versionOf({ chapterIdx: 1 }))

    const modeDir = rewriteDir(dataDir, BOOK_ID, 'storyteller', 'L2')
    await unlink(rewritePath(dataDir, BOOK_ID, 'storyteller', 'L2', 0))

    await expect(readManifest(modeDir)).resolves.toBeNull()
    const scan = await buildManifest(modeDir)
    expect(Object.keys(scan.entries)).toEqual(['1'])
  })

  it('坏掉的结果文件跳过，不连累其它章', async () => {
    const dataDir = await tempDir()
    await saveRewrite(dataDir, versionOf())
    await saveRewrite(dataDir, versionOf({ chapterIdx: 1 }))
    await writeFile(rewritePath(dataDir, BOOK_ID, 'storyteller', 'L2', 2), '{坏掉的 json', 'utf8')

    const scan = await buildManifest(rewriteDir(dataDir, BOOK_ID, 'storyteller', 'L2'))
    expect(scan.skipped).toBe(1)
    expect(Object.keys(scan.entries).sort()).toEqual(['0', '1'])
  })

  it('清单本身坏了按没有清单处理', async () => {
    const dataDir = await tempDir()
    await saveRewrite(dataDir, versionOf())
    const modeDir = rewriteDir(dataDir, BOOK_ID, 'storyteller', 'L2')
    await writeFile(manifestFile(modeDir), '不是 json', 'utf8')

    await expect(readManifest(modeDir)).resolves.toBeNull()
  })

  it('清单缺失时补一条，会把已有的结果一起扫进来，不会只剩新写的这一章', async () => {
    const dataDir = await tempDir()
    await saveRewrite(dataDir, versionOf())
    await saveRewrite(dataDir, versionOf({ chapterIdx: 1 }))
    const modeDir = rewriteDir(dataDir, BOOK_ID, 'storyteller', 'L2')
    await unlink(manifestFile(modeDir))

    await upsertEntry(modeDir, 2, {
      status: 'failed',
      reviewed: false,
      outputChars: 0,
      cost: 0,
      tokens: 0,
      createdAt: '2026-01-02T00:00:00.000Z',
    })

    const entries = await readManifest(modeDir)
    expect(Object.keys(entries ?? {}).sort()).toEqual(['0', '1', '2'])
  })

  it('清单里的条目是旧版本格式时重建（版本号不对就当没有）', async () => {
    const dataDir = await tempDir()
    await saveRewrite(dataDir, versionOf())
    const modeDir = rewriteDir(dataDir, BOOK_ID, 'storyteller', 'L2')
    await writeFile(manifestFile(modeDir), JSON.stringify({ version: 0, count: 1, entries: { 0: {} } }), 'utf8')

    await expect(readManifest(modeDir)).resolves.toBeNull()
  })

  it('几章并行写完，清单里一条都不少（更新是串行的）', async () => {
    const dataDir = await tempDir()
    await Promise.all([0, 1, 2, 3, 4].map((chapterIdx) => saveRewrite(dataDir, versionOf({ chapterIdx }))))

    const entries = await readManifest(rewriteDir(dataDir, BOOK_ID, 'storyteller', 'L2'))
    expect(Object.keys(entries ?? {}).sort()).toEqual(['0', '1', '2', '3', '4'])
  })

  it('清单里记的文件数和磁盘对不上时作废（外部新增/删除都算）', async () => {
    const dataDir = await tempDir()
    await saveRewrite(dataDir, versionOf())
    const modeDir = rewriteDir(dataDir, BOOK_ID, 'storyteller', 'L2')
    await writeFile(manifestFile(modeDir), JSON.stringify({ version: 1, files: 9, entries: { 0: {} } }), 'utf8')

    await expect(readManifest(modeDir)).resolves.toBeNull()
  })
})
