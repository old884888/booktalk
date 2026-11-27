import { z } from 'zod'

/**
 * 改写强度：用户在「高级」里选的三档块。
 * 关键约定：默认档 = 不干扰 —— 不追加任何提示词，温度也沿用各 pass 原本的值，
 * 所以「没动过」和「这个功能不存在」的输出必须一模一样。
 */
export const STYLE_STRENGTH_LEVELS = ['light', 'normal', 'strong'] as const
export const COLLOQUIAL_LEVELS = ['written', 'neutral', 'spoken'] as const
export const DETAIL_LEVELS = ['brief', 'standard', 'rich'] as const
export const TEMPERATURE_LEVELS = ['steady', 'standard', 'lively'] as const

export const rewriteTuningSchema = z.object({
  /** 风格强度：轻 / 中 / 强 */
  styleStrength: z.enum(STYLE_STRENGTH_LEVELS).default('normal'),
  /** 口语化：书面 / 中性 / 口语 */
  colloquial: z.enum(COLLOQUIAL_LEVELS).default('neutral'),
  /** 细节密度：概括 / 标准 / 详尽 */
  detail: z.enum(DETAIL_LEVELS).default('standard'),
  /** 温度：稳 / 标准（跟随各 pass 默认）/ 活 */
  temperature: z.enum(TEMPERATURE_LEVELS).default('standard'),
  /** 术语、专有名词、数字原样保留 */
  lockTerms: z.boolean().default(false),
  /** AI 二次复核：初稿生成后再对照原文检查、修正、收紧文风（多一次模型调用） */
  secondPass: z.boolean().default(false),
})

export type RewriteTuning = z.infer<typeof rewriteTuningSchema>

export const DEFAULT_TUNING: RewriteTuning = rewriteTuningSchema.parse({})

export function normalizeTuning(value: unknown): RewriteTuning {
  const parsed = rewriteTuningSchema.safeParse(value ?? {})
  return parsed.success ? parsed.data : DEFAULT_TUNING
}

/**
 * 两套高级设置是不是同一套（undefined = 默认）。
 * 用来判断“磁盘上这版结果是不是按当前设置跑的”，不同就该重跑而不是跳过。
 */
export function tuningEquals(a: RewriteTuning | undefined, b: RewriteTuning | undefined): boolean {
  const left = a ?? DEFAULT_TUNING
  const right = b ?? DEFAULT_TUNING
  return (
    left.styleStrength === right.styleStrength &&
    left.colloquial === right.colloquial &&
    left.detail === right.detail &&
    left.temperature === right.temperature &&
    left.lockTerms === right.lockTerms &&
    // 老结果没有 secondPass，按 false 兼容，别让整本书因为新增开关全部重跑
    (left.secondPass ?? false) === (right.secondPass ?? false)
  )
}

export function isNeutralTuning(tuning: RewriteTuning): boolean {
  return (
    tuning.styleStrength === DEFAULT_TUNING.styleStrength &&
    tuning.colloquial === DEFAULT_TUNING.colloquial &&
    tuning.detail === DEFAULT_TUNING.detail &&
    tuning.temperature === DEFAULT_TUNING.temperature &&
    tuning.lockTerms === DEFAULT_TUNING.lockTerms &&
    tuning.secondPass === DEFAULT_TUNING.secondPass
  )
}

/** 温度档位映射；standard 表示“用这个 pass 本来的温度” */
export function effectiveTemperature(tuning: RewriteTuning | undefined, fallback: number): number {
  if (tuning === undefined || tuning.temperature === 'standard') return fallback
  return tuning.temperature === 'lively' ? 1 : 0.5
}

const STYLE_STRENGTH_LINES: Record<(typeof STYLE_STRENGTH_LEVELS)[number], string> = {
  light: '轻：风格只做点缀，优先保留原文的用词与语序，只在明显别扭处借一点腔调。',
  normal: '',
  strong: '强：句法与节奏都按风格卡来，可以牺牲原文措辞；事实、人名、数字不能变。',
}

const COLLOQUIAL_LINES: Record<(typeof COLLOQUIAL_LEVELS)[number], string> = {
  written: '书面：少用语气词和口语省略，句式完整。',
  neutral: '',
  spoken: '口语：多用短句、语气词和停顿，读起来像在说话。',
}

const DETAIL_LINES: Record<(typeof DETAIL_LEVELS)[number], string> = {
  brief: '概括：可以压缩次要描写，只保留关键动作、数字和信息。',
  standard: '',
  rich: '详尽：尽量保留原文的具体物件、动作、数字；不许新增原文没有的细节。',
}

/** 只输出偏离默认档的那些约束；全默认时返回空数组 */
export function tuningPromptLines(tuning: RewriteTuning): string[] {
  const lines: string[] = []

  const strength = STYLE_STRENGTH_LINES[tuning.styleStrength]
  if (strength !== '') lines.push(`- 风格强度·${strength}`)

  const colloquial = COLLOQUIAL_LINES[tuning.colloquial]
  if (colloquial !== '') lines.push(`- 口语化·${colloquial}`)

  const detail = DETAIL_LINES[tuning.detail]
  if (detail !== '') lines.push(`- 细节密度·${detail}`)

  if (tuning.lockTerms) {
    lines.push('- 术语锁定：专有名词、术语、机构名、数字一律原样保留，宁可句子别扭也不换词。')
  }

  return lines
}
