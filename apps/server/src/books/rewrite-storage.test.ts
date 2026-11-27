import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { readRewrite, rewritePath, saveRewrite } from './rewrite-storage'
import type { RewriteVersion } from './rewrite-storage'

const tempDirs: string[] = []
const BOOK_ID = '11111111-1111-4111-8111-111111111111'

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'booktalk-rewrite-store-'))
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
      usage: { input: 1, output: 1 },
      cost: null,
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

describe('rewrite-storage', () => {
  it('没有结果返回 null（不是报错）', async () => {
    const dataDir = await tempDir()
    await expect(readRewrite(dataDir, BOOK_ID, 0, 'storyteller', 'L2')).resolves.toBeNull()
  })

  it('写进去能读回来', async () => {
    const dataDir = await tempDir()
    await saveRewrite(dataDir, versionOf())
    const loaded = await readRewrite(dataDir, BOOK_ID, 0, 'storyteller', 'L2')
    expect(loaded?.blocks[0]?.rewritten).toBe('改写')
  })

  it('文件损坏时明确报 E_PARSE_INPUT，不再静默当成没改过', async () => {
    const dataDir = await tempDir()
    await saveRewrite(dataDir, versionOf())
    await writeFile(rewritePath(dataDir, BOOK_ID, 'storyteller', 'L2', 0), '{坏掉的 json', 'utf8')
    await expect(readRewrite(dataDir, BOOK_ID, 0, 'storyteller', 'L2')).rejects.toMatchObject({ code: 'E_PARSE_INPUT' })
  })
})
