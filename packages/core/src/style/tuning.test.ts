import { describe, expect, it } from 'vitest'

import { buildChapterRewritePrompt } from '../pipeline/prompts/rewrite-chapter'
import { buildTryOnPrompt } from '../pipeline/prompts/try-on'
import { STYLE_PRESETS } from './presets'
import {
  DEFAULT_TUNING,
  effectiveTemperature,
  isNeutralTuning,
  normalizeTuning,
  rewriteTuningSchema,
  tuningEquals,
  tuningPromptLines,
} from './tuning'

const STYLE = STYLE_PRESETS[0]!
const BLOCKS = [
  { id: 'b1', text: '那年冬天冷得早，河面结了薄冰。' },
  { id: 'b2', text: '他下马的时候，天已经黑透了。' },
]

describe('RewriteTuning', () => {
  it('缺字段按默认值补齐', () => {
    expect(rewriteTuningSchema.parse({})).toEqual(DEFAULT_TUNING)
    expect(rewriteTuningSchema.parse({ styleStrength: 'strong' }).colloquial).toBe('neutral')
  })

  it('非法档位解析失败，normalize 退回默认', () => {
    expect(rewriteTuningSchema.safeParse({ styleStrength: 'extreme' }).success).toBe(false)
    expect(rewriteTuningSchema.safeParse({ temperature: '70' }).success).toBe(false)
    expect(normalizeTuning({ styleStrength: 'extreme' })).toEqual(DEFAULT_TUNING)
    // 旧版存的是数字，解析不了就整份退回默认，不崩
    expect(normalizeTuning({ styleStrength: 90, colloquial: 70 })).toEqual(DEFAULT_TUNING)
    expect(normalizeTuning(undefined)).toEqual(DEFAULT_TUNING)
  })

  it('tuningEquals 把 undefined 当默认，改过就不相等', () => {
    expect(tuningEquals(undefined, DEFAULT_TUNING)).toBe(true)
    expect(tuningEquals(DEFAULT_TUNING, { ...DEFAULT_TUNING })).toBe(true)
    expect(tuningEquals(DEFAULT_TUNING, { ...DEFAULT_TUNING, styleStrength: 'strong' })).toBe(false)
    expect(tuningEquals(undefined, { ...DEFAULT_TUNING, lockTerms: true })).toBe(false)
    expect(tuningEquals(DEFAULT_TUNING, { ...DEFAULT_TUNING, secondPass: true })).toBe(false)
    // 老结果没有 secondPass 字段，按 false 兼容
    const legacy = { ...DEFAULT_TUNING, secondPass: undefined } as unknown as typeof DEFAULT_TUNING
    expect(tuningEquals(legacy, DEFAULT_TUNING)).toBe(true)
  })

  it('全默认算中性，动任何一个都不算', () => {
    expect(isNeutralTuning(DEFAULT_TUNING)).toBe(true)
    expect(isNeutralTuning({ ...DEFAULT_TUNING, styleStrength: 'strong' })).toBe(false)
    expect(isNeutralTuning({ ...DEFAULT_TUNING, colloquial: 'spoken' })).toBe(false)
    expect(isNeutralTuning({ ...DEFAULT_TUNING, detail: 'brief' })).toBe(false)
    expect(isNeutralTuning({ ...DEFAULT_TUNING, temperature: 'lively' })).toBe(false)
    expect(isNeutralTuning({ ...DEFAULT_TUNING, lockTerms: true })).toBe(false)
    expect(isNeutralTuning({ ...DEFAULT_TUNING, secondPass: true })).toBe(false)
  })

  it('全默认不追加任何提示词', () => {
    expect(tuningPromptLines(DEFAULT_TUNING)).toEqual([])
  })

  it('每个非默认档写一条，措辞按档位', () => {
    const light = tuningPromptLines({ ...DEFAULT_TUNING, styleStrength: 'light' })
    expect(light[0]).toContain('只做点缀')
    const strong = tuningPromptLines({ ...DEFAULT_TUNING, styleStrength: 'strong' })
    expect(strong[0]).toContain('句法与节奏')
    expect(tuningPromptLines({ ...DEFAULT_TUNING, colloquial: 'spoken' })[0]).toContain('像在说话')
    expect(tuningPromptLines({ ...DEFAULT_TUNING, colloquial: 'written' })[0]).toContain('书面')
    expect(tuningPromptLines({ ...DEFAULT_TUNING, detail: 'brief' })[0]).toContain('压缩次要描写')
    expect(tuningPromptLines({ ...DEFAULT_TUNING, detail: 'rich' })[0]).toContain('不许新增')
    expect(tuningPromptLines({ ...DEFAULT_TUNING, lockTerms: true })[0]).toContain('术语锁定')
  })

  it('温度：标准跟随默认，稳 0.5，活 1.0', () => {
    expect(effectiveTemperature(undefined, 0.75)).toBe(0.75)
    expect(effectiveTemperature(DEFAULT_TUNING, 0.75)).toBe(0.75)
    expect(effectiveTemperature({ ...DEFAULT_TUNING, temperature: 'steady' }, 0.75)).toBe(0.5)
    expect(effectiveTemperature({ ...DEFAULT_TUNING, temperature: 'lively' }, 0.75)).toBe(1)
  })
})

describe('提示词里的改写强度', () => {
  const base = { style: STYLE, mode: 'L2' as const, title: '第一章', blocks: BLOCKS }

  it('默认档与不传参数逐字一致（不改变现有行为）', () => {
    const plain = buildChapterRewritePrompt(base)
    const tuned = buildChapterRewritePrompt({ ...base, tuning: DEFAULT_TUNING })
    expect(tuned.messages.map((message) => message.content)).toEqual(plain.messages.map((message) => message.content))
    // 二次复核是编排层的事，不能偷偷改首轮提示词
    const second = buildChapterRewritePrompt({ ...base, tuning: { ...DEFAULT_TUNING, secondPass: true } })
    expect(second.messages.map((message) => message.content)).toEqual(plain.messages.map((message) => message.content))
    expect(tuned.temperature).toBe(plain.temperature)
  })

  it('调了档位才多出【改写强度】一节', () => {
    const tuned = buildChapterRewritePrompt({
      ...base,
      tuning: { ...DEFAULT_TUNING, styleStrength: 'strong', lockTerms: true },
    })
    const system = tuned.messages[0]?.content ?? ''
    expect(system).toContain('【改写强度】')
    expect(system).toContain('风格强度·强')
    expect(system).toContain('术语锁定')
  })

  it('试看提示词同一套规则', () => {
    const plain = buildTryOnPrompt({ style: STYLE, original: '原文一段。', mode: 'L2' })
    const tuned = buildTryOnPrompt({ style: STYLE, original: '原文一段。', mode: 'L2', tuning: DEFAULT_TUNING })
    expect(tuned.messages[0]?.content).toBe(plain.messages[0]?.content)
    expect(tuned.temperature).toBe(plain.temperature)

    const spoken = buildTryOnPrompt({
      style: STYLE,
      original: '原文一段。',
      mode: 'L2',
      tuning: { ...DEFAULT_TUNING, colloquial: 'spoken' },
    })
    expect(spoken.messages[0]?.content).toContain('口语化·口语')
  })
})
