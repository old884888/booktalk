import type { StyleCard } from '../../style/types'
import { GLOBAL_AVOID, MODE_LABELS } from '../../style/types'
import type { RewriteMode } from '../../style/types'
import { effectiveTemperature, tuningPromptLines } from '../../style/tuning'
import type { RewriteTuning } from '../../style/tuning'
import { hasInlineMarkup } from '../../text/inline'
import type { PromptBundle, PromptMessage } from './try-on'

export interface RewriteBlockInput {
  id: string
  text: string
}

export interface RewriteChapterInput {
  style: StyleCard
  mode: RewriteMode
  title: string
  /** 需要改写的段落（标题块不传，避免模型把章名当正文改一遍） */
  blocks: readonly RewriteBlockInput[]
  /** 高级设置；不传 = 和以前完全一样 */
  tuning?: RewriteTuning | undefined
  /** 长章切块：告诉模型这是第几块，别补前后文 */
  chunk?: { index: number; total: number } | undefined
}

const TEMPERATURE = 0.75

/**
 * 每个档位"改到什么程度"。
 * 这一段是 2026-11-27 补的：L2 以前只说"重写表达与节奏"，模型理解成"加一句'话说'再照抄"，
 * 实测整章 69% 的 12 字片段和原文一模一样。润色（L1）本来就不该拆句子，所以只给 L2/L3 立法。
 */
const DEPTH_RULES: Record<RewriteMode, readonly string[]> = {
  L1: [],
  L2: [
    '- 这是改写，不是同义替换：不许连续 12 个字照抄原文（人名、地名、数字、引号里的原话除外）。',
    '- 每句话都要重新造句：换句式、换语序、换动词；只把"很"改成"非常"不算改。',
    '- 不要给每段都加同一个开头词或口头禅。原文没有"话说""且说"，就不要加。',
  ],
  L3: [
    '- 这是重述：句子可以拆、可以并、可以倒过来讲，只要事实和前后因果不变。',
    '- 不许连续 12 个字照抄原文（人名、地名、数字、引号里的原话除外）。',
    '- 不要给每段都加同一个开头词或口头禅；原文没有"话说""且说"，就不要加。',
  ],
  R1: [],
  R2: [],
}

/**
 * 整章改写：输入输出都用同一套标记协议（@@p<id>@@）。
 * 输入里带 id，模型只需要"照抄 id、换文字"，段落对齐就不靠运气了。
 */
export function buildChapterRewritePrompt(input: RewriteChapterInput): PromptBundle {
  const { style, mode, title, blocks } = input
  const avoid = [...GLOBAL_AVOID, ...style.avoid]
  const sourceChars = blocks.reduce((sum, block) => sum + block.text.length, 0)
  const tuningLines = input.tuning === undefined ? [] : tuningPromptLines(input.tuning)
  const inline = blocks.some((block) => hasInlineMarkup(block.text))

  const system = [
    '你是中文文字编辑，任务是把给定的一段书稿逐段改写成指定文风。',
    '你不是在评论、不是在总结、也不是在续写，而是直接产出改写后的段落。',
    '',
    '【硬性要求】',
    '1. 不许新增原文没有的事实、人物、情节、数字；不许改动专有名词的写法。',
    '2. 保持原文的叙事顺序与信息完整性。',
    '3. 长度控制在原文的 0.85～1.3 倍之间。',
    ...(inline
      ? [
          '',
          '【行内格式】',
          '原文里的 **粗体** 和 *斜体* 是排版标记。改写后必须保留在对应文字上；不要新增标记，也不要改写成别的符号。',
        ]
      : []),
    '',
    '【输出格式（必须严格遵守）】',
    '逐段输出，每段以标记开头，标记后跟改写后的正文：',
    '  @@p段落id@@ 改写后的段落',
    '- 段落 id 必须与输入完全一致：不许新造、不许合并、不许漏掉任何一段',
    '- 输出顺序与输入顺序保持一致',
    '- 不要输出章名、不要输出任何解释、总结或前后缀',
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
    ...(DEPTH_RULES[mode].length > 0 ? ['', '【改写深度】', ...DEPTH_RULES[mode]] : []),
    ...(tuningLines.length > 0 ? ['', '【改写强度】', ...tuningLines] : []),
    ...(input.chunk
      ? [
          '',
          '【本章分段】',
          `这是本章第 ${input.chunk.index}/${input.chunk.total} 块。只改写这一块，不要补写前后文，也不要写总结。`,
        ]
      : []),
    '',
    '【文风样例（只学腔调，不要抄内容）】',
    ...style.samples.map((sample) => `- ${sample}`),
  ].join('\n')

  const body = blocks.map((block) => `@@p${block.id}@@ ${block.text}`).join('\n\n')
  const user = [`【本章标题】${title}`, '', '【待改写段落】', body].join('\n')

  const messages: PromptMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]

  return {
    messages,
    temperature: effectiveTemperature(input.tuning, TEMPERATURE),
    // 原文 1.5 字/token，输出按 1.8 倍余量给；上限 16000 防止个别模型乱烧
    maxTokens: Math.min(16_000, Math.max(4_000, Math.ceil((sourceChars / 1.5) * 1.8))),
  }
}
