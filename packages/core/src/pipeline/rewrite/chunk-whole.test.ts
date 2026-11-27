import { describe, expect, it } from 'vitest'

import { chunkTail, planWholeChunks, stitchWholeChunks } from './chunk-whole'

function paragraph(chars: number, tag: string): string {
  return `${tag}${'风从渡口吹来。'.repeat(Math.ceil(chars / 7))}`.slice(0, chars)
}

describe('planWholeChunks', () => {
  it('短章只有一块，内容原样', () => {
    const text = '第一段。\n\n第二段。'
    expect(planWholeChunks(text)).toEqual(['第一段。\n\n第二段。'])
  })

  it('按段落边界切，不切断段落，每块不超过上限', () => {
    const paragraphs = Array.from({ length: 20 }, (_, index) => paragraph(500, `第${index}段`))
    const chunks = planWholeChunks(paragraphs.join('\n\n'), 2_000)

    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(2_100)
      for (const piece of chunk.split('\n\n')) {
        expect(paragraphs).toContain(piece)
      }
    }
    // 段落既没丢也没重复
    expect(chunks.join('\n\n').split('\n\n')).toHaveLength(paragraphs.length)
  })

  it('单段本身超限也不切它，自己占一块', () => {
    const huge = paragraph(5_000, '巨段')
    const chunks = planWholeChunks(`短段。\n\n${huge}\n\n收尾段。`, 1_000)
    expect(chunks).toHaveLength(3)
    expect(chunks[1]).toBe(huge)
  })

  it('空正文给空计划', () => {
    expect(planWholeChunks('   \n\n  ')).toEqual([])
  })
})

describe('stitchWholeChunks', () => {
  it('拼接时块与块之间空一行', () => {
    expect(stitchWholeChunks(['第一段。', '第二段。'])).toBe('第一段。\n\n第二段。')
  })

  it('缝上重复的段落会被丢掉（模型把上一块结尾又写了一遍）', () => {
    const first = '他把刀横在桌上，谁也没先开口。\n\n船家看了看天色，说今夜走不了。'
    const second = '船家看了看天色，说今夜走不了。\n\n沈砚把刀收了，转身进了舱。'
    expect(stitchWholeChunks([first, second])).toBe(
      '他把刀横在桌上，谁也没先开口。\n\n船家看了看天色，说今夜走不了。\n\n沈砚把刀收了，转身进了舱。',
    )
  })

  it('标点不同也算同一段', () => {
    const first = '他把刀横在桌上，谁也没先开口。'
    const second = '他把刀横在桌上谁也没先开口\n\n下一段。'
    expect(stitchWholeChunks([first, second])).toBe('他把刀横在桌上，谁也没先开口。\n\n下一段。')
  })

  it('不在缝上的重复保留：原文真重复就是原文的事', () => {
    const text = '他说完就走。\n\n他站住，回头看了一眼。\n\n他说完就走。'
    expect(stitchWholeChunks([text])).toBe(text)
  })
})

describe('chunkTail', () => {
  it('短文本原样返回', () => {
    expect(chunkTail('短短一句。')).toBe('短短一句。')
  })

  it('长文本只留结尾，并从完整句子开始', () => {
    const text = `${'前面很长的一段。'.repeat(40)}最后一句在这里。`
    const tail = chunkTail(text, 60)
    expect(tail.length).toBeLessThanOrEqual(60)
    expect(tail.endsWith('最后一句在这里。')).toBe(true)
  })
})
