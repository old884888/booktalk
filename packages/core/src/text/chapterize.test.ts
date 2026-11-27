import { describe, expect, it } from 'vitest'

import { chapterize, detectHeading } from './chapterize'

/** 生成 n 个字的像样正文，避免测试里全是重复字符 */
function body(chars: number): string {
  const sentence = '却说那日贾母正与众人说笑，忽见宝玉进来，便问今日读了什么书。'
  const times = Math.ceil(chars / sentence.length)
  return sentence.repeat(times).slice(0, chars)
}

describe('detectHeading', () => {
  it('识别中文章回', () => {
    expect(detectHeading('第一回 甄士隐梦幻识通灵')).toEqual({ title: '第一回 甄士隐梦幻识通灵', level: 2 })
    expect(detectHeading('第二十三章')).toEqual({ title: '第二十三章', level: 2 })
  })

  it('识别卷/部为一级', () => {
    expect(detectHeading('第一卷 风起')).toEqual({ title: '第一卷 风起', level: 1 })
  })

  it('识别英文 Chapter', () => {
    expect(detectHeading('Chapter 3')).toEqual({ title: 'Chapter 3', level: 2 })
  })

  it('识别序言类特殊标题', () => {
    expect(detectHeading('楔子')).toEqual({ title: '楔子', level: 2 })
  })

  it('正文里的"第二章里……"不算标题', () => {
    expect(detectHeading('第二章里，他遇见了那个老人。')).toBeNull()
  })

  it('过长的行不算标题', () => {
    expect(detectHeading(`第一章 ${'很长'.repeat(30)}`)).toBeNull()
  })
})

describe('chapterize', () => {
  it('标准章回体：空行分隔，标题顶格', () => {
    const text = [
      '第一章 桃园结义',
      '',
      body(120),
      '',
      '第二章 怒鞭督邮',
      '',
      body(120),
      '',
      '第三章 议温明董卓叱丁原',
      '',
      body(120),
    ].join('\n')

    const result = chapterize(text)
    expect(result.strategy).toBe('headings')
    expect(result.chapters).toHaveLength(3)
    expect(result.chapters[0]?.title).toBe('第一章 桃园结义')
    expect(result.chapters[1]?.body.length).toBeGreaterThan(100)
    expect(result.chapters[2]?.level).toBe(2)
  })

  it('卷 + 章两级结构', () => {
    const text = ['第一卷 风起', '', body(120), '第一章 起点', '', body(120), '第二章 转折', '', body(120)].join('\n')
    const result = chapterize(text)
    expect(result.strategy).toBe('headings')
    expect(result.chapters.map((chapter) => chapter.level)).toEqual([1, 2, 2])
  })

  it('英文 Chapter 结构', () => {
    const text = ['Chapter 1', '', 'It was a bright cold day in April.', '', 'Chapter 2', '', 'The door was open.', '', 'Chapter 3', '', 'Nothing moved.'].join('\n')
    const result = chapterize(text, { minChapterChars: 10 })
    expect(result.strategy).toBe('headings')
    expect(result.chapters).toHaveLength(3)
  })

  it('没有标题时回退到自动分节，并给出 warning', () => {
    const text = Array.from({ length: 20 }, () => body(400)).join('\n\n')
    const result = chapterize(text, { fallbackChunkChars: 2_000 })
    expect(result.strategy).toBe('fallback')
    expect(result.chapters.length).toBeGreaterThan(1)
    expect(result.warnings[0]).toContain('没有识别到章节标题')
    expect(result.chapters[0]?.title).toBe('第 1 节')
  })

  it('首个标题之前的长内容保留为「前言」', () => {
    const preamble = body(260)
    const text = [preamble, '', '第一章 起', '', body(120), '第二章 承', '', body(120), '第三章 转', '', body(120)].join('\n')
    const result = chapterize(text)
    expect(result.chapters[0]?.title).toBe('前言')
    expect(result.chapters).toHaveLength(4)
    expect(result.warnings.some((warning) => warning.includes('前言'))).toBe(true)
  })

  it('假标题过多时会回退（宁可自动分节也不切碎）', () => {
    const text = Array.from({ length: 10 }, (_, index) => [`第${index + 1}章`, '短'].join('\n')).join('\n\n')
    const result = chapterize(text, { minChapterChars: 80 })
    expect(result.strategy).toBe('fallback')
  })

  it('连续出现的重复标题只保留带正文的那条', () => {
    const text = [
      '第1章 无情挑衅',
      '',
      '第1章无情挑衅',
      '',
      body(160),
      '',
      '第2章 我要一个公道',
      '',
      body(160),
      '',
      '第3章 真相',
      '',
      body(160),
    ].join('\n')

    const result = chapterize(text)
    expect(result.chapters).toHaveLength(3)
    expect(result.chapters[0]?.title).toBe('第1章 无情挑衅')
    expect(result.chapters[0]?.body.length).toBeGreaterThan(100)
    expect(result.warnings.some((warning) => warning.includes('重复'))).toBe(true)
  })

  it('不丢字：所有正文都能在某个章节里找到', () => {
    const marker = '这是最后一段独有的句子。'
    const text = ['第一章 甲', '', body(120), '第二章 乙', '', body(120), '第三章 丙', '', body(120), marker].join('\n')
    const result = chapterize(text)
    const all = result.chapters.map((chapter) => chapter.body).join('\n')
    expect(all).toContain(marker)
  })
})
