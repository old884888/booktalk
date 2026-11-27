import { describe, expect, it } from 'vitest'

import { flipTargetRect, flipTransform, flipTransformCss } from './flip-geometry'
import { FLIP } from './tokens'

describe('flipTargetRect', () => {
  it('宽屏:宽顶到 1120，高度超高时按高度收敛，比例不变', () => {
    const rect = flipTargetRect({ width: 800, height: 600 }, { width: 1440, height: 900 })
    expect(rect.width).toBeCloseTo(936, 6)
    expect(rect.height).toBeCloseTo(702, 6)
    expect(rect.width / rect.height).toBeCloseTo(800 / 600, 6)
  })

  it('居中并上移 6px', () => {
    const viewport = { width: 1440, height: 900 }
    const rect = flipTargetRect({ width: 800, height: 600 }, viewport)
    expect(rect.left + rect.width / 2).toBeCloseTo(viewport.width / 2, 6)
    expect(rect.top + rect.height / 2).toBeCloseTo(viewport.height / 2 - FLIP.liftPx, 6)
  })

  it('窄屏按 92vw 收，不溢出视口', () => {
    const rect = flipTargetRect({ width: 1600, height: 900 }, { width: 400, height: 300 })
    expect(rect.width).toBeCloseTo(368, 6)
    expect(rect.height).toBeCloseTo(207, 6)
    expect(rect.left).toBeGreaterThanOrEqual(0)
    expect(rect.top).toBeGreaterThanOrEqual(0)
  })

  it('竖图先撞高度上限，宽度跟着收', () => {
    const rect = flipTargetRect({ width: 600, height: 1200 }, { width: 1440, height: 900 })
    expect(rect.height).toBeCloseTo(702, 6)
    expect(rect.width).toBeCloseTo(351, 6)
  })

  it('拿不到尺寸时按 16:9 兜底，不会算出 0 宽', () => {
    const rect = flipTargetRect({ width: 0, height: 0 }, { width: 1440, height: 900 })
    expect(rect.width).toBeCloseTo(1120, 6)
    expect(rect.height).toBeCloseTo(630, 6)
  })
})

describe('flipTransform', () => {
  const card = { left: 100, top: 200, width: 80, height: 60 }
  const target = { left: 252, top: 93, width: 936, height: 702 }

  it('位移是两端左上角的差，缩放是两端尺寸的比', () => {
    const transform = flipTransform(card, target)
    expect(transform.dx).toBeCloseTo(-152, 6)
    expect(transform.dy).toBeCloseTo(107, 6)
    expect(transform.scaleX).toBeCloseTo(80 / 936, 6)
    expect(transform.scaleY).toBeCloseTo(60 / 702, 6)
  })

  it('按这个 transform 摆回去，正好盖住卡片', () => {
    const transform = flipTransform(card, target)
    const left = target.left + transform.dx * 1
    const top = target.top + transform.dy * 1
    expect(left).toBeCloseTo(card.left, 6)
    expect(top).toBeCloseTo(card.top, 6)
    expect(target.width * transform.scaleX).toBeCloseTo(card.width, 6)
    expect(target.height * transform.scaleY).toBeCloseTo(card.height, 6)
  })

  it('终点尺寸为 0 时不产生 Infinity', () => {
    const transform = flipTransform(card, { left: 0, top: 0, width: 0, height: 0 })
    expect(transform.scaleX).toBe(1)
    expect(transform.scaleY).toBe(1)
  })

  it('组装成 CSS 时用 translate3d 走合成层', () => {
    expect(flipTransformCss({ dx: 1, dy: 2, scaleX: 0.5, scaleY: 0.25 })).toBe(
      'translate3d(1px, 2px, 0) scale(0.5, 0.25)',
    )
  })
})
