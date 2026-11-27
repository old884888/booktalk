import { describe, expect, it } from 'vitest'

import { hasInlineMarkup, parseInline, stripInlineMarkup } from './inline'

describe('parseInline', () => {
  it('没有标记时是一整段普通文字', () => {
    expect(parseInline('普通的一段话。')).toEqual([{ text: '普通的一段话。', bold: false, italic: false }])
  })

  it('粗体、斜体、叠加都能拆出来', () => {
    expect(parseInline('这是**粗体**和*斜体*。')).toEqual([
      { text: '这是', bold: false, italic: false },
      { text: '粗体', bold: true, italic: false },
      { text: '和', bold: false, italic: false },
      { text: '斜体', bold: false, italic: true },
      { text: '。', bold: false, italic: false },
    ])
  })

  it('三颗星是粗体 + 斜体', () => {
    expect(parseInline('***又粗又斜***')).toEqual([{ text: '又粗又斜', bold: true, italic: true }])
  })

  it('没闭合的标记退化成普通字符，不吞文字', () => {
    expect(parseInline('**没闭合')).toEqual([{ text: '**没闭合', bold: false, italic: false }])
  })

  it('标记不跨行', () => {
    expect(parseInline('**第一行\n第二行**')).toHaveLength(1)
  })
})

describe('hasInlineMarkup / stripInlineMarkup', () => {
  it('只有成对标记才算有格式', () => {
    expect(hasInlineMarkup('3*4=12')).toBe(false)
    expect(hasInlineMarkup('**重点**')).toBe(true)
    expect(hasInlineMarkup('*斜*')).toBe(true)
  })

  it('去标记保留文字，未闭合的不动', () => {
    expect(stripInlineMarkup('**粗**与*斜*')).toBe('粗与斜')
    expect(stripInlineMarkup('**没闭合')).toBe('**没闭合')
  })
})
