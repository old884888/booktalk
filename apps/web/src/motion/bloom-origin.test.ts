import { describe, expect, it } from 'vitest'

import { bloomOrigin } from './bloom-origin'

describe('bloomOrigin', () => {
  it('面板挂在触发器下方：y 钉在 0%', () => {
    expect(bloomOrigin('bottom-start')).toBe('0% 0%')
    expect(bloomOrigin('bottom-end')).toBe('100% 0%')
  })

  it('往上弹时原点换到上边', () => {
    expect(bloomOrigin('top-start')).toBe('0% 100%')
    expect(bloomOrigin('top-end')).toBe('100% 100%')
  })

  it('缺省与未知都落到左下角，绝不回中心', () => {
    expect(bloomOrigin(undefined)).toBe('0% 0%')
    expect(bloomOrigin('')).toBe('0% 0%')
    expect(bloomOrigin('weird')).toBe('0% 0%')
  })
})
