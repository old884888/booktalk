import { describe, expect, it } from 'vitest'

import type { ChapterIr } from '../ir/types'
import { asBlockId, asChapterId } from '../ir/ids'
import { assembleChapter, assetsOf } from './assemble'

function chapter(blocks: ChapterIr['blocks'], title = '第一章 渡口'): ChapterIr {
  return {
    id: asChapterId('ch-1'),
    idx: 0,
    title,
    level: 2,
    charCount: 100,
    blocks,
  }
}

const BLOCKS: ChapterIr['blocks'] = [
  { id: asBlockId('0-0'), kind: 'heading', text: '第一章 渡口', srcRef: null },
  { id: asBlockId('0-1'), kind: 'para', text: '原文一', srcRef: null },
  { id: asBlockId('0-2'), kind: 'image', text: '图 1：地图', srcRef: null, asset: 'assets/0001-map.png' },
  { id: asBlockId('0-3'), kind: 'para', text: '原文二', srcRef: null },
  { id: asBlockId('0-4'), kind: 'divider', text: '', srcRef: null },
]

describe('assembleChapter', () => {
  it('改写结果替换文字块，标题与图片保持原位', () => {
    const result = assembleChapter(chapter(BLOCKS), {
      blocks: [
        { id: '0-1', rewritten: '改写一' },
        { id: '0-3', rewritten: '改写二' },
      ],
    })

    expect(result.blocks.map((block) => block.kind)).toEqual(['heading', 'para', 'image', 'para', 'divider'])
    expect(result.blocks.map((block) => block.text)).toEqual(['第一章 渡口', '改写一', '图 1：地图', '改写二', ''])
    expect(result.blocks[2]?.asset).toBe('assets/0001-map.png')
    expect(result.blocks[2]?.fromOriginal).toBe(true)
    expect(result.blocks[1]?.fromOriginal).toBe(false)
    expect(result.fallbackBlocks).toBe(0)
  })

  it('没有改写结果时全部退回原文，并记下兜底段数', () => {
    const result = assembleChapter(chapter(BLOCKS), null)
    expect(result.blocks.map((block) => block.text)).toEqual(['第一章 渡口', '原文一', '图 1：地图', '原文二', ''])
    expect(result.fallbackBlocks).toBe(2)
  })

  it('部分段落取回空字符串时，那一段用原文而不是空行', () => {
    const result = assembleChapter(chapter(BLOCKS), {
      blocks: [
        { id: '0-1', rewritten: '   ' },
        { id: '0-3', rewritten: '改写二' },
      ],
    })
    expect(result.blocks[1]?.text).toBe('原文一')
    expect(result.fallbackBlocks).toBe(1)
  })

  it('assetsOf 去重并保持出现顺序', () => {
    const first = assembleChapter(chapter(BLOCKS), null)
    const second = assembleChapter(
      chapter([
        { id: asBlockId('1-0'), kind: 'image', text: '', srcRef: null, asset: 'assets/0002-b.png' },
        { id: asBlockId('1-1'), kind: 'image', text: '', srcRef: null, asset: 'assets/0001-map.png' },
      ]),
      null,
    )
    expect(assetsOf([first, second])).toEqual(['assets/0001-map.png', 'assets/0002-b.png'])
  })
})

