import { describe, expect, it } from 'vitest'

import { EMPTY_ANCHOR_REPORT } from './anchors-check'
import { verifyChapterRewrite } from './verify'

const EXPECTED = [
  { id: '0-1', text: '第一段原文，十个字左右。' },
  { id: '0-2', text: '第二段原文，也是十个字。' },
  { id: '0-3', text: '第三段原文，同样十个字。' },
]

function marked(parts: Array<{ id: string; text: string }>): string {
  return parts.map((part) => `@@p${part.id}@@ ${part.text}`).join('\n\n')
}

const GOOD = marked([
  { id: '0-1', text: '第一段改好的文字，差不多长。' },
  { id: '0-2', text: '第二段改好的文字，也差不多。' },
  { id: '0-3', text: '第三段改好的文字，仍然接近。' },
])

describe('verifyChapterRewrite', () => {
  it('完全对齐时通过，并算出长度比', () => {
    const result = verifyChapterRewrite(GOOD, EXPECTED, { mode: 'L2' })
    expect(result.status).toBe('ok')
    expect(result.issues).toHaveLength(0)
    expect(result.blocks).toHaveLength(3)
    expect(result.ratio).toBeGreaterThan(0.8)
    expect(result.ratio).toBeLessThan(1.3)
  })

  it('漏段判失败', () => {
    const result = verifyChapterRewrite(marked([{ id: '0-1', text: '只改了一段，长度差不多。' }]), EXPECTED, { mode: 'L2' })
    expect(result.status).toBe('failed')
    expect(result.issues.some((issue) => issue.kind === 'missing')).toBe(true)
  })

  it('多出的段落会被丢掉，不再整章重跑', () => {
    const result = verifyChapterRewrite(`${GOOD}\n\n@@p0-9@@ 模型自己加的。`, EXPECTED, { mode: 'L2' })
    expect(result.status).toBe('ok')
    expect(result.blocks).toHaveLength(3)
    expect(result.issues.some((issue) => issue.kind === 'extra')).toBe(false)
  })

  it('顺序错乱会自动排回原文顺序', () => {
    const swapped = marked([
      { id: '0-2', text: '第二段改写之后的文字，长度也差不多。' },
      { id: '0-1', text: '第一段改写之后的文字，长度差不多。' },
      { id: '0-3', text: '第三段改写之后的文字，长度仍然接近。' },
    ])
    const result = verifyChapterRewrite(swapped, EXPECTED, { mode: 'L2' })
    expect(result.status).not.toBe('failed')
    expect(result.blocks.map((block) => block.id)).toEqual(['0-1', '0-2', '0-3'])
  })

  it('重复 id 保留第一次出现的内容', () => {
    const duplicated = `${marked([
      { id: '0-1', text: '第一段改写之后的文字，长度差不多。' },
      { id: '0-2', text: '第二段改写之后的文字，长度也差不多。' },
    ])}\n\n@@p0-2@@ 重复写了一遍\n\n@@p0-3@@ 第三段改写之后的文字，长度仍然接近。`
    const result = verifyChapterRewrite(duplicated, EXPECTED, { mode: 'L2' })
    expect(result.status).not.toBe('failed')
    expect(result.blocks.map((block) => block.id)).toEqual(['0-1', '0-2', '0-3'])
    expect(result.blocks[1]?.text).toBe('第二段改写之后的文字，长度也差不多。')
  })

  it('没按协议输出（找不到标记）判失败，并说明原因', () => {
    const result = verifyChapterRewrite('这是模型直接写的一段话，没有标记。', EXPECTED, { mode: 'L2' })
    expect(result.status).toBe('failed')
    expect(result.issues[0]?.detail).toContain('标记')
    expect(result.anchors).toEqual(EMPTY_ANCHOR_REPORT)
  })

  it('数字和日期被删只进锚点报告，不改变校验状态', () => {
    const expected = [
      { id: '0-1', text: '他借了 300 元，约定 1998 年还清。' },
      { id: '0-2', text: '这一段的长度和原文差不多，用来让整体比例落在窗口里。' },
    ]
    const raw = marked([
      { id: '0-1', text: '他借了一笔钱，约定很久以后还清。' },
      { id: '0-2', text: '这段话写得不长不短，正好把全篇的字数比例压在允许的区间之内。' },
    ])
    const result = verifyChapterRewrite(raw, expected, { mode: 'L2' })
    expect(result.status).toBe('ok')
    expect(result.issues).toHaveLength(0)
    expect(result.anchors.checked).toBeGreaterThan(0)
    expect(result.anchors.findings.some((finding) => finding.kind === 'number' && finding.side === 'missing')).toBe(true)
    expect(result.anchors.findings.some((finding) => finding.kind === 'date' && finding.side === 'missing')).toBe(true)
  })

  it('太短只是待复核，不算结构性失败', () => {
    const short = marked([
      { id: '0-1', text: '短。' },
      { id: '0-2', text: '很短。' },
      { id: '0-3', text: '也非常短。' },
    ])
    // 这几段样例本身只有几十个字，默认不判长度；这里显式调到 1 字来验窗口逻辑
    const result = verifyChapterRewrite(short, EXPECTED, { mode: 'L2', minChars: 1 })
    expect(result.status).toBe('needs_review')
    expect(result.issues.some((issue) => issue.kind === 'tooShort')).toBe(true)
  })

  it('几十个字的小章节不判长度上限，扩开写不算问题', () => {
    const expanded = marked([
      { id: '0-1', text: '第一段改出来的文字比原文长了不少，多说了半句交代。' },
      { id: '0-2', text: '第二段也是，把原文那半句话铺开讲清楚，读着更顺。' },
      { id: '0-3', text: '第三段同样铺开了一点，但事情还是原来那件事。' },
    ])
    const result = verifyChapterRewrite(expanded, EXPECTED, { mode: 'L2' })
    expect(result.ratio).toBeGreaterThan(1.3)
    expect(result.status).toBe('ok')
  })

  it('小章节塌成摘要仍然要提示', () => {
    const collapsed = marked([
      { id: '0-1', text: '短。' },
      { id: '0-2', text: '短。' },
      { id: '0-3', text: '短。' },
    ])
    const result = verifyChapterRewrite(collapsed, EXPECTED, { mode: 'L2' })
    expect(result.status).toBe('needs_review')
    expect(result.issues.some((issue) => issue.kind === 'tooShort')).toBe(true)
  })

  it('太长也是待复核', () => {
    const long = marked([
      { id: '0-1', text: '第一段'.repeat(40) },
      { id: '0-2', text: '第二段'.repeat(40) },
      { id: '0-3', text: '第三段'.repeat(40) },
    ])
    const result = verifyChapterRewrite(long, EXPECTED, { mode: 'L2', minChars: 1 })
    expect(result.status).toBe('needs_review')
    expect(result.issues.some((issue) => issue.kind === 'tooLong')).toBe(true)
  })

  it('L1 的长度窗口更严', () => {
    const short = marked([
      { id: '0-1', text: '短一些。' },
      { id: '0-2', text: '更短一些。' },
      { id: '0-3', text: '还是很短。' },
    ])
    expect(verifyChapterRewrite(short, EXPECTED, { mode: 'L1', minChars: 1 }).status).toBe('needs_review')
  })

  it('原样抄一遍：判「太浅」但不算失败，让用户看见', () => {
    const chapter = [
      { id: '0-1', text: '第一段原文，讲的是渡口上那场风雪，还有三条汉子。' },
      { id: '0-2', text: '第二段原文，讲的是他按住刀柄，看着河面上的薄冰。' },
      { id: '0-3', text: '第三段原文，讲的是为首那人抱拳说话，语气不太客气。' },
    ]
    const copied = marked(chapter)
    const result = verifyChapterRewrite(copied, chapter, { mode: 'L2' })
    expect(result.status).toBe('needs_review')
    expect(result.issues.some((issue) => issue.kind === 'tooSimilar')).toBe(true)
    expect(result.blocks).toHaveLength(3)
  })

  it('润色（L1）不拿"像不像原文"去卡它', () => {
    const chapter = [
      { id: '0-1', text: '第一段原文，讲的是渡口上那场风雪，还有三条汉子。' },
      { id: '0-2', text: '第二段原文，讲的是他按住刀柄，看着河面上的薄冰。' },
      { id: '0-3', text: '第三段原文，讲的是为首那人抱拳说话，语气不太客气。' },
    ]
    const result = verifyChapterRewrite(marked(chapter), chapter, { mode: 'L1' })
    expect(result.issues.some((issue) => issue.kind === 'tooSimilar')).toBe(false)
  })
})
