import { describe, expect, it } from 'vitest'

import { STYLE_PRESETS, findStyle } from './presets'
import { GLOBAL_AVOID } from './types'

/** 合规红线：风格名与 id 里不允许出现任何作者名 */
const FORBIDDEN_NAMES = ['当年明月', '曹雪芹', '单田芳', '刘慈欣', '鲁迅', '余华', '莫言', '金庸']

describe('STYLE_PRESETS', () => {
  it('至少 4 个预设，id 唯一', () => {
    expect(STYLE_PRESETS.length).toBeGreaterThanOrEqual(4)
    const ids = STYLE_PRESETS.map((style) => style.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('没有用作者名做卖点', () => {
    for (const style of STYLE_PRESETS) {
      const text = `${style.id}${style.name}${style.tagline}`
      for (const name of FORBIDDEN_NAMES) {
        expect(text).not.toContain(name)
      }
    }
  })

  it('每张卡都自足：声腔、用词、手法、禁止项、样例都不能空', () => {
    for (const style of STYLE_PRESETS) {
      expect(style.voice.length).toBeGreaterThan(20)
      expect(style.diction.length).toBeGreaterThan(15)
      expect(style.techniques.length).toBeGreaterThanOrEqual(3)
      expect(style.avoid.length).toBeGreaterThanOrEqual(2)
      expect(style.samples.length).toBeGreaterThanOrEqual(1)
    }
  })

  it('字段都在服务端校验上限内', () => {
    for (const style of STYLE_PRESETS) {
      expect(style.name.length).toBeLessThanOrEqual(30)
      expect(style.tagline.length).toBeLessThanOrEqual(60)
      expect(style.description.length).toBeLessThanOrEqual(400)
      expect(style.voice.length).toBeLessThanOrEqual(400)
      expect(style.diction.length).toBeLessThanOrEqual(400)
      expect(style.techniques.length).toBeLessThanOrEqual(12)
      expect(style.avoid.length).toBeLessThanOrEqual(12)
      expect(style.samples.length).toBeLessThanOrEqual(8)
      for (const item of [...style.techniques, ...style.avoid]) expect(item.length).toBeLessThanOrEqual(200)
      for (const sample of style.samples) expect(sample.length).toBeLessThanOrEqual(400)
    }
  })

  it('findStyle 能找到全部预设，找不到返回 undefined', () => {
    for (const style of STYLE_PRESETS) {
      expect(findStyle(style.id)?.name).toBe(style.name)
    }
    expect(findStyle('not-exist')).toBeUndefined()
  })

  it('全局负向词表覆盖了典型的中文 AI 作文腔', () => {
    const joined = GLOBAL_AVOID.join('|')
    expect(joined).toContain('升华')
    expect(joined).toContain('三段式')
    expect(GLOBAL_AVOID.length).toBeGreaterThanOrEqual(5)
  })
})
