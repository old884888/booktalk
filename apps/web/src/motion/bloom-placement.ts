/**
 * 面板该往哪边开、能有多高。触发器贴着视口底部时往下开就是废的——下面没有空间，
 * 面板会被裁掉一截。规则只有一条：**下面放得下就不动，放不下才翻上去**，
 * 免得同一个按钮在两个窗口高度下位置不一样。
 *
 * 两边都塞不下时（小窗口），钳高度而不是硬贴边：宁可让人在面板里滚，也不能让内容
 * 跑到视口外面去——那部分用户永远看不见。
 */

export interface BloomSpace {
  /** 触发器上边缘到视口顶部的距离，也就是上方可用高度 */
  roomAbove: number
  /** 触发器下边缘到视口底部的距离，也就是下方可用高度 */
  roomBelow: number
  /** 面板量出来的真实高度（已含 max-height 钳制） */
  panelHeight: number
  /** 面板与触发器之间的间距，与 `mt-2` / `mb-2` 一致 */
  gap: number
  /** 离视口边缘留的空隙 */
  margin?: number
}

export type BloomSide = 'bottom' | 'top'

export interface BloomLayout {
  side: BloomSide
  /** 这一侧真正能用的高度；面板被钳到这里，多的自己滚 */
  maxHeight: number
}

/** 再挤也给这么多，不然面板就剩一条缝了 */
const MIN_PANEL_HEIGHT = 140

export function planBloom(space: BloomSpace): BloomLayout {
  const margin = space.margin ?? 8
  const below = space.roomBelow - margin
  const above = space.roomAbove - space.gap - margin
  const need = space.panelHeight + space.gap

  // 上下都塞不下时选宽的那边：被裁掉的部分更少，也更容易滚到
  const side: BloomSide = below >= need ? 'bottom' : above > below ? 'top' : 'bottom'
  const room = Math.max(side === 'bottom' ? below : above, MIN_PANEL_HEIGHT)
  return { side, maxHeight: Math.floor(room) }
}
