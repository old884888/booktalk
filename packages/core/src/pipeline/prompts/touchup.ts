import type { StyleCard } from '../../style/types'
import { GLOBAL_AVOID, MODE_LABELS } from '../../style/types'
import type { RewriteMode } from '../../style/types'
import { effectiveTemperature, tuningPromptLines } from '../../style/tuning'
import type { RewriteTuning } from '../../style/tuning'
import { hasInlineMarkup } from '../../text/inline'
import type { PromptBundle, PromptMessage } from './try-on'

export interface TouchupInput {
  style: StyleCard
  mode: RewriteMode
  title: string
  /** 段落 id：输出必须原样带回来，别让模型自己编 */
  blockId: string
  /** 原文段落：事实基准 */
  original: string
  /** 当前译文；空串 = 这一段还漏着，请模型补写 */
  rewritten: string
  /** 用户这一句要求，原样进提示词，不做改写 */
  instruction: string
  /** 前后段落，只给衔接用 */
  context?: { before?: string | undefined; after?: string | undefined } | undefined
  tuning?: RewriteTuning | undefined
}

const TEMPERATURE = 0.7

/**
 * 单段微调：只改一段，其他段落不许动。
 * 和 `rewrite-chapter` 的区别是「有一个人的具体要求」，所以指令优先于长度区间——
 * 「压到一半」就该真的变短，不能又被 0.85～1.3 倍那条规定顶回来。
 */
export function buildTouchupPrompt(input: TouchupInput): PromptBundle {
  const { style, mode, title, blockId, original, rewritten, instruction } = input
  const avoid = [...GLOBAL_AVOID, ...style.avoid]
  const filling = rewritten.trim() === ''
  const tuningLines = input.tuning === undefined ? [] : tuningPromptLines(input.tuning)
  const inline = hasInlineMarkup(original) || hasInlineMarkup(rewritten)
  const marker = `@@p${blockId}@@`

  const system = [
    '你是中文文字编辑，正在给一段已经改好的书稿做局部微调。',
    '你只改给你的这一段，别的段落一个字都不要动，也不要解释你改了什么。',
    '',
    '【硬性要求】',
    '1. 不许新增原文没有的事实、人物、情节、数字；不许改动专有名词的写法。',
    '2. 用户指令优先：让你压短就压短，让你换说法就换说法，别自作主张改回来。',
    '3. 除非指令另有要求，保持和当前译文相近的语气与篇幅，改完要能直接放回上下文。',
    '4. 只输出一段正文，不要标题、不要前后缀、不要「改好了：」这种开头。',
    ...(inline
      ? ['', '【行内格式】', '原文里的 **粗体** 和 *斜体* 是排版标记，保留在对应文字上，不要新增也不要改写成别的符号。']
      : []),
    '',
    '【输出格式（必须严格遵守）】',
    `只输出一行段落，以 ${marker} 开头，标记后跟改好的正文：`,
    `  ${marker} 改好的这一段`,
    '- 段落 id 必须与给你的完全一致；不要输出第二段，不要输出任何解释',
    '',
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
    '',
    '【改写档位】',
    MODE_LABELS[mode],
    ...(tuningLines.length > 0 ? ['', '【改写强度】', ...tuningLines] : []),
  ].join('\n')

  const user = [
    `【本章标题】${title}`,
    `【这一段的 id】${blockId}`,
    '',
    '【原文】',
    original,
    '',
    '【当前译文】',
    filling ? '（这一段还没有译文，请按原文补写）' : rewritten,
    ...(input.context?.before ? ['', '【前一段译文（只看衔接，不要改）】', input.context.before] : []),
    ...(input.context?.after ? ['', '【后一段译文（只看衔接，不要改）】', input.context.after] : []),
    '',
    '【用户指令】',
    instruction,
    '',
    `按 ${marker} 正文 的格式，只输出这一段。`,
  ].join('\n')

  const messages: PromptMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]

  // 单段输出：给 1.8 倍余量，但不超过 4000，免得一句「展开写」把账单拉长
  const sourceChars = Math.max(original.length, rewritten.length)
  return {
    messages,
    temperature: effectiveTemperature(input.tuning, TEMPERATURE),
    maxTokens: Math.min(4_000, Math.max(600, Math.ceil((sourceChars / 1.5) * 1.8))),
  }
}
