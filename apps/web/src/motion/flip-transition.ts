import { flipTransform, flipTransformCss } from './flip-geometry'
import type { FlipRect } from './flip-geometry'
import { FLIP } from './tokens'

/** 盒子落定后的样子：不留任何位移/缩放 */
export const FLIP_REST = 'translate3d(0px, 0px, 0px) scale(1, 1)'
/** 内层翻到背面 */
export const FLIP_TURNED = 'rotateY(180deg)'

interface FlipNodes {
  box: HTMLElement
  inner: HTMLElement
  backdrop: HTMLElement | null
}

function settleAll(animations: Animation[], done: () => void): void {
  void Promise.all(animations.map((animation) => animation.finished))
    .then(() => done())
    .catch(() => done())
}

/** 进场：盒子从卡片长到终点尺寸，同时翻面；背景磨砂 360ms 单独浮起来 */
export function playFlipGrow(nodes: FlipNodes, from: FlipRect, target: FlipRect, onSettled: () => void): void {
  const flight = flipTransform(from, target)
  const animations = [
    nodes.box.animate([{ transform: flipTransformCss(flight) }, { transform: FLIP_REST }], {
      duration: FLIP.openMs,
      easing: FLIP.openEase,
    }),
    nodes.inner.animate([{ transform: 'rotateY(0deg)' }, { transform: FLIP_TURNED }], {
      duration: FLIP.openMs,
      easing: FLIP.openEase,
    }),
  ]

  if (nodes.backdrop) {
    animations.push(
      nodes.backdrop.animate(
        [
          { backdropFilter: 'blur(0px) saturate(1)' },
          { backdropFilter: `blur(${FLIP.backdropBlurPx}px) saturate(${FLIP.backdropSaturate})` },
        ],
        { duration: FLIP.backdropMs, easing: 'ease-out', fill: 'forwards' },
      ),
    )
  }

  settleAll(animations, () => {
    // 落定后写回最终样式、撤掉动画层，别留一层 transform
    nodes.box.style.transform = 'none'
    nodes.inner.style.transform = FLIP_TURNED
    // 磨砂是 fill: forwards 撑着的，撤掉动画前必须把这层落下，否则背景会一下变清亮
    if (nodes.backdrop) {
      nodes.backdrop.style.backdropFilter = `blur(${FLIP.backdropBlurPx}px) saturate(${FLIP.backdropSaturate})`
    }
    animations.forEach((animation) => animation.cancel())
    onSettled()
  })
}

/** 关掉：620ms 原路飞回卡片、翻回正面，落地后交给调用方淡出 */
export function playFlipReturn(nodes: FlipNodes, from: FlipRect, target: FlipRect, onLanded: () => void): void {
  const flight = flipTransform(from, target)
  const animations = [
    nodes.box.animate([{ transform: FLIP_REST }, { transform: flipTransformCss(flight) }], {
      duration: FLIP.closeMs,
      easing: FLIP.closeEase,
      fill: 'forwards',
    }),
    nodes.inner.animate([{ transform: FLIP_TURNED }, { transform: 'rotateY(0deg)' }], {
      duration: FLIP.closeMs,
      easing: FLIP.closeEase,
      fill: 'forwards',
    }),
  ]

  if (nodes.backdrop) {
    animations.push(
      nodes.backdrop.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: FLIP.closeMs,
        easing: 'linear',
        fill: 'forwards',
      }),
    )
  }

  settleAll(animations, onLanded)
}

/** 落地后 200ms 淡出，避免硬切 */
export function fadeFlipOut(box: HTMLElement, onDone: () => void): void {
  void box
    .animate([{ opacity: 1 }, { opacity: 0 }], { duration: FLIP.landMs, easing: 'linear', fill: 'forwards' })
    .finished.then(onDone)
    .catch(onDone)
}
