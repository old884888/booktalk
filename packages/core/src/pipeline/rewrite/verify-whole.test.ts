import { describe, expect, it } from 'vitest'

import { assembleWholeChapter, assembleChapter } from '../../export/assemble'
import type { ChapterIr } from '../../ir/types'
import { buildWholeChapterPrompt } from '../prompts/whole-chapter'
import { EMPTY_ANCHOR_REPORT } from './anchors-check'
import { verifyWholeRewrite } from './verify-whole'
import { STYLE_PRESETS } from '../../style/presets'

const STYLE = STYLE_PRESETS[0]!
const SOURCE = '那年冬天冷得早，河面结了薄冰。\n\n他下马的时候，天已经黑透了，问艄公还过不过河。'

function chapter(blocks: ChapterIr['blocks']): ChapterIr {
  return {
    id: 'ch1' as ChapterIr['id'],
    idx: 0,
    title: '第一章 渡口风雪',
    level: 1,
    charCount: 100,
    blocks,
  }
}

const PARA = (id: string, text: string): ChapterIr['blocks'][number] => ({
  id: id as ChapterIr['blocks'][number]['id'],
  kind: 'para',
  text,
  srcRef: null,
})

describe('verifyWholeRewrite', () => {
  it('正常输出通过，并算长度比', () => {
    const out = '那年冬天来得早，河面结了薄冰。\n\n他下马时天已经黑透，问艄公还过不过河。'
    const result = verifyWholeRewrite(out, { title: '第一章 渡口风雪', text: SOURCE }, { mode: 'R1' })
    expect(result.status).toBe('ok')
    expect(result.ratio).toBeGreaterThan(0.8)
    expect(result.text).toContain('河面结了薄冰')
  })

  it('去掉模型重复的章标题', () => {
    const out = '第一章 渡口风雪\n\n那年冬天冷得早。\n\n他下马时天已经黑透。'
    const result = verifyWholeRewrite(out, { title: '第一章 渡口风雪', text: SOURCE }, { mode: 'R1' })
    expect(result.text.startsWith('那年冬天')).toBe(true)
  })

  it('空输出直接失败', () => {
    const result = verifyWholeRewrite('   ', { title: '第一章', text: SOURCE }, { mode: 'R2' })
    expect(result.status).toBe('failed')
    expect(result.issues[0]?.kind).toBe('empty')
    expect(result.anchors).toEqual(EMPTY_ANCHOR_REPORT)
  })

  it('数字和日期被删只进锚点报告，不改变通过状态', () => {
    const source = '1998 年冬天，他借了 300 元，说开春还。'
    const out = '那年冬天，他借了一笔钱，说开春一定还。'
    const result = verifyWholeRewrite(out, { title: '第一章', text: source }, { mode: 'R1' })
    expect(result.status).toBe('ok')
    expect(result.issues).toHaveLength(0)
    expect(result.anchors.findings.some((finding) => finding.kind === 'date' && finding.side === 'missing')).toBe(true)
    expect(result.anchors.findings.some((finding) => finding.kind === 'number' && finding.side === 'missing')).toBe(true)
  })

  it('出现 @@p 标记判失败（模型走错协议）', () => {
    const result = verifyWholeRewrite('@@p1@@ 那年冬天冷得早。', { title: '第一章', text: SOURCE }, { mode: 'R1' })
    expect(result.status).toBe('failed')
    expect(result.issues[0]?.detail).toContain('标记')
  })

  it('太短判失败，略短只是待复核', () => {
    const hard = verifyWholeRewrite('那年冬天冷。', { title: '第一章', text: SOURCE }, { mode: 'R1' })
    expect(hard.status).toBe('failed')

    const softText = '那年冬天冷得早，河面结了薄冰。\n\n他下马的时候天已经黑透。'
    const soft = verifyWholeRewrite(softText, { title: '第一章', text: SOURCE }, { mode: 'R1' })
    expect(['ok', 'needs_review']).toContain(soft.status)
  })
})

describe('整章重写 prompt', () => {
  it('R1 不允许重排场景，R2 允许', () => {
    const r1 = buildWholeChapterPrompt({ style: STYLE, mode: 'R1', title: '第一章', text: SOURCE })
    const r2 = buildWholeChapterPrompt({ style: STYLE, mode: 'R2', title: '第一章', text: SOURCE })
    const s1 = r1.messages[0]?.content ?? ''
    const s2 = r2.messages[0]?.content ?? ''
    expect(s1).toContain('整体重写')
    expect(s1).toContain('不要使用 @@p')
    expect(s1).toContain('0.75～1.25')
    expect(s1).not.toContain('倒叙')
    expect(s2).toContain('倒叙')
    expect(r2.temperature).toBeGreaterThan(r1.temperature)
  })

  it('原文有行内标记时提示保留，普通原文不提示', () => {
    const marked = buildWholeChapterPrompt({ style: STYLE, mode: 'R1', title: '第一章', text: '这是**重点**。' })
    const plain = buildWholeChapterPrompt({ style: STYLE, mode: 'R1', title: '第一章', text: SOURCE })
    expect(marked.messages[0]?.content).toContain('【行内格式】')
    expect(plain.messages[0]?.content).not.toContain('【行内格式】')
  })

  it('高级档位会追加到整章提示词', () => {
    const bundle = buildWholeChapterPrompt({
      style: STYLE,
      mode: 'R1',
      title: '第一章',
      text: SOURCE,
      tuning: {
        styleStrength: 'strong',
        colloquial: 'spoken',
        detail: 'standard',
        temperature: 'steady',
        lockTerms: true,
        secondPass: false,
      },
    })
    const system = bundle.messages[0]?.content ?? ''
    expect(system).toContain('【改写强度】')
    expect(system).toContain('口语化·口语')
    expect(bundle.temperature).toBe(0.5)
  })

  it('分块时告诉模型这是第几块、上一块写到哪', () => {
    const plain = buildWholeChapterPrompt({ style: STYLE, mode: 'R1', title: '第一章', text: SOURCE })
    expect(plain.messages[0]?.content).not.toContain('【本章分段】')

    const chunked = buildWholeChapterPrompt({
      style: STYLE,
      mode: 'R1',
      title: '第一章',
      text: SOURCE,
      segment: { index: 2, total: 3, previousTail: '上一块的结尾在这里。' },
    })
    const system = chunked.messages[0]?.content ?? ''
    expect(system).toContain('第 2/3 块')
    expect(system).toContain('【上一块结尾')
    expect(system).toContain('上一块的结尾在这里。')

    // 第一块没有「上一块」，不该出现那个标题
    const first = buildWholeChapterPrompt({
      style: STYLE,
      mode: 'R1',
      title: '第一章',
      text: SOURCE,
      segment: { index: 1, total: 3 },
    })
    expect(first.messages[0]?.content).toContain('第 1/3 块')
    expect(first.messages[0]?.content).not.toContain('【上一块结尾')
  })

  it('提示词里写死了改写深度；被判定太浅时再加一段硬要求', () => {
    const plain = buildWholeChapterPrompt({ style: STYLE, mode: 'R1', title: '第一章', text: SOURCE })
    const system = plain.messages[0]?.content ?? ''
    expect(system).toContain('【改写深度】')
    expect(system).toContain('不许连续 12 个字照抄原文')
    expect(system).toContain('不许给每段都加同一个开头词')
    expect(system).toContain('段落边界要重划')
    expect(system).not.toContain('【上一版太浅')

    const deepened = buildWholeChapterPrompt({ style: STYLE, mode: 'R2', title: '第一章', text: SOURCE, deepen: true })
    const deepSystem = deepened.messages[0]?.content ?? ''
    expect(deepSystem).toContain('【上一版太浅')
    expect(deepSystem).toContain('换一个叙述入口')
    // R2 的结构要求是"必须"，不是"可以"
    expect(deepSystem).toContain('必须真的重构')
  })

  it('原样抄一遍：判「太浅」但不算失败', () => {
    const long = Array.from(
      { length: 12 },
      (_, index) => `第${index}句话讲的是那年冬天的风雪，还有渡口上等船的那个人。`,
    ).join('\n\n')
    const result = verifyWholeRewrite(long, { title: '第一章 渡口风雪', text: long }, { mode: 'R1' })
    expect(result.status).toBe('needs_review')
    expect(result.issues.some((issue) => issue.kind === 'tooSimilar')).toBe(true)
  })
})

describe('assembleWholeChapter', () => {
  const base = chapter([PARA('p1', '第一段。'), PARA('p2', '第二段。')])

  it('按换行切段，不带原文块', () => {
    const assembled = assembleWholeChapter(base, '新第一段。\n\n新第二段。\n\n新第三段。')
    expect(assembled.whole).toBe(true)
    expect(assembled.blocks).toHaveLength(3)
    expect(assembled.blocks[0]?.kind).toBe('para')
    expect(assembled.blocks[0]?.text).toBe('新第一段。')
    expect(assembled.fallbackBlocks).toBe(0)
  })

  it('模型只写单换行时也分段，不并成一个巨型段落', () => {
    const assembled = assembleWholeChapter(base, '新第一段。\n新第二段。')
    expect(assembled.blocks).toHaveLength(2)
    expect(assembled.blocks.map((block) => block.text)).toEqual(['新第一段。', '新第二段。'])
  })

  it('默认不带走插图，并记下丢了几张', () => {
    const withImage = chapter([
      PARA('p1', '第一段。'),
      { id: 'img1' as ChapterIr['blocks'][number]['id'], kind: 'image', text: '图注', srcRef: null, asset: 'assets/0001.png' },
      PARA('p2', '第二段。'),
    ])
    const assembled = assembleWholeChapter(withImage, '新第一段。\n\n新第二段。')
    expect(assembled.droppedImages).toBe(1)
    expect(assembled.blocks.some((block) => block.kind === 'image')).toBe(false)
  })

  it('允许插回时按比例放到段落之间', () => {
    const withImage = chapter([
      PARA('p1', '第一段。'),
      { id: 'img1' as ChapterIr['blocks'][number]['id'], kind: 'image', text: '图注', srcRef: null, asset: 'assets/0001.png' },
      PARA('p2', '第二段。'),
    ])
    const assembled = assembleWholeChapter(withImage, '新第一段。\n\n新第二段。', { looseImages: true })
    expect(assembled.droppedImages).toBe(0)
    expect(assembled.blocks.filter((block) => block.kind === 'image')).toHaveLength(1)
  })

  it('普通装配不受影响', () => {
    const assembled = assembleChapter(base, { blocks: [{ id: 'p1', rewritten: '改一。' }] })
    expect(assembled.whole).toBeUndefined()
    expect(assembled.blocks[1]?.fromOriginal).toBe(true)
  })
})
