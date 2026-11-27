import { describe, expect, it } from 'vitest'

import { findStyle } from '../../style/presets'
import { buildChapterRewritePrompt } from './rewrite-chapter'

const BLOCKS = [
  { id: '0-1', text: '第一段原文，讲的是渡口的风雪。' },
  { id: '0-2', text: '第二段原文，讲的是那三条汉子。' },
  { id: '0-3', text: '第三段原文，讲的是他按住了刀柄。' },
]

describe('buildChapterRewritePrompt', () => {
  it('user 消息里每个段落都带自己的 id 标记', () => {
    const style = findStyle('storyteller')!
    const bundle = buildChapterRewritePrompt({ style, mode: 'L2', title: '第一章 渡口', blocks: BLOCKS })
    const user = bundle.messages[1]?.content ?? ''

    expect(user).toContain('【本章标题】第一章 渡口')
    for (const block of BLOCKS) {
      expect(user).toContain(`@@p${block.id}@@ ${block.text}`)
    }
    expect(user.match(/@@p/g)).toHaveLength(BLOCKS.length)
  })

  it('system 里写明输出协议：id 一致、不许漏、不许合并', () => {
    const style = findStyle('classical')!
    const system = buildChapterRewritePrompt({ style, mode: 'L3', title: 'x', blocks: BLOCKS }).messages[0]?.content ?? ''

    expect(system).toContain('@@p段落id@@')
    expect(system).toContain('不许漏掉任何一段')
    expect(system).toContain('古典世情')
    expect(system).toContain('禁止出现的表达')
  })

  it('maxTokens 随原文长度增长，且落在 4000~16000', () => {
    const style = findStyle('storyteller')!
    const small = buildChapterRewritePrompt({ style, mode: 'L2', title: 'x', blocks: BLOCKS })
    const huge = buildChapterRewritePrompt({
      style,
      mode: 'L2',
      title: 'x',
      blocks: [{ id: '0-1', text: '很长的段落。'.repeat(2_000) }],
    })
    expect(small.maxTokens).toBeGreaterThanOrEqual(4_000)
    expect(huge.maxTokens).toBeLessThanOrEqual(16_000)
    expect(huge.maxTokens).toBeGreaterThan(small.maxTokens)
  })

  it('原文有行内标记时加保留说明，普通原文不加', () => {
    const style = findStyle('storyteller')!
    const marked = buildChapterRewritePrompt({
      style,
      mode: 'L2',
      title: 'x',
      blocks: [{ id: '0-1', text: '这是**重点**和*斜体*。' }],
    })
    const plain = buildChapterRewritePrompt({ style, mode: 'L2', title: 'x', blocks: BLOCKS })
    expect(marked.messages[0]?.content).toContain('【行内格式】')
    expect(plain.messages[0]?.content).not.toContain('【行内格式】')
  })

  it('长章切块时带分段说明，不传时没有这一节', () => {
    const style = findStyle('storyteller')!
    const plain = buildChapterRewritePrompt({ style, mode: 'L2', title: 'x', blocks: BLOCKS })
    const chunked = buildChapterRewritePrompt({
      style,
      mode: 'L2',
      title: 'x',
      blocks: BLOCKS,
      chunk: { index: 2, total: 3 },
    })
    expect(plain.messages[0]?.content).not.toContain('【本章分段】')
    expect(chunked.messages[0]?.content).toContain('第 2/3 块')
  })

  it('温度比试穿低一点：整章要更稳', () => {
    const style = findStyle('academic')!
    const bundle = buildChapterRewritePrompt({ style, mode: 'L2', title: 'x', blocks: BLOCKS })
    expect(bundle.temperature).toBeGreaterThan(0.5)
    expect(bundle.temperature).toBeLessThan(0.8)
  })
})
