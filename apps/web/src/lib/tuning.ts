export type StyleStrength = 'light' | 'normal' | 'strong'
export type ColloquialLevel = 'written' | 'neutral' | 'spoken'
export type DetailLevel = 'brief' | 'standard' | 'rich'
export type TemperatureLevel = 'steady' | 'standard' | 'lively'

export interface RewriteTuning {
  styleStrength: StyleStrength
  colloquial: ColloquialLevel
  detail: DetailLevel
  temperature: TemperatureLevel
  lockTerms: boolean
  /** 初稿生成后再让模型对照原文复核、修正、收紧文风 */
  secondPass: boolean
}

export const DEFAULT_TUNING: RewriteTuning = {
  styleStrength: 'normal',
  colloquial: 'neutral',
  detail: 'standard',
  temperature: 'standard',
  lockTerms: false,
  secondPass: false,
}

export const LEVEL_LABELS = {
  styleStrength: { light: '轻', normal: '中', strong: '强' },
  colloquial: { written: '书面', neutral: '中性', spoken: '口语' },
  detail: { brief: '概括', standard: '标准', rich: '详尽' },
  temperature: { steady: '稳', standard: '标准', lively: '活' },
} as const

export const LEVEL_OPTIONS = {
  styleStrength: [
    { id: 'light', label: '轻' },
    { id: 'normal', label: '中' },
    { id: 'strong', label: '强' },
  ],
  colloquial: [
    { id: 'written', label: '书面' },
    { id: 'neutral', label: '中性' },
    { id: 'spoken', label: '口语' },
  ],
  detail: [
    { id: 'brief', label: '概括' },
    { id: 'standard', label: '标准' },
    { id: 'rich', label: '详尽' },
  ],
  temperature: [
    { id: 'steady', label: '稳' },
    { id: 'standard', label: '标准' },
    { id: 'lively', label: '活' },
  ],
} as const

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

function isTuning(value: unknown): value is RewriteTuning {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    typeof record['styleStrength'] === 'string' &&
    record['styleStrength'] in LEVEL_LABELS.styleStrength &&
    typeof record['colloquial'] === 'string' &&
    record['colloquial'] in LEVEL_LABELS.colloquial &&
    typeof record['detail'] === 'string' &&
    record['detail'] in LEVEL_LABELS.detail &&
    typeof record['temperature'] === 'string' &&
    record['temperature'] in LEVEL_LABELS.temperature &&
    typeof record['lockTerms'] === 'boolean' &&
    // 老结果没有 secondPass 字段，按 false 兼容，别让整行设置突然消失
    (typeof record['secondPass'] === 'boolean' || record['secondPass'] === undefined)
  )
}

/**
 * 一行人话，用在结果卡上；全默认返回空串。
 * 老结果里 tuning 是数字（百分比时代），认不出来就当没有，别显示 undefined。
 */
export function tuningSummary(value: unknown): string {
  if (!isTuning(value) || isNeutralTuning(value)) return ''
  const parts: string[] = []
  if (value.styleStrength !== 'normal') parts.push(`强度·${LEVEL_LABELS.styleStrength[value.styleStrength]}`)
  if (value.colloquial !== 'neutral') parts.push(`口语·${LEVEL_LABELS.colloquial[value.colloquial]}`)
  if (value.detail !== 'standard') parts.push(`细节·${LEVEL_LABELS.detail[value.detail]}`)
  if (value.temperature !== 'standard') parts.push(`温度·${LEVEL_LABELS.temperature[value.temperature]}`)
  if (value.lockTerms) parts.push('术语锁定')
  if (value.secondPass === true) parts.push('二次复核')
  return parts.join(' · ')
}
