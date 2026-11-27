import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { readStyleUsage } from './style-usage'

const BOOK_ID = '11111111-1111-4111-8111-111111111111'
const tempDirs: string[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'booktalk-style-usage-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('readStyleUsage', () => {
  it('按风格统计章数，跨档位去重', async () => {
    const dataDir = await tempDir()
    const out = join(dataDir, 'books', BOOK_ID, 'out')
    await mkdir(join(out, 'storyteller', 'L2'), { recursive: true })
    await mkdir(join(out, 'storyteller', 'L3'), { recursive: true })
    await mkdir(join(out, 'classical', 'L2'), { recursive: true })
    await writeFile(join(out, 'storyteller', 'L2', 'ch-0001.json'), '{}')
    await writeFile(join(out, 'storyteller', 'L2', 'ch-0002.json'), '{}')
    await writeFile(join(out, 'storyteller', 'L3', 'ch-0002.json'), '{}')
    await writeFile(join(out, 'storyteller', 'L3', 'notes.txt'), 'x')
    await writeFile(join(out, 'classical', 'L2', 'ch-0003.json'), '{}')

    const rows = await readStyleUsage(dataDir, BOOK_ID)
    expect(rows).toEqual([
      { styleId: 'classical', chapters: 1 },
      { styleId: 'storyteller', chapters: 2 },
    ])
  })

  it('顺手挡掉不合法的目录名与空风格', async () => {
    const dataDir = await tempDir()
    const out = join(dataDir, 'books', BOOK_ID, 'out')
    await mkdir(join(out, 'Bad_Style!', 'L2'), { recursive: true })
    await writeFile(join(out, 'Bad_Style!', 'L2', 'ch-0001.json'), '{}')
    await mkdir(join(out, 'storyteller', 'L2'), { recursive: true })

    const rows = await readStyleUsage(dataDir, BOOK_ID)
    expect(rows).toEqual([])
  })

  it('没有 out 目录时返回空数组', async () => {
    const dataDir = await tempDir()
    expect(await readStyleUsage(dataDir, BOOK_ID)).toEqual([])
  })
})
