import type { StyleCard } from '../../style/types'
import { GLOBAL_AVOID, MODE_LABELS } from '../../style/types'
import type { RewriteMode } from '../../style/types'
import { effectiveTemperature, tuningPromptLines } from '../../style/tuning'
import type { RewriteTuning } from '../../style/tuning'
import { hasInlineMarkup } from '../../text/inline'

export type PromptRole = 'system' | 'user' | 'assistant'

/** 与 providers 的 ChatMessage 结构兼容，但定义在这里，避免 core 反向依赖 */
export interface PromptMessage {
  role: PromptRole
  content: string
}

export interface PromptBundle {
  messages: PromptMessage[]
  temperature: number
  maxTokens: number
}

export interface TryOnPromptInput {
  style: StyleCard
  original: string
  mode: RewriteMode
  /** 章节标题，帮助模型把握位置 */
  title?: string
  /** 高级设置；不传 = 和以前完全一样 */
  tuning?: RewriteTuning | undefined
}

const STYLE_TEMPERATURE = 0.8

/**
 * 试穿用的 prompt：输出**纯正文**，不用标记协议。
 * 理由：试穿只要 800~1200 字，一次成型最快；标记协议留给整章/整书（M3），
 * 那时才需要段落级对齐与漏段检测。
 */
export function buildTryOnPrompt(input: TryOnPromptInput): PromptBundle {
  const { style, original, mode } = input
  const avoid = [...GLOBAL_AVOID, ...style.avoid]
  const tuningLines = input.tuning === undefined ? [] : tuningPromptLines(input.tuning)
  const inline = hasInlineMarkup(original)

  const system = [
    '你是中文文字编辑，任务是把给定原文改写成指定文风。',
    '你不是在评论、不是在总结、也不是在续写，而是直接产出改写后的正文。',
    '',
    '【硬性要求】',
    '1. 只输出正文本身。不要写"以下是改写""希望你喜欢"之类的任何前后缀。',
    '2. 不许新增原文没有的事实、人物、情节、数字；不许改动专有名词的写法。',
    '3. 长度控制在原文的 0.85～1.3 倍之间。',
    '4. 保持原文的叙事顺序与信息完整性，允许调整句子切分与段落划分。',
    ...(inline
      ? [
          '',
          '【行内格式】',
          '原文里的 **粗体** 和 *斜体* 是排版标记；改写后保留在对应文字上，不要新增标记，也不要改变符号。',
        ]
      : []),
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
    '',
    '【文风样例（只学腔调，不要抄内容）】',
    ...style.samples.map((sample) => `- ${sample}`),
  ].join('\n')

  // 标题单独一行、原文另起一节：模型不会把标题当成正文第一句
  const user = [
    input.title ? `【本章标题】${input.title}` : '',
    '【原文】',
    original.trim(),
  ]
    .filter((line) => line !== '')
    .join('\n')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    temperature: effectiveTemperature(input.tuning, STYLE_TEMPERATURE),
    // 下限给到 4000：推理型模型会先吃掉一大截 token 在思考上，给少了正文就是空的。
    // max_tokens 只是上限，没用到的 token 不计费，所以宁大勿小。
    maxTokens: Math.min(8_000, Math.max(4_000, Math.ceil(original.length * 2))),
  }
}
