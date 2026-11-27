import { describe, expect, it } from 'vitest'

import { STYLE_PRESETS, findStyle } from '../../style/presets'
import type { RewriteMode } from '../../style/types'
import { buildTryOnPrompt } from './try-on'

const SAMPLE = '却说那日天黑得早，风里带着雪。他一个人立在渡口，等了半个时辰，船没来，倒等来三条汉子。'.repeat(3)

describe('buildTryOnPrompt', () => {
  it('产出 system + user 两条消息', () => {
    const style = findStyle('storyteller')
    expect(style).toBeDefined()
    const bundle = buildTryOnPrompt({ style: style!, original: SAMPLE, mode: 'L2' })
    expect(bundle.messages).toHaveLength(2)
    expect(bundle.messages[0]?.role).toBe('system')
    expect(bundle.messages[1]?.role).toBe('user')
  })

  it('system 里带上风格名、手法、禁止项与档位', () => {
    const style = findStyle('academic')!
    const system = buildTryOnPrompt({ style, original: SAMPLE, mode: 'L3' }).messages[0]?.content ?? ''
    expect(system).toContain('学术论文')
    expect(system).toContain(style.techniques[0] ?? '')
    expect(system).toContain('禁止出现的表达')
    expect(system).toContain('重构叙事顺序')
  })

  it('user 消息里是原文全文，一字不少', () => {
    const style = findStyle('classical')!
    const user = buildTryOnPrompt({ style, original: SAMPLE, mode: 'L2' }).messages[1]?.content ?? ''
    expect(user).toContain(SAMPLE.trim())
  })

  it('带标题时把标题放进 user 消息', () => {
    const style = findStyle('storyteller')!
    const user = buildTryOnPrompt({ style, original: SAMPLE, mode: 'L2', title: '第一章 渡口' }).messages[1]?.content ?? ''
    expect(user).toContain('第一章 渡口')
  })

  it('原文有行内标记时提示保留', () => {
    const style = findStyle('storyteller')!
    const marked = buildTryOnPrompt({ style, original: '这是**重点**。', mode: 'L2' })
    const plain = buildTryOnPrompt({ style, original: SAMPLE, mode: 'L2' })
    expect(marked.messages[0]?.content).toContain('【行内格式】')
    expect(plain.messages[0]?.content).not.toContain('【行内格式】')
  })

  it('maxTokens 随原文长度增长但有上下限', () => {
    const style = findStyle('storyteller')!
    const short = buildTryOnPrompt({ style, original: '很短', mode: 'L1' }).maxTokens
    const long = buildTryOnPrompt({ style, original: SAMPLE.repeat(50), mode: 'L1' }).maxTokens
    expect(short).toBeGreaterThanOrEqual(4_000)
    expect(long).toBeLessThanOrEqual(8_000)
    expect(long).toBeGreaterThanOrEqual(short)
  })

  it('四种预设、三个档位都能生成 prompt', () => {
    const modes: RewriteMode[] = ['L1', 'L2', 'L3']
    for (const style of STYLE_PRESETS) {
      for (const mode of modes) {
        const bundle = buildTryOnPrompt({ style, original: SAMPLE, mode })
        expect(bundle.messages[0]?.content.length).toBeGreaterThan(200)
        expect(bundle.temperature).toBeGreaterThan(0.5)
      }
    }
  })
})
