import { describe, expect, it } from 'vitest'

import { planBloom } from './bloom-placement'

const base = { roomAbove: 600, roomBelow: 600, panelHeight: 300, gap: 8 }

describe('planBloom', () => {
  it('下面放得下就往下开，不钳高度', () => {
    expect(planBloom(base)).toEqual({ side: 'bottom', maxHeight: 592 })
  })

  it('贴着视口底部时翻到上面', () => {
    expect(planBloom({ ...base, roomBelow: 40 }).side).toBe('top')
  })

  it('上下都塞不下时选宽的一边，并按那一边钳高度', () => {
    const wide = planBloom({ ...base, panelHeight: 700, roomAbove: 520, roomBelow: 220 })
    expect(wide).toEqual({ side: 'top', maxHeight: 504 })
    expect(planBloom({ ...base, panelHeight: 700, roomAbove: 220, roomBelow: 520 })).toEqual({
      side: 'bottom',
      maxHeight: 512,
    })
  })

  it('刚好放得下不动，差一像素才翻', () => {
    const exact = { ...base, roomBelow: 300 + 8 + 8 }
    expect(planBloom(exact).side).toBe('bottom')
    expect(planBloom({ ...exact, roomBelow: exact.roomBelow - 1 }).side).toBe('top')
  })

  it('小窗口里不让高度低到没法用', () => {
    expect(planBloom({ roomAbove: 100, roomBelow: 40, panelHeight: 400, gap: 8 }).maxHeight).toBe(140)
  })
})
