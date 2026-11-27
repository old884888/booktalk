import { AppError } from '../../errors'
import type { StyleCard } from '../../style/types'
import type { ProseStats } from '../../style/prose-stats'
import { describeProseStats } from '../../style/prose-stats'
import type { PromptBundle } from './try-on'

/** 草稿就是没有 id 的风格卡：写进库那一刻才成为正式卡 */
export type StyleDraft = Omit<StyleCard, 'id'>

const BRIEF_TEMPERATURE = 0.8
const DISTILL_TEMPERATURE = 0.4
const DRAFT_MAX_TOKENS = 1_500

const CARD_SHAPE =
  '{"name":"...","tagline":"...","description":"...","voice":"...","diction":"...","techniques":["..."],"avoid":["..."],"samples":["..."],"recommendedMode":"L1 | L2 | L3"}'

const RULES = [
  '1. 只输出一个 JSON 对象：不要 markdown 代码块、不要注释、不要前后解释。',
  '2. 全部用中文；不写作者名、书名、真实人物名，也不写"模仿某某"。',
  '3. name ≤ 12 字，不要和常见风格卡重名；tagline ≤ 20 字。',
  '4. description ≤ 120 字：给用户看的两三句。',
  '5. voice ≤ 120 字：谁在讲、什么姿态、允许什么。',
  '6. diction ≤ 120 字：句子长短、用词偏好、句法。',
  '7. techniques 3~6 条，每条 ≤ 40 字，必须能落地（如"先给结果再交代来路"），不要空话。',
  '8. avoid 1~4 条，写清禁止的腔调。',
  '9. samples 2~3 条，每条 ≤ 60 字，用你自己的话写，不要摘抄原文。',
  '10. recommendedMode 只能是 L1 / L2 / L3。',
]

export interface StyleBriefPromptInput {
  /** 用户的一句或几句描述，例如"像茶馆里说书的人，句子短，爱插话" */
  brief: string
}

export interface StyleDistillPromptInput {
  /** 从书里抽的片段，只用于分析写法；多段时用「【片段 N · 第 X 章 标题】」隔开 */
  excerpt: string
  /** 先前算好的写法体检；给了就写进提示词，逼模型按数字下判断 */
  stats?: ProseStats | undefined
}

/** 从一句描述起草一张风格卡 */
export function buildStyleBriefPrompt(input: StyleBriefPromptInput): PromptBundle {
  const system = [
    '你是风格卡设计师。风格卡用来指导中文改写，不是书评，也不是人物设定。',
    '根据用户的描述，写一张「可执行」的风格卡：讲清谁在讲、怎么用词、用什么手法，少堆形容词。',
    '',
    '【输出格式】',
    CARD_SHAPE,
    '',
    '【硬性要求】',
    ...RULES,
  ].join('\n')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: `【想要的风格】\n${input.brief.trim()}` },
    ],
    temperature: BRIEF_TEMPERATURE,
    maxTokens: DRAFT_MAX_TOKENS,
  }
}

/**
 * 从书里的文字反推风格卡：只学「怎么写」，不抄内容、不点名作者。
 *
 * 2026-11-27 v2：
 * - 片段从"开头 6000 字"改成"分布在不同位置的几段"（开头几千字经常是推荐序/目录，
 *   学到的是别人夸这本书的腔调，不是作者本人的写法）；
 * - 先给一份机械统计（句长、对话占比、逗号密度），要求模型的判断和数字对得上；
 * - techniques 必须写成"规则 + 怎么做"，不许只丢形容词。
 */
export function buildStyleDistillPrompt(input: StyleDistillPromptInput): PromptBundle {
  const statsLines = input.stats === undefined ? [] : describeProseStats(input.stats)
  const system = [
    '你是文体分析师。下面是一本书里几段不相邻的正文，用户只拿它来分析写法。',
    '读它，写一张能指导「中文改写」的风格卡：叙述姿态、句子长短、用词习惯、节奏、常见手法。',
    '不要总结情节，不要评价好坏，不要复述内容。',
    ...(statsLines.length > 0
      ? ['', '【这份样本的机械统计（据此判断，不要凭感觉）】', ...statsLines.map((line) => `- ${line}`)]
      : []),
    '',
    '【输出格式】',
    CARD_SHAPE,
    '',
    '【硬性要求】',
    ...RULES,
    '11. techniques 必须写成「规则 —— 怎么做」，两边都要有。例如"句子多在 15 字内 —— 长句拆成两三个短句，用逗号断开"。只写"简洁有力""画面感强"这类形容词算不合格。',
    '12. diction 要和上面的统计对得上：统计说短句多、逗号密，就不能写"多用长句"；数字对不上的卡，改的时候没人敢用。',
    '13. samples 是「用这种写法新写的句子」，不是原文摘录；不许和样本里任何连续 10 个字重合。',
    '14. 不要写书名、作者名、人物名、章节名，也不要写"模仿某某"。',
  ].join('\n')

  const user = `【片段】\n${input.excerpt.trim()}`

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    temperature: DISTILL_TEMPERATURE,
    maxTokens: DRAFT_MAX_TOKENS,
  }
}

const TEXT_LIMITS = { name: 30, tagline: 60, description: 400, voice: 400, diction: 400 } as const
const LIST_LIMITS = { techniques: 12, avoid: 12, samples: 8 } as const
const ITEM_LIMITS = { techniques: 200, avoid: 200, samples: 400 } as const

/**
 * 把模型返回的文本解析成草稿。
 * 容错只做两件事：剥掉代码块/前后废话，超长字段截断；缺必填字段直接报错，
 * 让用户换个模型重来——半张卡比没有卡更难改。
 */
export function parseStyleDraft(raw: string): StyleDraft {
  const data = readObject(raw)
  return {
    name: readText(data, 'name', '名称', TEXT_LIMITS.name),
    tagline: readText(data, 'tagline', '一句话', TEXT_LIMITS.tagline),
    description: readText(data, 'description', '说明', TEXT_LIMITS.description),
    voice: readText(data, 'voice', '声腔', TEXT_LIMITS.voice),
    diction: readText(data, 'diction', '用词', TEXT_LIMITS.diction),
    techniques: readList(data, 'techniques', '手法', LIST_LIMITS.techniques, ITEM_LIMITS.techniques, 1),
    avoid: readList(data, 'avoid', '禁用腔调', LIST_LIMITS.avoid, ITEM_LIMITS.avoid, 0),
    samples: readList(data, 'samples', '样例', LIST_LIMITS.samples, ITEM_LIMITS.samples, 1),
    recommendedMode: readMode(data['recommendedMode']),
  }
}

function parseError(message: string): AppError {
  return new AppError('E_LLM_PARSE', `${message}，再生成一次或换个模型`, { retriable: true })
}

function stripFence(raw: string): string {
  const cleaned = raw.replace(/^\uFEFF/, '').trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned)
  const body = (fenced?.[1] ?? cleaned).trim()
  const start = body.indexOf('{')
  if (start < 0) throw parseError('模型没有返回风格卡 JSON')
  const end = body.lastIndexOf('}')
  // 有开头没结尾（被截断）就交给 JSON.parse 报错，信息更准
  return end > start ? body.slice(start, end + 1) : body.slice(start)
}

function readObject(raw: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(stripFence(raw))
  } catch (cause) {
    if (cause instanceof AppError) throw cause
    throw parseError('模型这次没给出合法 JSON')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw parseError('模型给的不是一张风格卡')
  }
  return parsed as Record<string, unknown>
}

function readText(data: Record<string, unknown>, key: keyof typeof TEXT_LIMITS, label: string, limit: number): string {
  const value = data[key]
  if (typeof value !== 'string' || value.trim() === '') throw parseError(`模型给的草稿缺少「${label}」`)
  return value.trim().slice(0, limit)
}

function readList(
  data: Record<string, unknown>,
  key: keyof typeof LIST_LIMITS,
  label: string,
  maxCount: number,
  maxLength: number,
  minCount: number,
): string[] {
  const value = data[key]
  const items = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim().slice(0, maxLength))
    : []
  const unique = [...new Set(items)].slice(0, maxCount)
  if (unique.length < minCount) throw parseError(`模型给的草稿缺少「${label}」`)
  return unique
}

function readMode(value: unknown): StyleDraft['recommendedMode'] {
  return value === 'L1' || value === 'L3' ? value : 'L2'
}

/** 判定"抄了原文"的连续字数：10 字以内算正常撞车，超过就不是巧合了 */
export const SAMPLE_COPY_CHARS = 10

/** 改写时没法执行的空话；出现在 techniques 里等于没写 */
const EMPTY_PRAISE = ['生动', '传神', '画面感', '引人入胜', '节奏明快', '简洁有力', '文笔优美', '富有张力', '感染力', '娓娓道来']

export interface StyleDraftCheckInput {
  /** 喂给模型的原片段，用来查样例有没有照抄 */
  excerpt: string
  bookTitle?: string | undefined
  author?: string | undefined
}

export interface StyleDraftCheck {
  /** 清过的草稿：照抄的样例已经摘掉 */
  draft: StyleDraft
  /** 给人看的提醒，界面上要显示，别静默吞掉 */
  warnings: string[]
}

/**
 * 草稿的机械体检（不花 token）：
 * 1. 样例和原文连续 10 字重合 → 摘掉；全被摘掉就报错，让模型重来一张；
 * 2. 卡里出现书名/作者名 → 提醒（这些会跟着卡分享出去，属于泄底）；
 * 3. techniques 里只有形容词 → 提醒（改的时候没法执行）。
 */
export function checkStyleDraft(draft: StyleDraft, input: StyleDraftCheckInput): StyleDraftCheck {
  const warnings: string[] = []
  const kept: string[] = []
  let dropped = 0
  for (const sample of draft.samples) {
    if (copiesExcerpt(sample, input.excerpt)) dropped += 1
    else kept.push(sample)
  }
  if (dropped > 0) {
    warnings.push(`摘掉了 ${dropped} 条和原文重复的样例`)
  }
  if (kept.length === 0) {
    throw parseError('模型给的样例全是原文摘抄')
  }

  const leaked = [input.bookTitle, input.author]
    .map((value) => value?.trim() ?? '')
    .filter((value) => value.length >= 3)
    .filter((value) => mentions(draft, value))
  if (leaked.length > 0) {
    warnings.push(`草稿里出现了「${leaked.join('」「')}」，保存前删掉——卡分享出去会带上它`)
  }

  const empty = draft.techniques.filter((item) => EMPTY_PRAISE.some((word) => item.includes(word)) && item.length < 24)
  if (empty.length > 0) {
    warnings.push(`有 ${empty.length} 条手法只有形容词，改的时候没法执行`)
  }

  return { draft: { ...draft, samples: kept }, warnings }
}

function mentions(draft: StyleDraft, value: string): boolean {
  const fields = [draft.name, draft.tagline, draft.description, draft.voice, draft.diction, ...draft.techniques, ...draft.avoid, ...draft.samples]
  return fields.some((field) => field.includes(value))
}

/** 样例里有没有一段连续 SAMPLE_COPY_CHARS 字在原片段里出现过 */
function copiesExcerpt(sample: string, excerpt: string): boolean {
  const source = excerpt.replace(/[\s\p{P}\p{S}]/gu, '')
  const target = sample.replace(/[\s\p{P}\p{S}]/gu, '')
  if (target.length < SAMPLE_COPY_CHARS || source.length < SAMPLE_COPY_CHARS) return false
  const windows = new Set<string>()
  for (let index = 0; index + SAMPLE_COPY_CHARS <= source.length; index += 1) {
    windows.add(source.slice(index, index + SAMPLE_COPY_CHARS))
  }
  for (let index = 0; index + SAMPLE_COPY_CHARS <= target.length; index += 1) {
    if (windows.has(target.slice(index, index + SAMPLE_COPY_CHARS))) return true
  }
  return false
}
