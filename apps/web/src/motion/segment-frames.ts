import { SEGMENT } from './tokens'

/** 药丸的一格位置：左边距 + 宽度（都用 offsetLeft / offsetWidth 量，别用两个 rect 相减） */
export interface SegmentBox {
  left: number
  width: number
}

/** 一帧：药丸可见的左边缘与宽度 */
export interface SliderFrame {
  offset: number
  left: number
  width: number
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value))

/** 主行程要的就是这口正弦 ease-in-out：两头慢、中间快 */
const sineEaseInOut = (t: number): number => (1 - Math.cos(Math.PI * clamp(t))) / 2

const lerp = (from: number, to: number, t: number): number => from + (to - from) * t

/** 拉长包络：sin²(π·gated)，gated 按「旅行段」归一——前 12% 的 gated 是 0，所以先走再长 */
const stretchAt = (travel: number, targetWidth: number, progress: number): number => {
  const phase = clamp(progress / SEGMENT.travel)
  const gated = clamp((phase - SEGMENT.stretchDelay) / (1 - SEGMENT.stretchDelay))
  const amount = Math.min(travel, targetWidth) * SEGMENT.stretch
  return amount * Math.sin(Math.PI * gated) ** 2
}

/** 收尾：主行程到站后后缘再多走一点点，形状还是一次 sin²，峰在过半 */
const tailAt = (travel: number, progress: number): number => {
  if (progress <= SEGMENT.travel) return 0
  const k = clamp((progress - SEGMENT.travel) / (1 - SEGMENT.travel))
  return SEGMENT.tail * travel * Math.sin(Math.PI * k) ** 2
}

function frameAt(from: SegmentBox, to: SegmentBox, progress: number): SegmentBox {
  const forward = to.left >= from.left
  const direction = forward ? 1 : -1
  const travel = Math.abs(to.left - from.left)
  const eased = sineEaseInOut(progress / SEGMENT.travel)

  // 前缘先冲、后缘追上：两条边各走各的 ease-in-out，只有前缘额外拉长
  const fromLead = forward ? from.left + from.width : from.left
  const fromTrail = forward ? from.left : from.left + from.width
  const toLead = forward ? to.left + to.width : to.left
  const toTrail = forward ? to.left : to.left + to.width

  const stretch = stretchAt(travel, to.width, progress)
  const tail = tailAt(travel, progress)
  const lead = lerp(fromLead, toLead, eased) + direction * stretch
  const trail = lerp(fromTrail, toTrail, eased) + direction * tail

  const left = forward ? trail : lead
  const span = forward ? lead - trail : trail - lead
  return { left, width: Math.max(0, span) }
}

/**
 * 图二：把「从一格滑到另一格」算成 40 帧。
 * 逐帧算完直接交给 WAAPI（`easing: 'linear'`），形状已经写进每一帧，再叠缓动会把曲线压坏。
 */
export function segmentFrames(from: SegmentBox, to: SegmentBox): SliderFrame[] {
  const steps = SEGMENT.frames - 1
  const frames: SliderFrame[] = []
  for (let index = 0; index <= steps; index += 1) {
    const progress = index / steps
    frames.push({ offset: progress, ...frameAt(from, to, progress) })
  }
  return frames
}

/** 从当前计算样式里读回药丸的位置：被打断时从这里接着走，绝不回起点重播 */
export function readSliderBox(matrix: { a: number; e: number }, layoutWidth: number): SegmentBox {
  const scale = matrix.a === 0 ? 1 : matrix.a
  return { left: matrix.e, width: layoutWidth * scale }
}
