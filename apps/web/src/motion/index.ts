/**
 * 动画引擎入口：全站三个动作都在这一层，组件不要再各写一套 keyframes。
 * 图一 bloom（点击展开面板）· 图二 分段药丸（划块）· 图三 卡片翻面（点图看大图）。
 */
export { BloomSurface } from './bloom'
export type { BloomSurfaceProps } from './bloom'

export { bloomOrigin } from './bloom-origin'

export { Segmented } from './segment-slider'
export type { SegmentedItem, SegmentedProps } from './segment-slider'

export { segmentFrames, readSliderBox } from './segment-frames'
export type { SegmentBox, SliderFrame } from './segment-frames'

export { FigureLightbox } from './flip-lightbox'
export type { FigureLightboxProps } from './flip-lightbox'

export { flipTargetRect, flipTransform, flipTransformCss } from './flip-geometry'
export type { FlipRect, FlipSize, FlipViewport } from './flip-geometry'

export { prefersReducedMotion, useReducedMotion } from './reduced-motion'

export { BLOOM, FLIP, MOTION_DURATION, MOTION_EASE, SEGMENT } from './tokens'
