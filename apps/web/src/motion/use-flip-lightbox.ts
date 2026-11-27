import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject, SyntheticEvent } from 'react'

import { flipTargetRect } from './flip-geometry'
import type { FlipRect } from './flip-geometry'
import { fadeFlipOut, FLIP_TURNED, playFlipGrow, playFlipReturn } from './flip-transition'
import { prefersReducedMotion } from './reduced-motion'
import { FLIP } from './tokens'

export interface FlipLightboxHandle {
  boxRef: RefObject<HTMLDivElement | null>
  innerRef: RefObject<HTMLDivElement | null>
  imageRef: RefObject<HTMLImageElement | null>
  backdropRef: RefObject<HTMLButtonElement | null>
  /** 落地后才让文件名浮入 */
  settled: boolean
  onImageLoad: (event: SyntheticEvent<HTMLImageElement>) => void
  close: () => void
}

/**
 * 图三的驱动：先等媒体给出真实比例，再把盒子放到终点尺寸，从卡片「长」出来。
 * 关掉时原路飞回卡片，落地后淡出。
 */
export function useFlipLightbox(from: FlipRect, onClose: () => void): FlipLightboxHandle {
  const boxRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const backdropRef = useRef<HTMLButtonElement>(null)
  const targetRef = useRef<FlipRect | null>(null)
  const closingRef = useRef(false)
  const settledRef = useRef(false)
  const [settled, setSettled] = useState(false)

  const grow = useCallback(
    (natural: { width: number; height: number }) => {
      const box = boxRef.current
      const inner = innerRef.current
      if (!box || !inner || targetRef.current) return

      const target = flipTargetRect(natural, { width: window.innerWidth, height: window.innerHeight })
      targetRef.current = target
      box.style.left = `${target.left}px`
      box.style.top = `${target.top}px`
      box.style.width = `${target.width}px`
      box.style.height = `${target.height}px`
      box.style.opacity = '1'

      if (prefersReducedMotion()) {
        inner.style.transform = FLIP_TURNED
        if (backdropRef.current) {
          backdropRef.current.style.backdropFilter = `blur(${FLIP.backdropBlurPx}px) saturate(${FLIP.backdropSaturate})`
        }
        settledRef.current = true
        setSettled(true)
        return
      }

      const nodes = { box, inner, backdrop: backdropRef.current }
      playFlipGrow(nodes, from, target, () => {
        settledRef.current = true
        if (!closingRef.current) setSettled(true)
      })
    },
    [from],
  )

  const onImageLoad = useCallback(
    (event: SyntheticEvent<HTMLImageElement>) => {
      grow({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
    },
    [grow],
  )

  // 缓存命中的图片可能不等 onLoad：补一次「已经解码好了」的判断
  useEffect(() => {
    const image = imageRef.current
    if (!image || !image.complete || image.naturalWidth === 0) return
    grow({ width: image.naturalWidth, height: image.naturalHeight })
  }, [grow])

  const close = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true

    const box = boxRef.current
    const inner = innerRef.current
    const target = targetRef.current
    if (!box || !inner || !target) {
      onClose()
      return
    }

    const land = (): void => fadeFlipOut(box, onClose)
    // 还在长的时候关掉就别飞回去了：那段回程太短，缩一下反而像被吸走
    if (prefersReducedMotion() || !settledRef.current) {
      land()
      return
    }

    playFlipReturn({ box, inner, backdrop: backdropRef.current }, from, target, land)
  }, [from, onClose])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  return { boxRef, innerRef, imageRef, backdropRef, settled, onImageLoad, close }
}
