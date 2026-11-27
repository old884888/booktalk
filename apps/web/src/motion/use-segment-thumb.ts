import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'

import { prefersReducedMotion } from './reduced-motion'
import { readSliderBox, segmentFrames } from './segment-frames'
import type { SegmentBox } from './segment-frames'
import { SEGMENT } from './tokens'

export interface SegmentThumbRefs {
  trackRef: RefObject<HTMLDivElement | null>
  thumbRef: RefObject<HTMLDivElement | null>
}

/** 当前药丸在哪：被打断时从这里接着走，不然会从终点重新起跳，一次明显的瞬移 */
function currentBoxOf(thumb: HTMLElement): SegmentBox {
  const matrix = new DOMMatrixReadOnly(window.getComputedStyle(thumb).transform)
  return readSliderBox({ a: matrix.a, e: matrix.m41 }, thumb.offsetWidth)
}

/**
 * 图二的驱动：量格子、算 40 帧、交给 WAAPI，落定后把位置写回 style。
 * 只动 transform（位移 + scaleX 做拉长），不碰 left / width。
 */
export function useSegmentThumb(index: number, itemKey: string): SegmentThumbRefs {
  const trackRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)
  const animationRef = useRef<Animation | null>(null)
  const indexRef = useRef(index)
  const laidOutRef = useRef(false)
  indexRef.current = index

  const measure = useCallback((target: number): SegmentBox | null => {
    const track = trackRef.current
    if (!track) return null
    const item = track.querySelectorAll<HTMLElement>('.seg-item')[target]
    if (!item) return null
    // 用 offsetLeft / offsetWidth：祖先有 transform（bloom 入场）时 rect 会算错，而且之后不会再有 resize
    return { left: item.offsetLeft, width: item.offsetWidth }
  }, [])

  const settle = useCallback((target: SegmentBox, from: SegmentBox | null) => {
    const thumb = thumbRef.current
    if (!thumb) return
    animationRef.current?.cancel()
    animationRef.current = null
    // 布局宽度钉在目标格上，位移与拉长全部走 transform，避免每帧重排
    thumb.style.width = `${target.width}px`
    const rest = `translateX(${target.left}px) scaleX(1)`
    if (!from || prefersReducedMotion() || typeof thumb.animate !== 'function') {
      thumb.style.transform = rest
      return
    }
    const base = target.width === 0 ? 1 : target.width
    const frames = segmentFrames(from, target).map((frame) => ({
      offset: frame.offset,
      transform: `translateX(${frame.left}px) scaleX(${frame.width / base})`,
    }))
    const animation = thumb.animate(frames, {
      duration: SEGMENT.durationMs,
      easing: 'linear',
      fill: 'forwards',
    })
    animationRef.current = animation
    animation.onfinish = () => {
      // 落定后写回最终位置再撤掉动画层，避免之后漂移
      thumb.style.transform = rest
      animation.cancel()
      if (animationRef.current === animation) animationRef.current = null
    }
  }, [])

  useLayoutEffect(() => {
    const target = measure(index)
    if (!target || !thumbRef.current) return
    const first = !laidOutRef.current
    laidOutRef.current = true
    settle(target, first ? null : currentBoxOf(thumbRef.current))
  }, [index, measure, settle])

  // 文案变了（`待巡 50` → `待巡 3`）轨道宽度不变、格子宽度变了：轨道和每一格都要盯
  useEffect(() => {
    const track = trackRef.current
    if (!track || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const target = measure(indexRef.current)
      if (target) settle(target, null)
    })
    observer.observe(track)
    track.querySelectorAll<HTMLElement>('.seg-item').forEach((item) => observer.observe(item))
    return () => observer.disconnect()
  }, [itemKey, measure, settle])

  return { trackRef, thumbRef }
}
