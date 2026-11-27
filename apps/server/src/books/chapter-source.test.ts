import { asBlockId, asChapterId, buildBookIr, countChars, renameChapter } from '@booktalk/core'
import { describe, expect, it } from 'vitest'

import type { RewriteVersion } from './rewrite-storage'
import type { ChapterFile } from './storage'
import { chapterFingerprint, chapterSourceText, isRewriteCurrent, rewriteTargets } from './chapter-source'

function makeChapter(): ChapterFile {
  const book = buildBookIr({
    id: '11111111-1111-4111-8111-111111111111',
    title: '样书',
    author: '',
    lang: 'zh-CN',
    format: 'txt',
    coverPath: null,
    importedAt: '2026-01-01T00:00:00.000Z',
    chapters: [
      {
        title: '第一章 原名',
        level: 2,
        body: '甲。\n\n乙。',
        startLine: 1,
        blocks: [
          { kind: 'heading', text: '第一节 子标题' },
          { kind: 'para', text: '甲。' },
          { kind: 'para', text: '乙。' },
        ],
      },
    ],
  })
  const chapter = book.chapters[0]
  if (!chapter) throw new Error('fixture 没造出章节')
  return { id: chapter.id, idx: chapter.idx, title: chapter.title, level: chapter.level, charCount: chapter.charCount, blocks: chapter.blocks }
}

function versionOf(overrides: Partial<RewriteVersion> = {}): RewriteVersion {
  return {
    bookId: '11111111-1111-4111-8111-111111111111',
    chapterIdx: 0,
    styleId: 'storyteller',
    mode: 'L2',
    status: 'ok',
    issues: [],
    ratio: 1,
    inputChars: 10,
    outputChars: 10,
    blocks: [],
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

describe('chapterFingerprint', () => {
  it('改名只动章标题时指纹不变', () => {
    const chapter = makeChapter()
    const renamed = renameChapter(
      { ...chapter, id: asChapterId(chapter.id), blocks: chapter.blocks.map((block) => ({ ...block, id: asBlockId(block.id) })) },
      '第一章 新名',
    )
    expect(chapterFingerprint(renamed)).toBe(chapterFingerprint(chapter))
  })

  it('正文改一个字指纹就变', () => {
    const chapter = makeChapter()
    const changed: ChapterFile = {
      ...chapter,
      blocks: chapter.blocks.map((block) => (block.kind === 'para' ? { ...block, text: `${block.text}改` } : block)),
    }
    expect(chapterFingerprint(changed)).not.toBe(chapterFingerprint(chapter))
  })

  it('子标题也算内容，改了要失效', () => {
    const chapter = makeChapter()
    const changed: ChapterFile = {
      ...chapter,
      blocks: chapter.blocks.map((block) => (block.kind === 'heading' ? { ...block, text: '第一节 改名' } : block)),
    }
    expect(chapterFingerprint(changed)).not.toBe(chapterFingerprint(chapter))
  })
})

describe('chapterSourceText', () => {
  it('去掉章标题块，保留子标题与正文', () => {
    expect(chapterSourceText(makeChapter())).toBe('第一节 子标题\n\n甲。\n\n乙。')
  })
})

describe('isRewriteCurrent', () => {
  it('sourceHash 对得上才认', () => {
    const chapter = makeChapter()
    expect(isRewriteCurrent(versionOf({ sourceHash: chapterFingerprint(chapter) }), chapter)).toBe(true)
    expect(isRewriteCurrent(versionOf({ sourceHash: 'deadbeefdeadbeef' }), chapter)).toBe(false)
  })

  it('老结果没有 hash：逐块比对 id 与原文', () => {
    const chapter = makeChapter()
    const blocks = rewriteTargets(chapter).map((target) => ({ id: target.id, original: target.text, rewritten: target.text }))
    expect(isRewriteCurrent(versionOf({ blocks }), chapter)).toBe(true)

    const changed: ChapterFile = {
      ...chapter,
      blocks: chapter.blocks.map((block) => (block.kind === 'para' ? { ...block, text: '换了' } : block)),
    }
    expect(isRewriteCurrent(versionOf({ blocks }), changed)).toBe(false)
  })

  it('老整章结果没有 hash：用 inputChars 粗比对', () => {
    const chapter = makeChapter()
    const inputChars = countChars(chapterSourceText(chapter))
    expect(isRewriteCurrent(versionOf({ text: '整章改写稿', inputChars }), chapter)).toBe(true)
    expect(isRewriteCurrent(versionOf({ text: '整章改写稿', inputChars: inputChars + 1 }), chapter)).toBe(false)
  })
})
