import { describe, expect, it } from 'vitest'

import { analyzeProse } from '../../style/prose-stats'
import { buildStyleBriefPrompt, buildStyleDistillPrompt, checkStyleDraft, parseStyleDraft } from './style-draft'

const VALID = {
  name: '冷幽默',
  tagline: '一本正经地说离谱事',
  description: '适合把糟心事讲成冷段子，句子短，结论反常识。',
  voice: '冷静的旁观者，不煽情，偶尔补一句不痛不痒的吐槽。',
  diction: '短句、口头语、数字具体；避免形容词堆砌。',
  techniques: ['先用平铺直叙铺三句，第四句丢反转', '关键处用一句短评收束'],
  avoid: ['抒情长句', '感叹号'],
  samples: ['他说不疼。后来他再也没提过那只手。'],
  recommendedMode: 'L2',
}

describe('parseStyleDraft', () => {
  it('解析标准 JSON', () => {
    const draft = parseStyleDraft(JSON.stringify(VALID))
    expect(draft.name).toBe('冷幽默')
    expect(draft.techniques).toHaveLength(2)
    expect(draft.recommendedMode).toBe('L2')
  })

  it('容忍 markdown 代码块和前后废话', () => {
    const raw = `好的，这是草稿：\n\`\`\`json\n${JSON.stringify(VALID, null, 2)}\n\`\`\`\n希望有用。`
    expect(parseStyleDraft(raw).name).toBe('冷幽默')
  })

  it('缺名称时明确报错', () => {
    expect(() => parseStyleDraft(JSON.stringify({ ...VALID, name: '  ' }))).toThrowError(/缺少「名称」/)
  })

  it('没有手法时报错，而不是给一张空卡', () => {
    expect(() => parseStyleDraft(JSON.stringify({ ...VALID, techniques: [] }))).toThrowError(/缺少「手法」/)
  })

  it('超长字段截断、条目去重并限额', () => {
    const draft = parseStyleDraft(
      JSON.stringify({
        ...VALID,
        name: '长'.repeat(50),
        techniques: [...Array.from({ length: 20 }, (_, index) => `手法 ${index}`), '手法 0'],
      }),
    )
    expect(draft.name).toHaveLength(30)
    expect(draft.techniques).toHaveLength(12)
    expect(new Set(draft.techniques).size).toBe(12)
  })

  it('档位不合法时退回 L2', () => {
    expect(parseStyleDraft(JSON.stringify({ ...VALID, recommendedMode: 'L4' })).recommendedMode).toBe('L2')
    expect(parseStyleDraft(JSON.stringify({ ...VALID, recommendedMode: 'L3' })).recommendedMode).toBe('L3')
  })

  it('完全不是 JSON 时报可读的错', () => {
    expect(() => parseStyleDraft('抱歉，我无法完成这个请求。')).toThrowError(/没有返回风格卡 JSON/)
    expect(() => parseStyleDraft('{"name":')).toThrowError(/没给出合法 JSON/)
  })

  it('avoid 可以缺省', () => {
    expect(parseStyleDraft(JSON.stringify({ ...VALID, avoid: undefined })).avoid).toEqual([])
  })
})

describe('风格卡 prompt', () => {
  it('从描述起草：带上用户描述和字段约束', () => {
    const bundle = buildStyleBriefPrompt({ brief: '像茶馆里说书的人，句子短，爱插话' })
    const system = bundle.messages[0]?.content ?? ''
    const user = bundle.messages[1]?.content ?? ''
    expect(system).toContain('recommendedMode')
    expect(system).toContain('不写作者名')
    expect(system).toContain('samples')
    expect(user).toContain('茶馆里说书')
    expect(bundle.messages).toHaveLength(2)
  })

  it('从书蒸馏：带上片段，并明确要求不摘抄', () => {
    const bundle = buildStyleDistillPrompt({ excerpt: '那年冬天冷得早，河面结了薄冰。' })
    const system = bundle.messages[0]?.content ?? ''
    const user = bundle.messages[1]?.content ?? ''
    expect(system).toContain('文体分析师')
    expect(system).toContain('不要摘抄原文')
    expect(user).toContain('河面结了薄冰')
    expect(bundle.temperature).toBeLessThan(0.8)
  })

  it('从书蒸馏：带统计时把数字写进提示词，并要求手法写成「规则 —— 怎么做」', () => {
    const excerpt = '那年冬天冷得早，河面结了薄冰。他下马时天已经黑透，问艄公还过不过河。'
    const bundle = buildStyleDistillPrompt({ excerpt, stats: analyzeProse(excerpt) })
    const system = bundle.messages[0]?.content ?? ''
    expect(system).toContain('【这份样本的机械统计')
    expect(system).toMatch(/\d+ 字、\d+ 句/)
    expect(system).toContain('规则 —— 怎么做')
    // 没给统计时不出现那一段，老调用方不受影响
    expect(buildStyleDistillPrompt({ excerpt }).messages[0]?.content).not.toContain('机械统计')
  })
})

describe('checkStyleDraft', () => {
  const EXCERPT = '那年冬天冷得早，河面结了薄冰。他下马的时候，天已经黑透了，问艄公还过不过河。'

  it('样例照抄原文：摘掉并提醒', () => {
    const draft = parseStyleDraft(
      JSON.stringify({ ...VALID, samples: ['他下马的时候，天已经黑透了。', '风停了，他把斗笠往上推了推。'] }),
    )
    const checked = checkStyleDraft(draft, { excerpt: EXCERPT })
    expect(checked.draft.samples).toHaveLength(1)
    expect(checked.warnings.some((warning) => warning.includes('原文重复'))).toBe(true)
  })

  it('样例全是抄的：直接报错，让模型重写一张', () => {
    const draft = parseStyleDraft(
      JSON.stringify({ ...VALID, samples: ['他下马的时候，天已经黑透了，问艄公还过不过河。'] }),
    )
    expect(() => checkStyleDraft(draft, { excerpt: EXCERPT })).toThrowError(/全是原文摘抄/)
  })

  it('卡里出现书名或作者名：提醒（分享出去会泄底）', () => {
    const draft = parseStyleDraft(JSON.stringify({ ...VALID, description: '学了《小岛经济学》的写法。' }))
    const checked = checkStyleDraft(draft, { excerpt: EXCERPT, bookTitle: '小岛经济学', author: '彼得·希夫' })
    expect(checked.warnings.some((warning) => warning.includes('小岛经济学'))).toBe(true)
  })

  it('手法只有形容词：提醒（改的时候没法执行）', () => {
    const draft = parseStyleDraft(JSON.stringify({ ...VALID, techniques: ['语言生动传神'] }))
    const checked = checkStyleDraft(draft, { excerpt: EXCERPT })
    expect(checked.warnings.some((warning) => warning.includes('形容词'))).toBe(true)
  })

  it('干净的卡：不产生任何提醒', () => {
    const checked = checkStyleDraft(parseStyleDraft(JSON.stringify(VALID)), { excerpt: EXCERPT })
    expect(checked.warnings).toEqual([])
    expect(checked.draft.samples).toHaveLength(1)
  })
})
