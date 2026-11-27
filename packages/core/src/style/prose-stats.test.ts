import { describe, expect, it } from 'vitest'

import { analyzeProse, describeProseStats } from './prose-stats'

describe('analyzeProse', () => {
  it('数句子、平均句长、短句占比', () => {
    const text = '风很大。他走了。她没有动，只是看着河面，看了很久很久很久。'
    const stats = analyzeProse(text)
    expect(stats.sentences).toBe(3)
    expect(stats.shortShare).toBeCloseTo(2 / 3, 2)
    expect(stats.avgSentenceChars).toBeGreaterThan(5)
  })

  it('对话占比按引号内的字算', () => {
    const text = '“你来了。”他说。“嗯。”她答。' 
    const stats = analyzeProse(text)
    expect(stats.dialogueShare).toBeGreaterThan(0.3)
    expect(stats.dialogueShare).toBeLessThan(1)
  })

  it('问句和感叹句分开数', () => {
    const stats = analyzeProse('你去不去？他走了！真的吗？')
    expect(stats.questionShare).toBeCloseTo(2 / 3, 2)
    expect(stats.exclaimShare).toBeCloseTo(1 / 3, 2)
  })

  it('逗号密度反映口语化程度', () => {
    const tight = analyzeProse('他走了。她没说话。')
    const loose = analyzeProse('他走了，她没说话，风还没停。')
    expect(loose.commasPerSentence).toBeGreaterThan(tight.commasPerSentence)
  })

  it('空文本和没有标点的长句都不炸', () => {
    expect(analyzeProse('').sentences).toBe(0)
    const one = analyzeProse('这是一句没有标点的文字'.repeat(5))
    expect(one.sentences).toBe(1)
    expect(one.longShare).toBe(1)
  })

  it('给人看的几行一定带数字', () => {
    const lines = describeProseStats(analyzeProse('风很大。他走了。'))
    expect(lines.length).toBeGreaterThan(3)
    expect(lines[0]).toContain('2 句')
    expect(describeProseStats(analyzeProse(''))).toEqual([])
  })
})
