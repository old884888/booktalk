import type { StyleCard, WholeMode } from '../../style/types'
import { GLOBAL_AVOID } from '../../style/types'
import type { RewriteTuning } from '../../style/tuning'
import { effectiveTemperature, tuningPromptLines } from '../../style/tuning'
import { hasInlineMarkup } from '../../text/inline'
import type { PromptBundle } from './try-on'

/** 整章重写的默认温度：R1 稳一点，R2 敢一点；高级设置可以覆盖 */
const WHOLE_TEMPERATURE: Record<WholeMode, number> = { R1: 0.8, R2: 0.9 }

/**
 * 整章重写一次最多吃多少字。
 * 模型输出普遍 8k token（约 1.2 万字），按 0.75 倍下限反推：
 * 9000 字原文至少需要 6750 字输出，留出余量；超过就明确拒绝，别让用户白花两次调用。
 */
export const WHOLE_MAX_SOURCE_CHARS = 9_000

export interface WholeChapterPromptInput {
  style: StyleCard
  mode: WholeMode
  title: string
  /** 整章正文：段落之间空行 */
  text: string
  tuning?: RewriteTuning | undefined
  /** 长章分块：告诉模型这是第几块、上一块写到哪，别补后面的情节 */
  segment?: WholeSegment | undefined
  /** 上一版被判"改得太浅"，重来时把要求写死 */
  deepen?: boolean | undefined
}

export interface WholeSegment {
  index: number
  total: number
  /** 上一块的结尾（已经是目标文风），只用来接话，不许重复 */
  previousTail?: string | undefined
}

/** 两个等级的差别只在「可以改的」这一段：R2 允许重排场景 */
const FLEXIBILITY: Record<WholeMode, readonly string[]> = {
  R1: [
    '- 句子长短、段落划分（合并或拆分）、叙述节奏。',
    '- 过渡句、环境与动作描写：只能基于原文已有信息展开，不许凭空加细节。',
  ],
  R2: [
    '- 句子长短、段落划分（合并或拆分）、叙述节奏。',
    '- 场景顺序：可以倒叙、并场景、把同一场景的多段合并；但每个事件都要在，读者要能还原时间线。',
    '- 过渡句、环境与动作描写：只能基于原文已有信息展开，不许凭空加细节。',
  ],
}

/**
 * 结构上必须做到的事。R2 的"可以倒叙"以前是许可，模型于是一律不动——
 * 现在改成硬要求：至少动一处，否则就不叫重构。
 */
const STRUCTURE: Record<WholeMode, readonly string[]> = {
  R1: [
    '- 段落边界要重划：不许和原文一段对一段，原文的长段可以拆、几个短段可以并，段首句必须重写。',
  ],
  R2: [
    '- 必须真的重构，至少做一处结构性改动：把后文的事件提前交代、把同一场景的几段并成一段、或换一个叙述入口（从人物、从一句狠话、从结局倒推）。只换词不算重构。',
  ],
}

/**
 * 改写深度的硬要求。以前提示词只说"按目标文风整体重写"，
 * 模型的实际交法是：给每段套一句"话说"，正文原样抄一遍——实测 69% 的 12 字片段和原文一样。
 * 现在把这些话写成可核对的条目，并在校验里用 rewrite-depth 机械比对。
 */
const DEPTH_RULES: readonly string[] = [
  '- 这是重写，不是同义替换：不许连续 12 个字照抄原文（人名、地名、数字、引号里的原话除外）。',
  '- 每一句都要重新造句：换句式、换语序、换动词；只把"很"改成"非常"不算改。',
  '- 不许给每段都加同一个开头词或口头禅（"话说""且说""列位看官"这类，全章最多两三次，也可以一次不用）。',
]

/** 被判定"太浅"后的第二次：不给模糊要求，直接点名哪儿要换 */
const DEEPEN_RULES: readonly string[] = [
  '- 换一套句子的骨架：长句拆短、短句并长，第一句不许和原文第一句同一个结构。',
  '- 换一个叙述入口：从一个人物的动作、一句对话、或一个结果写起，不要顺着原文的第一段起笔。',
  '- 原文里"他说……""他心里想……"这类转述，改成动作、神态或场面带出来。',
  '- 专名、数字、事件不变，其余全部重写；还照抄就算没干活。',
]

/**
 * 整章重写：不要求逐段对齐，输出纯正文。
 * 提示词用【】分节当"前缀"，模型对分节标题的遵从度比散文说明高；
 * 结尾再加一段自检清单，压掉一部分漏事件。
 */
export function buildWholeChapterPrompt(input: WholeChapterPromptInput): PromptBundle {
  const { style, mode, title, text } = input
  const tuningLines = input.tuning === undefined ? [] : tuningPromptLines(input.tuning)
  const avoid = [...GLOBAL_AVOID, ...style.avoid]
  const inline = hasInlineMarkup(text)

  const system = [
    '你是中文小说编辑。把这一章按目标文风整体重写，产出可以直接读的一章正文。',
    '',
    '【输出格式】',
    '- 只输出正文，段落之间空一行。',
    '- 不要章标题、不要“第X章”、不要任何解释或总结。',
    '- 不要使用 @@p 这类段落标记。',
    ...(inline
      ? [
          '',
          '【行内格式】',
          '原文里的 **粗体** 和 *斜体* 是排版标记；改写后保留在对应文字上，不要新增标记，也不要改变符号。',
        ]
      : []),
    '',
    '【不许改的】',
    '- 事实、人物、人物关系、时间线，以及事件是否发生。',
    '- 数字、地名、人名、专有名词的写法。',
    '- 不新增情节、人物或对话信息，不删掉任何关键事件。',
    '',
    '【可以改的】',
    ...FLEXIBILITY[mode],
    '',
    '【结构要求】',
    ...STRUCTURE[mode],
    '',
    '【改写深度】',
    ...DEPTH_RULES,
    '',
    '【长度】原文的 0.75～1.25 倍。重构不等于压缩：不许写成梗概，也不许为了凑字数注水。',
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
    ...(tuningLines.length > 0 ? ['', '【改写强度】', ...tuningLines] : []),
    ...(input.segment
      ? [
          '',
          '【本章分段】',
          `这是本章第 ${input.segment.index}/${input.segment.total} 块。只重写【原文】里给出的这一段：不要补写后面的情节，不要写总结，也不要写「未完待续」这类话。`,
          ...(input.segment.previousTail ? ['', '【上一块结尾（接着往下写，不要重复这段内容）】', input.segment.previousTail] : []),
        ]
      : []),
    ...(input.deepen === true ? ['', '【上一版太浅，这一遍按下面重来】', ...DEEPEN_RULES] : []),
    '',
    '【自检】交稿前逐条确认：关键事件都在；没有原文之外的人名、地名、数字；没有整段照抄原文；没有哪两段用同一个开头词。',
  ].join('\n')

  const user = [`【本章标题】${title}`, '', '【原文】', text.trim()].join('\n')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    temperature: effectiveTemperature(input.tuning, WHOLE_TEMPERATURE[mode]),
    maxTokens: Math.min(16_000, Math.max(4_000, Math.ceil(text.length * 2))),
  }
}
