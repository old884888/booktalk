import { describe, expect, it } from 'vitest'

import type { BlockIr } from './types'
import { findSplitCandidates, splitChapterBlocks } from './split-chapter'

let counter = 0
function block(kind: BlockIr['kind'], text: string): BlockIr {
  counter += 1
  return { id: `b${counter}` as BlockIr['id'], kind, text, srcRef: null }
}

/** 一章：标题 + 正文 + 中间夹着「第二章」这种被并进来的章标题 + 更多正文 */
const CHAPTER = {
  title: '写在前面',
  blocks: [
    block('heading', '写在前面'),
    block('para', '这本书讲的是一个小岛上的故事。'),
    block('para', '从前有三个人，住在一座岛上。'),
    block('para', '第二章 一个好点子出炉了'),
    block('para', '那天晚上，艾伯翻来覆去睡不着。'),
    block('para', '他想出了一个主意。'),
    block('heading', '第三章 鱼被指定为货币'),
    block('para', '鱼成了钱。'),
  ],
}

describe('findSplitCandidates', () => {
  it('认出被当成正文的章标题和真正的标题块，跳过本章自己的标题', () => {
    const candidates = findSplitCandidates(CHAPTER)
    expect(candidates).toEqual([
      { blockIndex: 3, title: '第二章 一个好点子出炉了' },
      { blockIndex: 6, title: '第三章 鱼被指定为货币' },
    ])
  })

  it('普通正文不会被当成切点', () => {
    const candidates = findSplitCandidates({ title: '只有正文', blocks: [block('para', '第一段。'), block('para', '第二段。')] })
    expect(candidates).toEqual([])
  })

  it('同一个标题只出现一次', () => {
    const repeated = {
      title: '第一章',
      blocks: [block('heading', '第一章'), block('para', '正文。'), block('para', '第一章'), block('para', '再来一段。')],
    }
    expect(findSplitCandidates(repeated)).toEqual([])
  })
})

describe('splitChapterBlocks', () => {
  it('切在章标题上：标题被摘出来当新章名，正文从下一块开始', () => {
    const result = splitChapterBlocks(CHAPTER.blocks, 3, '写在前面（续）')

    expect(result.tailTitle).toBe('第二章 一个好点子出炉了')
    expect(result.headingTaken).toBe(true)
    expect(result.head).toHaveLength(3)
    expect(result.head.at(-1)?.text).toBe('从前有三个人，住在一座岛上。')
    // 标题行不在正文里了
    expect(result.tail[0]?.text).toBe('那天晚上，艾伯翻来覆去睡不着。')
  })

  it('切在普通段落上：没有标题可摘，尾部标题用兜底值', () => {
    const result = splitChapterBlocks(CHAPTER.blocks, 5, '写在前面（续）')

    expect(result.tailTitle).toBe('写在前面（续）')
    expect(result.headingTaken).toBe(false)
    expect(result.head).toHaveLength(5)
    expect(result.tail[0]?.text).toBe('他想出了一个主意。')
  })

  it('显式给了标题就听用户的，标题行留在正文里', () => {
    const result = splitChapterBlocks(CHAPTER.blocks, 3, '兜底', '  上册  ')

    expect(result.tailTitle).toBe('上册')
    expect(result.headingTaken).toBe(false)
    expect(result.tail[0]?.text).toBe('第二章 一个好点子出炉了')
  })

  it('位置不合法直接拒绝，不产生半章', () => {
    expect(() => splitChapterBlocks(CHAPTER.blocks, 0, 'x')).toThrow(/不合法/)
    expect(() => splitChapterBlocks(CHAPTER.blocks, CHAPTER.blocks.length, 'x')).toThrow(/不合法/)
    expect(() => splitChapterBlocks(CHAPTER.blocks, 1.5, 'x')).toThrow(/不合法/)
  })

  it('切点后面只剩标题行时也算拆不出来', () => {
    const blocks = [block('heading', '第一章'), block('para', '正文。'), block('heading', '第二章')]
    expect(() => splitChapterBlocks(blocks, 2, 'x')).toThrow(/没有正文/)
  })

  it('不修改传进来的块', () => {
    const before = CHAPTER.blocks.map((item) => item.id)
    splitChapterBlocks(CHAPTER.blocks, 3, 'x')
    expect(CHAPTER.blocks.map((item) => item.id)).toEqual(before)
  })
})
