import type { RewriteMode, StyleCard, WholeMode } from '../../style/types'
import { GLOBAL_AVOID, MODE_LABELS } from '../../style/types'
import type { RewriteTuning } from '../../style/tuning'
import { effectiveTemperature, tuningPromptLines } from '../../style/tuning'
import { hasInlineMarkup } from '../../text/inline'
import type { PromptBundle } from './try-on'

export interface SecondPassBlock {
  id: string
  text: string
}

export interface AlignedSecondPassInput {
  style: StyleCard
  mode: RewriteMode
  title: string
  original: readonly SecondPassBlock[]
  /** 初稿：带 id 的改写结果 */
  draft: readonly SecondPassBlock[]
  tuning?: RewriteTuning | undefined
  chunk?: { index: number; total: number } | undefined
}

export interface WholeSecondPassInput {
  style: StyleCard
  mode: WholeMode
  title: string
  original: string
  draft: string
  tuning?: RewriteTuning | undefined
}

const ALIGNED_TEMPERATURE = 0.35
const WHOLE_TEMPERATURE = 0.4

function styleLines(style: StyleCard, avoid: readonly string[]): string[] {
  return [
    '【目标文风】',
    `名称：${style.name}`,
    `定位：${style.tagline}`,
    `声腔：${style.voice}`,
    `用词：${style.diction}`,
    '手法：',
    ...style.techniques.map((technique) => `- ${technique}`),
    '',
    '【禁止出现的表达】',
    ...avoid.map((item) => `- ${item}`),
  ]
}

function marked(blocks: readonly SecondPassBlock[]): string {
  return blocks.map((block) => `@@p${block.id}@@ ${block.text}`).join('\n\n')
}

/**
 * 二次复核（逐段）：原文 + 初稿 → 终稿。
 * 仍然是同一套 `@@p` 协议，所以能复用第一遍的覆盖校验；不通过就保留初稿。
 */
export function buildAlignedSecondPassPrompt(input: AlignedSecondPassInput): PromptBundle {
  const { style, mode, title, original, draft } = input
  const tuningLines = input.tuning === undefined ? [] : tuningPromptLines(input.tuning)
  const inline = original.some((block) => hasInlineMarkup(block.text)) || draft.some((block) => hasInlineMarkup(block.text))
  const avoid = [...GLOBAL_AVOID, ...style.avoid]

  const system = [
    '你是中文审校编辑。下面有【原文】和【初稿】：先核对事实，再把文风收紧，最后只输出终稿。',
    '',
    '【任务】',
    '1. 以原文为准，修正初稿里的事实、数字、人名、时间线错误，把删掉或漏掉的信息补回来。',
    '2. 不新增原文没有的情节、人物、对话、细节。',
    '3. 在不偏离原意的前提下，让文字更贴近目标文风；删掉套话和生硬的连接词。',
    '',
    '【输出格式（必须严格遵守）】',
    '1. 按初稿的段落 id 逐段输出：@@p段落id@@ 终稿文字',
    '2. id 一个不少、一个不多、顺序不变；不要合并或拆分段落。',
    '3. 不要输出章名、解释、总结或前后缀。',
    ...(inline
      ? ['', '【行内格式】', '**粗体** 与 *斜体* 标记原样保留在对应文字上，不要新增或改动符号。']
      : []),
    ...(input.chunk
      ? ['', '【本章分段】', `这是本章第 ${input.chunk.index}/${input.chunk.total} 块，只复核这一块，不要补前后文。`]
      : []),
    '',
    '【改写档位】',
    MODE_LABELS[mode],
    '',
    ...styleLines(style, avoid),
    ...(tuningLines.length > 0 ? ['', '【改写强度】', ...tuningLines] : []),
  ].join('\n')

  const user = [`【本章标题】${title}`, '', '【原文】', marked(original), '', '【初稿】', marked(draft)].join('\n')
  const draftChars = draft.reduce((sum, block) => sum + block.text.length, 0)

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    temperature: effectiveTemperature(input.tuning, ALIGNED_TEMPERATURE),
    maxTokens: Math.min(16_000, Math.max(4_000, Math.ceil((draftChars / 1.5) * 1.6))),
  }
}

/**
 * 二次复核（整章）：原文 + 初稿 → 终稿。
 * 输出纯正文；R2 的初稿已经重排过，复核时不要退回原顺序。
 */
export function buildWholeSecondPassPrompt(input: WholeSecondPassInput): PromptBundle {
  const { style, mode, title, original, draft } = input
  const tuningLines = input.tuning === undefined ? [] : tuningPromptLines(input.tuning)
  const avoid = [...GLOBAL_AVOID, ...style.avoid]

  const system = [
    '你是中文审校编辑。对照【原文】复核【初稿】，修正问题后输出终稿。',
    '',
    '【任务】',
    '1. 以原文为准，修正初稿里的事实、数字、人名、时间线错误，把漏掉的关键事件补回来。',
    '2. 不新增原文没有的情节、人物、对话、细节。',
    mode === 'R2'
      ? '3. 初稿已经按 R2 做过场景重排，复核时不要退回原文顺序；但要保证读者能还原时间线。'
      : '3. 保持初稿的事件顺序与叙事视角，不要重排场景。',
    '4. 在不偏离原意的前提下，让文字更贴近目标文风；删掉套话和生硬的连接词。',
    '',
    '【输出格式】',
    '- 只输出终稿正文，段落之间空一行。',
    '- 不要章标题、不要解释或总结。',
    '- 不要使用 @@p 这类段落标记。',
    ...(hasInlineMarkup(original) || hasInlineMarkup(draft)
      ? ['- 原文里的 **粗体** / *斜体* 标记保留在对应文字上，不要新增或改动符号。']
      : []),
    '',
    '【长度】原文的 0.75～1.25 倍。',
    '',
    ...styleLines(style, avoid),
    ...(tuningLines.length > 0 ? ['', '【改写强度】', ...tuningLines] : []),
  ].join('\n')

  const user = [`【本章标题】${title}`, '', '【原文】', original.trim(), '', '【初稿】', draft.trim()].join('\n')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    temperature: effectiveTemperature(input.tuning, WHOLE_TEMPERATURE),
    maxTokens: Math.min(16_000, Math.max(4_000, Math.ceil(original.length * 2))),
  }
}
