import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { countRewrittenChapters } from './rewrite-count'

const BOOK_ID = '11111111-1111-4111-8111-111111111111'
const tempDirs: string[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'booktalk-rewrite-count-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('countRewrittenChapters', () => {
  it('跨风格/档位去重，只数 ch-*.json', async () => {
    const dataDir = await tempDir()
    const out = join(dataDir, 'books', BOOK_ID, 'out')
    await mkdir(join(out, 'storyteller', 'L2'), { recursive: true })
    await mkdir(join(out, 'classical', 'L3'), { recursive: true })
    await writeFile(join(out, 'storyteller', 'L2', 'ch-0001.json'), '{}')
    await writeFile(join(out, 'storyteller', 'L2', 'ch-0002.json'), '{}')
    await writeFile(join(out, 'classical', 'L3', 'ch-0002.json'), '{}')
    await writeFile(join(out, 'classical', 'L3', 'notes.txt'), 'x')

    expect(await countRewrittenChapters(dataDir, BOOK_ID)).toBe(2)
  })

  it('没有 out 目录返回 0', async () => {
    const dataDir = await tempDir()
    expect(await countRewrittenChapters(dataDir, BOOK_ID)).toBe(0)
  })
})
