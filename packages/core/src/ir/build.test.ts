import { describe, expect, it } from 'vitest'

import { buildBookIr, renameChapter } from './build'
import type { ChapterIr } from './types'

function build(chapters: Parameters<typeof buildBookIr>[0]['chapters']): ChapterIr[] {
  return buildBookIr({
    id: '11111111-1111-4111-8111-111111111111',
    title: '样书',
    author: '作者',
    lang: 'zh-CN',
    format: 'epub',
    coverPath: null,
    importedAt: '2026-01-01T00:00:00.000Z',
    chapters,
  }).chapters
}

describe('buildBookIr', () => {
  it('纯文本草稿按空行切段，标题块排在最前', () => {
    const [chapter] = build([{ title: '第一章', level: 2, body: '甲段。\n\n乙段。', startLine: 1 }])
    expect(chapter?.blocks.map((block) => block.kind)).toEqual(['heading', 'para', 'para'])
    expect(chapter?.blocks[1]?.text).toBe('甲段。')
  })

  it('结构化草稿原样保留顺序：图片块带 asset，不参与改写', () => {
    const [chapter] = build([
      {
        title: '第一章 有图',
        level: 2,
        body: '正文一\n\n正文二',
        startLine: 1,
        blocks: [
          { kind: 'para', text: '正文一' },
          { kind: 'image', text: '图 1：地图', asset: 'assets/0001-pic.png', srcRef: 'OEBPS/images/pic.png' },
          { kind: 'para', text: '正文二' },
        ],
      },
    ])

    expect(chapter?.blocks.map((block) => block.kind)).toEqual(['heading', 'para', 'image', 'para'])
    const image = chapter?.blocks[2]
    expect(image?.asset).toBe('assets/0001-pic.png')
    expect(image?.text).toBe('图 1：地图')
    expect(image?.srcRef).toBe('asset:OEBPS/images/pic.png')
    // 块 id 仍然按章内顺序稳定编号
    expect(chapter?.blocks.map((block) => block.id)).toEqual(['0-0', '0-1', '0-2', '0-3'])
  })

  it('改名只改章标题块，不覆盖正文里的子标题', () => {
    const [chapter] = build([
      {
        title: '第一章 原名',
        level: 2,
        body: '正文',
        startLine: 1,
        blocks: [
          { kind: 'heading', text: '第一节 子标题' },
          { kind: 'para', text: '正文' },
        ],
      },
    ])
    expect(chapter).toBeDefined()
    const renamed = renameChapter(chapter!, '第一章 新名')
    expect(renamed.blocks.map((block) => block.text)).toEqual(['第一章 新名', '第一节 子标题', '正文'])
  })
})
