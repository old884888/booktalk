import { BLOOM } from './tokens'
import type { BloomSpace } from './bloom-placement'

/**
 * 面板实际能用的上下空间。只按视口算是不够的——抽屉（`overflow-y: auto`）里的面板
 * 超出内容区就会被裁掉，所以最近的滚动容器和视口要取交集。
 */
export function readAnchorSpace(panel: HTMLElement): BloomSpace | null {
  const anchor = panel.offsetParent
  if (!(anchor instanceof HTMLElement)) return null

  const bounds = clipBounds(panel)
  const box = anchor.getBoundingClientRect()
  return {
    roomAbove: Math.max(0, box.top - bounds.top),
    roomBelow: Math.max(0, bounds.bottom - box.bottom),
    panelHeight: panel.getBoundingClientRect().height,
    gap: BLOOM.panelGap,
  }
}

interface Bounds {
  top: number
  bottom: number
}

/** 最近一个会裁内容的祖先；没有就是视口 */
function clipBounds(node: HTMLElement): Bounds {
  const viewport: Bounds = { top: 0, bottom: window.innerHeight }
  let parent = node.parentElement
  while (parent !== null) {
    const overflowY = window.getComputedStyle(parent).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'hidden') {
      const rect = parent.getBoundingClientRect()
      return {
        top: Math.max(viewport.top, rect.top),
        bottom: Math.min(viewport.bottom, rect.bottom),
      }
    }
    parent = parent.parentElement
  }
  return viewport
}
