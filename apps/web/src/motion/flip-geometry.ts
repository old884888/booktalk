import { FLIP } from './tokens'

/** 一个矩形：FLIP 两端的形状都用它 */
export interface FlipRect {
  left: number
  top: number
  width: number
  height: number
}

export interface FlipSize {
  width: number
  height: number
}

export interface FlipViewport {
  width: number
  height: number
}

/**
 * 终点：宽 `min(92vw, 1120px)`、高 `78vh`，按媒体真实比例收敛，居中并上移 6px。
 * 先按宽度顶到上限，再把高度当约束收一次，两个方向都不会溢出。
 */
export function flipTargetRect(media: FlipSize, viewport: FlipViewport): FlipRect {
  const maxWidth = Math.min(viewport.width * FLIP.viewportWidthRatio, FLIP.maxWidthPx)
  const maxHeight = viewport.height * FLIP.viewportHeightRatio
  const ratio = media.width > 0 && media.height > 0 ? media.width / media.height : 16 / 9

  let width = maxWidth
  let height = width / ratio
  if (height > maxHeight) {
    height = maxHeight
    width = height * ratio
  }

  return {
    left: (viewport.width - width) / 2,
    top: (viewport.height - height) / 2 - FLIP.liftPx,
    width,
    height,
  }
}

/** 盒子已经放在终点尺寸上，这里只算「为了看起来还在卡片里」要补的位移与缩放 */
export function flipTransform(from: FlipRect, to: FlipRect): { dx: number; dy: number; scaleX: number; scaleY: number } {
  return {
    dx: from.left - to.left,
    dy: from.top - to.top,
    scaleX: to.width > 0 ? from.width / to.width : 1,
    scaleY: to.height > 0 ? from.height / to.height : 1,
  }
}

/** 组装成 transform 字符串：原点钉在盒子左上角，所以平移就是两个 left/top 的差 */
export function flipTransformCss(transform: { dx: number; dy: number; scaleX: number; scaleY: number }): string {
  return `translate3d(${transform.dx}px, ${transform.dy}px, 0) scale(${transform.scaleX}, ${transform.scaleY})`
}
