import { describe, expect, it } from 'vitest'

import { parseBookIr, sumChapterChars } from './schema'

const minimalBook = {
  id: 'book-1',
  meta: {
    title: '示例书',
    author: '佚名',
    lang: 'zh-CN',
    format: 'txt',
    coverPath: null,
    importedAt: '2026-11-24T00:00:00.000Z',
  },
  chapters: [
    {
      id: 'ch-0',
      idx: 0,
      title: '第一回',
      level: 2,
      charCount: 12,
      blocks: [
        { id: '0-0', kind: 'heading', text: '第一回', srcRef: null },
        { id: '0-1', kind: 'para', text: '却说那日贾母正与众人说笑。', srcRef: 'OEBPS/ch1.xhtml#p1' },
      ],
    },
  ],
}

describe('parseBookIr', () => {
  it('接受最小合法书', () => {
    const book = parseBookIr(minimalBook)
    expect(book.chapters).toHaveLength(1)
    expect(book.chapters[0]?.blocks[1]?.srcRef).toBe('OEBPS/ch1.xhtml#p1')
  })

  it('章节为空时拒绝', () => {
    expect(() => parseBookIr({ ...minimalBook, chapters: [] })).toThrowError()
  })

  it('未知块类型时拒绝', () => {
    const broken = structuredClone(minimalBook)
    broken.chapters[0]!.blocks[1] = { id: '0-1', kind: 'paragraph' as never, text: 'x', srcRef: null }
    expect(() => parseBookIr(broken)).toThrowError()
  })

  it('缺 meta.title 时拒绝', () => {
    const broken = structuredClone(minimalBook)
    broken.meta.title = ''
    expect(() => parseBookIr(broken)).toThrowError()
  })
})

describe('sumChapterChars', () => {
  it('累加各章字数', () => {
    const book = parseBookIr(minimalBook)
    expect(sumChapterChars(book.chapters)).toBe(12)
  })
})
