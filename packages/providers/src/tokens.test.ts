import { describe, expect, it } from 'vitest'

import { estimateCostTokens, estimateMessagesTokens, estimateTokens } from './tokens'

describe('estimateTokens', () => {
  it('纯中文按 1.5 字/token 估算', () => {
    expect(estimateTokens('一二三四五六')).toBe(4)
  })

  it('纯英文按 4 字符/token 估算', () => {
    expect(estimateTokens('abcdefgh')).toBe(2)
  })

  it('空串为 0', () => {
    expect(estimateTokens('')).toBe(0)
  })

  it('中英混排不会崩', () => {
    const value = estimateTokens('第一章 Chapter One 开始')
    expect(value).toBeGreaterThan(3)
    expect(value).toBeLessThan(30)
  })
})

describe('estimateMessagesTokens', () => {
  it('每条消息额外计 4 token 开销', () => {
    const single = estimateMessagesTokens([{ role: 'user', content: '一二三' }])
    expect(single).toBe(estimateTokens('一二三') + 4)
  })

  it('多条累加', () => {
    const two = estimateMessagesTokens([
      { role: 'system', content: '' },
      { role: 'user', content: '' },
    ])
    expect(two).toBe(8)
  })
})

describe('estimateCostTokens', () => {
  it('按中文字数折算', () => {
    expect(estimateCostTokens(300_000)).toBe(200_000)
  })
})
