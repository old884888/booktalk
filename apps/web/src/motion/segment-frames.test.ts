import { describe, expect, it } from 'vitest'

import { readSliderBox, segmentFrames } from './segment-frames'
import { SEGMENT } from './tokens'

const cell = (left: number, width: number) => ({ left, width })

describe('segmentFrames', () => {
  it('给满 40 帧，offset 从 0 走到 1', () => {
    const frames = segmentFrames(cell(0, 96), cell(122, 96))
    expect(frames).toHaveLength(SEGMENT.frames)
    expect(frames[0]?.offset).toBe(0)
    expect(frames.at(-1)?.offset).toBe(1)
  })

  it('首帧就是出发点，末帧严丝合缝落在目标格', () => {
    const frames = segmentFrames(cell(10, 96), cell(132, 96))
    expect(frames[0]?.left).toBeCloseTo(10, 6)
    expect(frames[0]?.width).toBeCloseTo(96, 6)
    expect(frames.at(-1)?.left).toBeCloseTo(132, 6)
    expect(frames.at(-1)?.width).toBeCloseTo(96, 6)
  })

  it('途中比一格宽，但拉长不超过 0.2 格', () => {
    const start = cell(0, 96)
    const end = cell(122, 96)
    const widest = Math.max(...segmentFrames(start, end).map((frame) => frame.width))
    expect(widest).toBeGreaterThan(96)
    expect(widest).toBeLessThanOrEqual(96 + 96 * SEGMENT.stretch + 1e-6)
  })

  it('跨两格时按“行程/目标宽取小”算，不会变橡皮筋', () => {
    // 行程 244 > 格宽 122：拉长量按格宽算，仍然是最多 0.2 格
    const widest = Math.max(...segmentFrames(cell(0, 122), cell(244, 122)).map((frame) => frame.width))
    expect(widest).toBeLessThanOrEqual(122 + 122 * SEGMENT.stretch + 1e-6)
  })

  it('前 12% 只走不拉长', () => {
    const frames = segmentFrames(cell(0, 100), cell(100, 100))
    // 12% 是「旅行段」里的 12%：整体进度 0.62 × 0.12 ≈ 0.074
    const gate = SEGMENT.travel * SEGMENT.stretchDelay
    const early = frames.filter((frame) => frame.offset <= gate)
    expect(early.length).toBeGreaterThan(1)
    for (const frame of early) {
      expect(frame.width).toBeLessThanOrEqual(100 + 1e-6)
    }
    // 起点一定还没拉长
    expect(frames[0]?.width).toBeCloseTo(100, 6)
  })

  it('拉长峰值出现在三成半附近，之后收回', () => {
    const frames = segmentFrames(cell(0, 96), cell(122, 96))
    const widest = frames.reduce((best, frame) => (frame.width > best.width ? frame : best), frames[0]!)
    expect(widest.offset).toBeGreaterThan(0.25)
    expect(widest.offset).toBeLessThan(0.45)
    expect(frames.at(-1)!.width).toBeLessThan(widest.width)
  })

  it('往左滑一样成立：首末都对得上', () => {
    const frames = segmentFrames(cell(200, 96), cell(78, 96))
    expect(frames[0]?.left).toBeCloseTo(200, 6)
    expect(frames.at(-1)?.left).toBeCloseTo(78, 6)
    expect(frames.at(-1)?.width).toBeCloseTo(96, 6)
    const widest = Math.max(...frames.map((frame) => frame.width))
    expect(widest).toBeGreaterThan(96)
    expect(widest).toBeLessThanOrEqual(96 + 96 * SEGMENT.stretch + 1e-6)
  })

  it('格子宽度不同时（文案变了）也能落到新宽度', () => {
    const frames = segmentFrames(cell(0, 100), cell(100, 72))
    expect(frames.at(-1)?.width).toBeCloseTo(72, 6)
  })
})

describe('readSliderBox', () => {
  it('从计算样式里读回可见位置：被打断时接着走，不回起点', () => {
    // 布局宽 100、scaleX 1.2 → 可见 120；translateX 24
    expect(readSliderBox({ a: 1.2, e: 24 }, 100)).toEqual({ left: 24, width: 120 })
  })

  it('matrix 全零时退回布局宽度', () => {
    expect(readSliderBox({ a: 0, e: 12 }, 80)).toEqual({ left: 12, width: 80 })
  })
})
