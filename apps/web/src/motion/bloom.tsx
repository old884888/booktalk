import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'

import { bloomOrigin } from './bloom-origin'
import { readAnchorSpace } from './bloom-anchor'
import { planBloom } from './bloom-placement'
import type { BloomLayout } from './bloom-placement'
import { useReducedMotion } from './reduced-motion'
import { BLOOM } from './tokens'

export interface BloomSurfaceProps {
  /** 父组件说了算：true 进场，false 退场（退场演完才真正卸载） */
  open: boolean
  className?: string | undefined
  style?: CSSProperties | undefined
  children: ReactNode
}

/** 退场要接着「当前这一帧」演：关得快的时候进场可能才演到一半 */
interface BloomState {
  opacity: number
  filter: string
  transform: string
}

/** 进场：两条动画同时跑 620ms，缩放 47% 处略超再收回，模糊 40% 处就该清完 */
function enterAnimations(element: HTMLElement, reduced: boolean): Animation[] {
  if (reduced) {
    return [
      element.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: BLOOM.reducedMs,
        easing: 'linear',
        fill: 'backwards',
      }),
    ]
  }

  // 淡入/对焦与缩放分开写：塞进同一条会多出一个关键帧，
  // 缩放轨迹被劈成两段，每段各自减速到零，读出来就是「冲一下、停、再爬回去」。
  const focus = element.animate(
    [
      { opacity: BLOOM.from.opacity, filter: `blur(${BLOOM.from.blurPx}px)` },
      { opacity: 1, filter: 'blur(0px)', offset: BLOOM.clearAt },
      { opacity: 1, filter: 'blur(0px)' },
    ],
    { duration: BLOOM.enterMs, easing: 'linear', fill: 'backwards' },
  )

  // 只有两个里程碑：47% 处轻微过冲（速度归零），然后长尾收回 1。
  // easing 必须写在每一帧上——CSS 的 animation-timing-function 就是按区间取的；
  // 写成动画级 easing 会把整条时间轴压扁，变成「冲一下然后干等」。
  const grow = element.animate(
    [
      {
        transform: `scale(${BLOOM.from.scaleX}, ${BLOOM.from.scaleY})`,
        easing: BLOOM.enterEase,
      },
      {
        transform: `scale(${BLOOM.peak.scaleX}, ${BLOOM.peak.scaleY})`,
        offset: BLOOM.peakAt,
        easing: BLOOM.enterEase,
      },
      { transform: 'scale(1)' },
    ],
    { duration: BLOOM.enterMs, easing: 'linear', fill: 'backwards' },
  )

  return [focus, grow]
}

function readBloomState(element: HTMLElement): BloomState {
  const style = window.getComputedStyle(element)
  const opacity = Number(style.opacity)
  return {
    opacity: Number.isFinite(opacity) ? opacity : 1,
    filter: style.filter === 'none' ? 'blur(0px)' : style.filter,
    transform: style.transform === 'none' ? 'scale(1)' : style.transform,
  }
}

/** 出场：160ms 压回并糊一下就走，关的那一下不能让眼睛等 */
function leaveAnimation(
  element: HTMLElement,
  reduced: boolean,
  from: BloomState | null,
  onDone: () => void,
): Animation {
  const start: Keyframe =
    from === null
      ? { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' }
      : { opacity: from.opacity, filter: from.filter, transform: from.transform }
  const animation = element.animate(
    reduced
      ? [{ opacity: start.opacity }, { opacity: 0 }]
      : [
          start,
          {
            opacity: BLOOM.leaveTo.opacity,
            filter: `blur(${BLOOM.leaveTo.blurPx}px)`,
            transform: `scale(${BLOOM.leaveTo.scaleX}, ${BLOOM.leaveTo.scaleY})`,
          },
        ],
    {
      duration: reduced ? BLOOM.reducedMs : BLOOM.leaveMs,
      easing: BLOOM.leaveEase,
      fill: 'forwards',
    },
  )
  animation.onfinish = onDone
  return animation
}

/**
 * 图一：点开的面板从触发点「长」出来，关掉时压回去。
 * 只动 transform / opacity / filter；`fill: backwards` 保证落定后没有残留 transform。
 */
export function BloomSurface({ open, className = '', style, children }: BloomSurfaceProps) {
  const [mounted, setMounted] = useState(open)
  /** 落位结果：往哪边开、最高能有多少；null = 还没量，先别演 */
  const [layout, setLayout] = useState<BloomLayout | null>(null)
  const element = useRef<HTMLDivElement>(null)
  const enterRef = useRef<Animation[]>([])
  const closingRef = useRef(false)
  const reduced = useReducedMotion()
  const flipped = layout?.side === 'top'

  // 渲染期就把「这一帧是在退场」告诉进场那边：别把动画取消掉，
  // 退场要从当前帧接着演，不然连点两下会先跳到满尺寸再缩回去。
  closingRef.current = !open && mounted

  // 退场：先演动画，演完再卸载
  useEffect(() => {
    if (open) {
      if (!mounted) setMounted(true)
      return
    }
    if (!mounted) return
    const node = element.current
    if (!node) {
      setMounted(false)
      return
    }
    const from = readBloomState(node)
    for (const animation of enterRef.current) animation.cancel()
    enterRef.current = []
    const animation = leaveAnimation(node, reduced, from, () => {
      setMounted(false)
      // 下一次打开要重新量：窗口可能已经不是原来那个尺寸了
      setLayout(null)
    })
    return () => {
      animation.onfinish = null
      animation.cancel()
    }
  }, [open, mounted, reduced])

  // 落位：先量一次真实高度再决定往哪边开。放在 layout 阶段，量完立刻重渲染，
  // 所以翻上去这一下不会被看见——用户只看到面板从正确的那条边长出来。
  useLayoutEffect(() => {
    if (!open || !mounted || layout !== null) return
    const node = element.current
    const space = node === null ? null : readAnchorSpace(node)
    if (space === null) {
      setLayout({ side: 'bottom', maxHeight: window.innerHeight })
      return
    }
    setLayout(planBloom(space))
  }, [open, mounted, layout])

  // 进场：放在 layout 阶段启动，避免先画一帧全不透明的面板再跳回 0
  useLayoutEffect(() => {
    if (!open || !mounted || layout === null) return
    const node = element.current
    if (!node) return
    const animations = enterAnimations(node, reduced)
    enterRef.current = animations
    return () => {
      if (closingRef.current) return
      for (const animation of animations) animation.cancel()
      if (enterRef.current === animations) enterRef.current = []
    }
  }, [open, mounted, layout, reduced])

  if (!mounted) return null

  return (
    <div
      ref={element}
      className={className}
      // 面板落到哪一侧留个痕：出问题时一眼能看出是落位算错了还是动画没跑
      data-bloom={flipped ? 'top' : 'bottom'}
      style={{
        ...style,
        // 面板本身带 `top-full mt-2`；翻上去要反过来钉在下边缘，间距也得换到 mb
        ...(flipped ? { top: 'auto', bottom: '100%', marginTop: 0, marginBottom: BLOOM.panelGap } : {}),
        // 高度钳到这一侧真正放得下的量：宁可面板里滚，也别把内容顶到视口外面
        ...(layout === null ? {} : { maxHeight: layout.maxHeight, overflowY: 'auto' as const }),
        transformOrigin: bloomOrigin(flipped ? 'top-start' : 'bottom-start'),
      }}
    >
      {children}
    </div>
  )
}
