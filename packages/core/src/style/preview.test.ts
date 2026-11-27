import { describe, expect, it } from 'vitest'

import { MODE_LABELS } from './types'
import { previewSystemPrompt } from './preview'
import { findStyle } from './presets'

describe('previewSystemPrompt', () => {
  const style = findStyle('storyteller')

  it('渲染出的就是真正会发给模型的系统提示词', () => {
    expect(style).toBeDefined()
    if (!style) return
    const prompt = previewSystemPrompt(style, 'L2')

    expect(prompt).toContain(`名称：${style.name}`)
    expect(prompt).toContain(style.voice)
    expect(prompt).toContain(style.diction)
    expect(prompt).toContain(style.techniques[0] ?? '')
    expect(prompt).toContain('@@p段落id@@')
    expect(prompt).toContain(MODE_LABELS.L2)
  })

  it('档位不同，提示词里的改写要求跟着变', () => {
    if (!style) return
    const l1 = previewSystemPrompt(style, 'L1')
    const l3 = previewSystemPrompt(style, 'L3')
    expect(l1).toContain(MODE_LABELS.L1)
    expect(l3).toContain(MODE_LABELS.L3)
    expect(l1).not.toBe(l3)
  })

  it('R1/R2 预览的是整章重写提示词，不是逐段模板', () => {
    if (!style) return
    const r2 = previewSystemPrompt(style, 'R2')
    expect(r2).toContain('【可以改的】')
    expect(r2).toContain('场景顺序')
    expect(r2).not.toContain('@@p段落id@@')
    expect(previewSystemPrompt(style, 'R1')).not.toContain('场景顺序')
  })

  it('样例与禁用词都在提示词里', () => {
    if (!style) return
    const prompt = previewSystemPrompt(style, 'L2')
    for (const sample of style.samples) expect(prompt).toContain(sample)
    for (const avoid of style.avoid) expect(prompt).toContain(avoid)
    // 正文属于 user 消息，系统提示词里只该有规则
    expect(prompt).not.toContain('（这里放要改写的正文段落）')
  })
})
