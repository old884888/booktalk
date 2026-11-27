import { describe, expect, it } from 'vitest'

import { CHAPTER_CHUNK_CHARS, chunkBlocks } from './chunk-blocks'

function blocks(...lengths: number[]): Array<{ id: string; text: string }> {
  return lengths.map((length, index) => ({ id: `${index}`, text: '字'.repeat(length) }))
}

describe('chunkBlocks', () => {
  it('不超限就一块，顺序不变', () => {
    const chunks = chunkBlocks(blocks(100, 200, 300), 1_000)
    expect(chunks).toHaveLength(1)
    expect(chunks[0]?.map((block) => block.id)).toEqual(['0', '1', '2'])
  })

  it('按段落边界切，凑到上限再开下一块', () => {
    const chunks = chunkBlocks(blocks(400, 400, 400), 1_000)
    expect(chunks).toHaveLength(2)
    expect(chunks[0]?.map((block) => block.id)).toEqual(['0', '1'])
    expect(chunks[1]?.map((block) => block.id)).toEqual(['2'])
  })

  it('单段超限也不切开，自己占一块', () => {
    const chunks = chunkBlocks(blocks(50, 5_000, 50), 1_000)
    expect(chunks.map((chunk) => chunk.map((block) => block.id))).toEqual([['0'], ['1'], ['2']])
  })

  it('空输入返回空数组；默认上限是 6000 字', () => {
    expect(chunkBlocks([])).toEqual([])
    const big = chunkBlocks(blocks(CHAPTER_CHUNK_CHARS, CHAPTER_CHUNK_CHARS))
    expect(big).toHaveLength(2)
  })
})
