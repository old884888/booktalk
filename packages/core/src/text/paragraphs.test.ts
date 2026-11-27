import { describe, expect, it } from 'vitest'

import { cleanText } from './clean'
import { looksHardWrapped, splitParagraphs } from './paragraphs'

describe('cleanText', () => {
  it('删掉纯页码行与页眉页脚', () => {
    const raw = ['第一段正文。', '', '  - 12 -  ', '第二段正文。', '第 13 页 / 共 300 页', 'Page 14 of 300'].join('\n')
    const result = cleanText(raw)
    expect(result.text).toContain('第一段正文。')
    expect(result.text).toContain('第二段正文。')
    expect(result.text).not.toContain('- 12 -')
    expect(result.text).not.toContain('Page 14')
    expect(result.removedLines).toBe(3)
  })

  it('纯符号分隔线不留下噪音，但保留段落间隔', () => {
    const result = cleanText('第一段。\n***\n第二段。')
    expect(result.text).toBe('第一段。\n\n第二段。')
  })

  it('合并多余空行', () => {
    expect(cleanText('甲\n\n\n\n乙').text).toBe('甲\n\n乙')
  })

  it('去掉零宽字符与行尾空格', () => {
    const result = cleanText('甲\u200b乙   \n丙')
    expect(result.text).toBe('甲乙\n丙')
  })
})

describe('splitParagraphs', () => {
  it('空行分段', () => {
    expect(splitParagraphs('第一段。\n\n第二段。')).toEqual(['第一段。', '第二段。'])
  })

  it('段落内部的单换行会被粘回去', () => {
    expect(splitParagraphs('第一段前半\n第一段后半。')).toEqual(['第一段前半第一段后半。'])
  })

  it('超长段按句末切开，不劈断句子', () => {
    const sentence = '风起了，院子里那棵老槐树哗哗作响。'
    const long = sentence.repeat(120)
    const parts = splitParagraphs(long)
    expect(parts.length).toBeGreaterThan(1)
    for (const part of parts) {
      expect(part.endsWith('。')).toBe(true)
      expect(part.length).toBeLessThanOrEqual(1_300)
    }
  })

  it('硬折行的老 TXT 能被正确拼回段落', () => {
    const line = '却说那日贾母正与众人说笑忽见宝玉进来便问今日读了什么书宝玉答不上来'
    const wrapped = Array.from({ length: 40 }, (_, index) => `${line}${index % 5 === 4 ? '。' : ''}`).join('\n')
    expect(looksHardWrapped(wrapped)).toBe(true)
    const paragraphs = splitParagraphs(wrapped)
    expect(paragraphs.length).toBeGreaterThan(1)
    expect(paragraphs.every((paragraph) => paragraph.endsWith('。'))).toBe(true)
  })

  it('正常段落不会被误判成硬折行', () => {
    const normal = ['第一段。', '', '这是长短不一的一句话。', '', '又一段比较长的内容，长度差异很大，不会形成统一的固定宽度。'].join('\n')
    expect(looksHardWrapped(normal)).toBe(false)
  })
})
