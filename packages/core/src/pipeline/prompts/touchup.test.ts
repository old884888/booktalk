import { describe, expect, it } from 'vitest'

import { findStyle } from '../../style/presets'
import { buildTouchupPrompt } from './touchup'

const base = {
  style: findStyle('storyteller')!,
  mode: 'L2' as const,
  title: '第一章 渡口',
  blockId: '0-2',
  original: '那三条汉子把刀横在桌上，谁也没先开口。',
  rewritten: '三条汉子把刀往桌上一横，谁都不吭声。',
  instruction: '再硬气一点，像贴吧老哥那种语气',
}

describe('buildTouchupPrompt', () => {
  it('只要求输出这一段：带自己的 id，且不许输出第二段', () => {
    const bundle = buildTouchupPrompt(base)
    const system = bundle.messages[0]?.content ?? ''
    const user = bundle.messages[1]?.content ?? ''

    expect(system).toContain('@@p0-2@@')
    expect(system).toContain('不要输出第二段')
    expect(user).toContain('【这一段的 id】0-2')
    expect(user).toContain('按 @@p0-2@@ 正文 的格式')
  })

  it('原文、当前译文、用户指令原样带进提示词', () => {
    const user = buildTouchupPrompt(base).messages[1]?.content ?? ''
    expect(user).toContain(base.original)
    expect(user).toContain(base.rewritten)
    expect(user).toContain(base.instruction)
  })

  it('空译文按「补写」处理，并提示别把它当成改稿', () => {
    const user = buildTouchupPrompt({ ...base, rewritten: '  ' }).messages[1]?.content ?? ''
    expect(user).toContain('还没有译文，请按原文补写')
    expect(user).not.toContain(base.rewritten)
  })

  it('前后段落只在传了的时候出现，并且写明不要改', () => {
    const plain = buildTouchupPrompt(base).messages[1]?.content ?? ''
    const withContext = buildTouchupPrompt({
      ...base,
      context: { before: '前一段译文。', after: '后一段译文。' },
    }).messages[1]?.content ?? ''

    expect(plain).not.toContain('前一段译文')
    expect(withContext).toContain('【前一段译文（只看衔接，不要改）】')
    expect(withContext).toContain('后一段译文。')
  })

  it('带上目标文风与禁用词，改完还是这个腔调', () => {
    const system = buildTouchupPrompt(base).messages[0]?.content ?? ''
    expect(system).toContain('【目标文风】')
    expect(system).toContain(base.style.name)
    expect(system).toContain('【禁止出现的表达】')
    expect(system).toContain('【改写档位】')
  })

  it('单段输出不给整章那么多额度：上限 4000，下限 600', () => {
    const small = buildTouchupPrompt(base)
    const huge = buildTouchupPrompt({ ...base, original: '很长的段落。'.repeat(3_000) })
    expect(small.maxTokens).toBeGreaterThanOrEqual(600)
    expect(small.maxTokens).toBeLessThanOrEqual(4_000)
    expect(huge.maxTokens).toBe(4_000)
  })

  it('行内标记在任一侧出现就提醒保留', () => {
    const marked = buildTouchupPrompt({ ...base, original: '这是**重点**的一段。' })
    const plain = buildTouchupPrompt(base)
    expect(marked.messages[0]?.content).toContain('【行内格式】')
    expect(plain.messages[0]?.content).not.toContain('【行内格式】')
  })
})
