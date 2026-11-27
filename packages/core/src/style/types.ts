/** 改写档位：L1 润色 / L2 改写 / L3 重述；R1 重写 / R2 重构为整章重写（不逐段对照） */
export const REWRITE_MODES = ['L1', 'L2', 'L3', 'R1', 'R2'] as const
export type RewriteMode = (typeof REWRITE_MODES)[number]

/** 整章重写档：输出纯正文，不走 @@p 标记协议 */
export const WHOLE_MODES = ['R1', 'R2'] as const
export type WholeMode = (typeof WHOLE_MODES)[number]

export function isWholeMode(mode: RewriteMode): mode is WholeMode {
  return mode === 'R1' || mode === 'R2'
}

export const MODE_LABELS: Record<RewriteMode, string> = {
  L1: '润色：保留句子顺序，只换措辞',
  L2: '改写：保留段落功能，重写表达与节奏',
  L3: '重述：保留事实与人物关系，重构叙事顺序与声腔',
  R1: '重写：整章当一篇新文章写，保持事件顺序，不逐段对照',
  R2: '重构：整章重写，允许倒叙与合并场景，事件都在',
}

export const MODE_SHORT: Record<RewriteMode, string> = {
  L1: 'L1',
  L2: 'L2',
  L3: 'L3',
  R1: '重写',
  R2: '重构',
}

export const MODE_HINTS: Record<RewriteMode, string> = {
  L1: '适合译制腔重、句子拗口的书',
  L2: '适合整体风格不喜欢、但内容想保留的书',
  L3: '适合想彻底换一种讲法的书，改动最大',
  R1: '整章当新文章重写：事件顺序不动，段落可合并拆分，没有逐段对照',
  R2: '改动最大：可以倒叙、合并场景，只保证事件都在；建议先试看一章',
}

/**
 * 风格卡：产品的核心资产。
 * 全部字段都可以直接拼进 prompt，所以必须是"可执行的话"，不是形容词。
 * 命名一律用描述性名称，不出现作者名（见 docs/产品与技术思考 §3.3）。
 */
export interface StyleCard {
  id: string
  name: string
  /** 一句话定位，用于卡片副标题 */
  tagline: string
  /** 展开说明，给用户看 */
  description: string
  /** 叙述者姿态与声腔 */
  voice: string
  /** 用词与句法偏好 */
  diction: string
  /** 具体手法清单，越具体越好用 */
  techniques: readonly string[]
  /** 负向约束：禁止出现的腔调 */
  avoid: readonly string[]
  /** few-shot 样例：短，但必须典型 */
  samples: readonly string[]
  recommendedMode: RewriteMode
}

/** 全局负向词表：中文大模型的"作文腔"，所有风格共用 */
export const GLOBAL_AVOID: readonly string[] = [
  '不仅仅……更是……、不是……而是……这类对仗升华句',
  '每段结尾强行总结、升华、点题',
  '"在这个……的时代""随着……的发展"这类开场套话',
  '仿佛……一般、宛如……似的、如同一幅画卷',
  '空气中弥漫着、心头涌起一股、让人不禁',
  '首先/其次/最后 三段式论述腔（学术体除外）',
  '四字词堆砌堆到读不出意思（如"波澜壮阔、气势恢宏、荡气回肠"）',
  '每段都用同一个开头词或口头禅（每段都以"话说""且说""列位看官"起头）',
  '对读者说话（"你可能会问""让我们来看看"）',
]
