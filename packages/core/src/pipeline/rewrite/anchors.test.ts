import { describe, expect, it } from 'vitest'

import { ANCHOR_REPORT_VERSION } from './anchors-types'
import { checkAnchors, checkAnchorBlocks, mergeAnchorReports } from './anchors-check'
import { extractAnchors } from './anchors'

function keys(text: string): string[] {
  return extractAnchors(text).map((anchor) => anchor.normalized)
}

function sides(source: string, rewritten: string): string[] {
  return checkAnchors(source, rewritten).map((finding) => `${finding.side}:${finding.kind}:${finding.normalized}`)
}

describe('extractAnchors', () => {
  it('抽阿拉伯数字、千分位与小数', () => {
    expect(keys('他买了 1,000 个，花了 3.50 元。')).toEqual(['number:1000', 'number:3.5'])
  })

  it('空格当千位分隔符也只算一个数（电子书里很常见）', () => {
    expect(keys('贸易逆差达到 7 630亿美元。')).toEqual(['number:763000000000'])
    expect(keys('他一共来了 3 趟，带了 5 个人。')).toEqual(['number:3', 'number:5'])
  })

  it('数字与中文数字写法互换不算事实变了', () => {
    expect(sides('贸易逆差 7 630亿美元', '贸易逆差七千六百三十亿美元')).toEqual([])
    expect(sides('出口 3 万件', '出口三万件')).toEqual([])
  })

  it('章标题行不抽数字：标题本来就不进正文', () => {
    expect(keys('第十一章 中岛帝国：远方的生命线\n正文里说 3 个人。')).toEqual(['number:3'])
  })

  it('带数字的成语不算锚点', () => {
    expect(keys('这摊子事儿乱七八糟，他倒是正经八百。')).toEqual([])
    expect(keys('七上八下，十有八九要黄。')).toEqual([])
  })

  it('全角数字与半角等价', () => {
    expect(keys('共有３０个人')).toEqual(['number:30'])
  })

  it('抽日期、百分比、书名与引号专名', () => {
    expect(keys('1998年3月15日，涨幅 30%，见《活着》与「小岛」')).toEqual([
      'date:1998-3-15',
      'percent:30',
      'name:活着',
      'name:小岛',
    ])
  })

  it('中文数字与中文日期归一', () => {
    expect(keys('二十岁，一九九八年三月十五日，百分之三十')).toEqual([
      'number:20',
      'date:1998-3-15',
      'percent:30',
    ])
  })

  it('中文数字只在成词或有量词时抽，不抓「一转眼」', () => {
    // 「三番五次」是成语，整段被掩掉；只剩「一个人」这条弱锚点
    expect(keys('一转眼，三番五次，他一个人走了。')).toEqual(['number:1'])
  })

  it('「十十」这种连写不当数字', () => {
    expect(keys('这事一传十十传百，谁都知道了。')).toEqual([])
  })
})

describe('checkAnchors', () => {
  it('删掉数字能抓到', () => {
    expect(sides('他借了 300 元。', '他借了一笔钱。')).toEqual(['missing:number:number:300'])
  })

  it('数字被改会同时报缺失与新增', () => {
    expect(sides('他借了 300 元。', '他借了 500 元。')).toEqual([
      'missing:number:number:300',
      'extra:number:number:500',
    ])
  })

  it('中文数字和阿拉伯数字互换不算改事实', () => {
    expect(checkAnchors('他二十岁，三年后回来，带了 3 个人。', '他20岁，3年后回来，带了三个人。')).toEqual([])
    expect(checkAnchors('他只带了 3 个。', '他只带了三个。')).toEqual([])
  })

  it('「一个」「两个」这类量词不单独报警', () => {
    expect(checkAnchors('他走进屋子。', '他一个人走进屋子。')).toEqual([])
    expect(checkAnchors('只有两个选择。', '只有两种选择。')).toEqual([])
  })

  it('2000 和 2000年 只是写法差异', () => {
    expect(checkAnchors('2000年，岛上很热闹。', '2000，岛上很热闹。')).toEqual([])
    expect(checkAnchors('到了 2000 年。', '到了 2000 年。')).toEqual([])
    expect(checkAnchors('1998年到期。', '2001 年到期。')).not.toEqual([])
  })

  it('日期写法不同、精度不同都不算改事实', () => {
    expect(checkAnchors('1998年3月15日', '1998-03-15')).toEqual([])
    expect(checkAnchors('一九九八年', '1998年')).toEqual([])
    expect(checkAnchors('1998年', '1998年3月')).toEqual([])
  })

  it('百分比与日期被改能抓到', () => {
    expect(sides('利率 30%，1998年到期。', '利率 5%，2001年到期。')).toEqual([
      'missing:percent:percent:30',
      'missing:date:date:1998',
      'extra:percent:percent:5',
      'extra:date:date:2001',
    ])
  })

  it('书名号可有可无；换了书名才报', () => {
    expect(checkAnchors('参见《活着》。', '参见活着。')).toEqual([])
    expect(sides('参见《活着》。', '参见《许三观卖血记》。')).toEqual(['missing:name:name:活着', 'extra:name:name:许三观卖血记'])
  })

  it('同一事实出现两次、改写只留一次，不算错', () => {
    expect(checkAnchors('3 个人，还是 3 个人。', '三个人。')).toEqual([])
  })

  it('只改文风的同义改写不误报', () => {
    const source = '他慢慢走进屋子，抬头看了看窗外，没有说话。'
    const rewritten = '他踱进屋，抬眼望向窗外，一言不发。'
    expect(checkAnchors(source, rewritten)).toEqual([])
  })

  it('空文本没有可报的', () => {
    expect(checkAnchors('', '')).toEqual([])
    expect(checkAnchorBlocks([])).toEqual({ version: ANCHOR_REPORT_VERSION, checked: 0, findings: [], omitted: 0 })
  })
})

describe('checkAnchorBlocks', () => {
  it('逐段带 blockId，checked 按块累计', () => {
    const report = checkAnchorBlocks([
      { id: '0-1', source: '他借了 300 元。', rewritten: '他借了 500 元。' },
      { id: '0-2', source: '利率 3%。', rewritten: '利率 3%。' },
    ])
    expect(report.checked).toBe(2)
    expect(report.findings.map((finding) => finding.blockId)).toEqual(['0-1', '0-1'])
    expect(report.findings[0]?.snippet).toContain('300')
  })

  it('发现太多时截断并记 omitted', () => {
    const numbers = Array.from({ length: 60 }, (_, index) => String(index + 1)).join(' ')
    const report = checkAnchorBlocks([{ id: '0-1', source: numbers, rewritten: '全删了。' }])
    expect(report.findings).toHaveLength(50)
    expect(report.omitted).toBe(10)
  })
})

describe('mergeAnchorReports', () => {
  it('合并分块报告并累计 checked', () => {
    const merged = mergeAnchorReports([
      { version: ANCHOR_REPORT_VERSION, checked: 2, findings: [], omitted: 0 },
      {
        version: ANCHOR_REPORT_VERSION,
        checked: 1,
        findings: [{ kind: 'number', side: 'missing', value: '3', normalized: 'number:3' }],
        omitted: 0,
      },
    ])
    expect(merged.checked).toBe(3)
    expect(merged.findings).toHaveLength(1)
    expect(merged.version).toBe(ANCHOR_REPORT_VERSION)
  })
})
