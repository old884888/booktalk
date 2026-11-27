export type AnchorKind = 'number' | 'percent' | 'date' | 'name'

export type AnchorSide = 'missing' | 'extra'

/** 一处事实锚点的差异：原文有改写没有（missing），或改写里多出来（extra） */
export interface AnchorFinding {
  kind: AnchorKind
  side: AnchorSide
  /** 原文里的写法；extra 时是改写里的写法 */
  value: string
  /** 归一化后的比对键，如 number:30 / date:1998-3-15 / name:活着 */
  normalized: string
  /** 逐段模式下的块 id；整章模式没有 */
  blockId?: string
  /** 原文（missing）或改写（extra）里的一小段上下文 */
  snippet?: string
}

/**
 * 比对算法的版本号。改归一化规则（比如把「7 630亿」和「七千六百三十亿」认成同一个数）时加一，
 * 读旧结果时会按新规则重算一份——不用重跑模型，界面上也不会继续显示过时的误报。
 */
export const ANCHOR_REPORT_VERSION = 2

export interface AnchorReport {
  /** 生成这份报告时的算法版本；老文件没有这个字段 */
  version: number
  /** 这次核对过的原文锚点数（按块去重后相加） */
  checked: number
  findings: AnchorFinding[]
  /** 超过展示上限、没写进 findings 的条数 */
  omitted: number
}
