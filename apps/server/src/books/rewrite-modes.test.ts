import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { EMPTY_ANCHOR_REPORT } from '@booktalk/core'

import type { ChapterContent } from './chapter-source'
import { chapterFingerprint } from './chapter-source'
import { readChapterModeUsage } from './rewrite-modes'
import { saveRewrite } from './rewrite-storage'
import type { RewriteVersion } from './rewrite-storage'

const BOOK_ID = '11111111-1111-4111-8111-111111111111'
const tempDirs: string[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'booktalk-rewrite-modes-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const chapter: ChapterContent = {
  id: 'ch-1',
  idx: 0,
  title: '第一章',
  level: 1,
  blocks: [{ id: '0-1' as ChapterContent['blocks'][number]['id'], kind: 'para', text: '原文。', srcRef: null }],
}

function version(mode: RewriteVersion['mode'], status: RewriteVersion['status'], sourceHash: string): RewriteVersion {
  return {
    bookId: BOOK_ID,
    chapterIdx: 0,
    styleId: 'storyteller',
    mode,
    status,
    issues: [],
    anchors: EMPTY_ANCHOR_REPORT,
    ratio: 1,
    inputChars: 2,
    outputChars: 2,
    blocks: [{ id: '0-1', original: '原文。', rewritten: '改写。' }],
    sourceHash,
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
}

describe('readChapterModeUsage', () => {
  it('列出有结果且仍属于这一章的档位，带状态与复核标记', async () => {
    const dataDir = await tempDir()
    const fingerprint = chapterFingerprint(chapter)
    await saveRewrite(dataDir, version('L2', 'ok', fingerprint))
    await saveRewrite(dataDir, version('R1', 'failed', fingerprint))
    await saveRewrite(dataDir, { ...version('L3', 'ok', fingerprint), sourceHash: 'stale' })

    const rows = await readChapterModeUsage(dataDir, BOOK_ID, 0, 'storyteller', chapter)
    expect(rows).toEqual([
      { mode: 'L2', status: 'ok', reviewed: false },
      { mode: 'R1', status: 'failed', reviewed: false },
    ])
  })

  it('没有结果时返回空数组', async () => {
    const dataDir = await tempDir()
    expect(await readChapterModeUsage(dataDir, BOOK_ID, 0, 'storyteller', chapter)).toEqual([])
  })
})
