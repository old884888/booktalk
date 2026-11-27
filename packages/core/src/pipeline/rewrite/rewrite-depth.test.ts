import { describe, expect, it } from 'vitest'

import { measureRewriteDepth } from './rewrite-depth'

/** 造一段 600 字左右的原文，句子互不相同，方便算"照抄了多少" */
function source(): string {
  return Array.from(
    { length: 20 },
    (_, index) => `第${index}句话讲的是渡口上的风雪与那三条汉子的来意。`,
  ).join('')
}

describe('measureRewriteDepth', () => {
  it('原样抄一遍：12 字片段全中，判太浅', () => {
    const report = measureRewriteDepth(source(), source())
    expect(report.covered).toBeGreaterThan(0.9)
    expect(report.tooShallow).toBe(true)
    expect(report.note).toContain('12 字片段')
  })

  it('真的重写过：不判太浅', () => {
    const rewritten = Array.from(
      { length: 20 },
      (_, index) => `风雪压着渡口，第${index}拨人到了，为首那位要请沈爷过府。`,
    ).join('')
    const report = measureRewriteDepth(source(), rewritten)
    expect(report.covered).toBeLessThan(0.1)
    expect(report.tooShallow).toBe(false)
    expect(report.note).toBe('')
  })

  it('每段都套同一个开头词：算机械套话', () => {
    const paragraphs = Array.from(
      { length: 6 },
      (_, index) => `话说，第${index}拨人到渡口时，雪已经下得看不清路了。`,
    ).join('\n\n')
    const report = measureRewriteDepth(source(), paragraphs)
    expect(report.opening?.prefix).toBe('话说')
    expect(report.opening?.count).toBe(6)
    expect(report.tooShallow).toBe(true)
  })

  it('只有少数段落用套话开头：不判', () => {
    const paragraphs = Array.from(
      { length: 8 },
      (_, index) =>
        index < 2 ? `话说，第${index}拨人到渡口时，雪下得看不清路。` : `第${index}拨人踩着雪上了岸，刀在鞘里。`,
    ).join('\n\n')
    expect(measureRewriteDepth(source(), paragraphs).opening).toBeNull()
  })

  it('段落以人名或"他说"起头不算套话（中文小说本来就这么写）', () => {
    const paragraphs = Array.from(
      { length: 8 },
      (_, index) => `沈砚${index}次抬手，压住了刀柄，没有说话。`,
    ).join('\n\n')
    expect(measureRewriteDepth(source(), paragraphs).opening).toBeNull()
  })

  it('整句照抄太多也判太浅', () => {
    const sentences = Array.from({ length: 10 }, (_, index) => `这是第${index}句原本就有的完整句子呀。`)
    const paragraphs = sentences.join('')
    // 只改掉两句，其余原样搬过去
    const rewritten = paragraphs.replace('这是第0句原本就有的完整句子呀。', '开头换了个说法，风雪更急了。')
    const report = measureRewriteDepth(paragraphs, rewritten)
    expect(report.copiedSentences).toBeGreaterThanOrEqual(8)
    expect(report.tooShallow).toBe(true)
    expect(report.note).toContain('原句')
  })

  it('太短的文本不判断，免得小章节天天报错', () => {
    const report = measureRewriteDepth('风从渡口吹来。', '风从渡口吹来。')
    expect(report.tooShallow).toBe(false)
    expect(report.covered).toBe(0)
  })

  it('十几万字的长章按步长抽样，仍然算得出来', () => {
    const long = '风从渡口吹来，他站了很久，天已经黑透了。'.repeat(2_500)
    const report = measureRewriteDepth(long, long)
    expect(report.tooShallow).toBe(true)
    expect(report.covered).toBeGreaterThan(0.9)
  })
})
