import { describe, expect, it } from 'vitest'

import { ANCHOR_REPORT_VERSION, EMPTY_ANCHOR_REPORT } from '@booktalk/core'

import type { ChapterContent } from './chapter-source'
import { withAnchorReport } from './rewrite-anchors'
import type { RewriteVersion } from './rewrite-storage'

const chapter: ChapterContent = {
  id: 'ch-1',
  idx: 0,
  title: '第一章',
  level: 1,
  blocks: [{ id: '0-1' as ChapterContent['blocks'][number]['id'], kind: 'para', text: '他借了 300 元。', srcRef: null }],
}

function version(overrides: Partial<RewriteVersion>): RewriteVersion {
  return {
    bookId: 'book-1',
    chapterIdx: 0,
    styleId: 'storyteller',
    mode: 'L2',
    status: 'ok',
    issues: [],
    ratio: 1,
    inputChars: 10,
    outputChars: 10,
    blocks: [],
    text: null,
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
    ...overrides,
  }
}

describe('withAnchorReport', () => {
  it('老结果读的时候补锚点，不用重跑模型', () => {
    const result = withAnchorReport(
      version({ blocks: [{ id: '0-1', original: '他借了 300 元。', rewritten: '他借了一笔钱。' }] }),
      chapter,
    )
    expect(result.anchors?.findings).toMatchObject([{ kind: 'number', side: 'missing', value: '300' }])
  })

  it('已经有 anchors 的结果原样返回', () => {
    const anchors = { version: ANCHOR_REPORT_VERSION, checked: 1, findings: [], omitted: 0 }
    const saved = version({ blocks: [{ id: '0-1', original: '他借了 300 元。', rewritten: '他借了 300 元。' }], anchors })
    expect(withAnchorReport(saved, chapter)).toBe(saved)
  })

  it('比对规则升级前写的报告会重算（不花 token）', () => {
    const stale = { version: 1, checked: 1, findings: [{ kind: 'number' as const, side: 'missing' as const, value: '300', normalized: 'number:300' }], omitted: 0 }
    const saved = version({ blocks: [{ id: '0-1', original: '他借了 300 元。', rewritten: '他借了 300 元。' }], anchors: stale })
    const next = withAnchorReport(saved, chapter)
    expect(next).not.toBe(saved)
    expect(next.anchors?.version).toBe(ANCHOR_REPORT_VERSION)
    expect(next.anchors?.findings).toHaveLength(0)
  })

  it('失败且没有正文的结果不补一堆“缺失”', () => {
    const result = withAnchorReport(version({ status: 'failed', blocks: [], text: null }), chapter)
    expect(result.anchors).toEqual(EMPTY_ANCHOR_REPORT)
  })
})
