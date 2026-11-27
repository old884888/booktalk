import { describe, expect, it } from 'vitest'

import { STYLE_PRESETS } from '../../style/presets'
import { buildAlignedSecondPassPrompt, buildWholeSecondPassPrompt } from './second-pass'

const STYLE = STYLE_PRESETS[0]!
const ORIGINAL = [
  { id: '0-1', text: '第一段原文。' },
  { id: '0-2', text: '第二段原文。' },
]

describe('buildAlignedSecondPassPrompt', () => {
  it('同时给原文和初稿，要求按 id 输出终稿', () => {
    const bundle = buildAlignedSecondPassPrompt({
      style: STYLE,
      mode: 'L2',
      title: '第一章',
      original: ORIGINAL,
      draft: [{ id: '0-1', text: '初稿一。' }, { id: '0-2', text: '初稿二。' }],
    })
    const system = bundle.messages[0]?.content ?? ''
    const user = bundle.messages[1]?.content ?? ''
    expect(system).toContain('审校编辑')
    expect(system).toContain('@@p段落id@@')
    expect(user).toContain('@@p0-1@@ 第一段原文。')
    expect(user).toContain('@@p0-1@@ 初稿一。')
  })

  it('原文含行内标记时要求保留', () => {
    const bundle = buildAlignedSecondPassPrompt({
      style: STYLE,
      mode: 'L2',
      title: '第一章',
      original: [{ id: '0-1', text: '这是**重点**。' }],
      draft: [{ id: '0-1', text: '这是**重点**的初稿。' }],
    })
    expect(bundle.messages[0]?.content).toContain('【行内格式】')
  })

  it('分段复核时带分段说明', () => {
    const bundle = buildAlignedSecondPassPrompt({
      style: STYLE,
      mode: 'L2',
      title: '第一章',
      original: ORIGINAL,
      draft: ORIGINAL,
      chunk: { index: 2, total: 3 },
    })
    expect(bundle.messages[0]?.content).toContain('第 2/3 块')
  })
})

describe('buildWholeSecondPassPrompt', () => {
  it('整章复核输出纯正文，并区分 R1/R2 的顺序约束', () => {
    const r1 = buildWholeSecondPassPrompt({ style: STYLE, mode: 'R1', title: '第一章', original: '原文。', draft: '初稿。' })
    const r2 = buildWholeSecondPassPrompt({ style: STYLE, mode: 'R2', title: '第一章', original: '原文。', draft: '初稿。' })
    expect(r1.messages[0]?.content).toContain('不要使用 @@p')
    expect(r1.messages[0]?.content).toContain('不要重排场景')
    expect(r2.messages[0]?.content).toContain('不要退回原文顺序')
    expect(r1.messages[1]?.content).toContain('【原文】')
    expect(r1.messages[1]?.content).toContain('【初稿】')
  })
})
