import { describe, expect, it } from 'vitest'

import { checkCoverage, parseMarked, serializeBlocks } from './markers'

function blocksOf(input: string): { id: string; text: string }[] {
  const result = parseMarked(input)
  if (!result.ok) throw new Error(`预期解析成功，实际失败：${JSON.stringify(result.failures)}`)
  return result.blocks
}

function failuresOf(input: string): string[] {
  const result = parseMarked(input)
  if (result.ok) throw new Error('预期解析失败，实际成功')
  return result.failures.map((failure) => failure.kind)
}

describe('serializeBlocks / parseMarked 往返', () => {
  it('标准两段可往返', () => {
    const blocks = [
      { id: '1-0', text: '却说那日贾母正与众人说笑。' },
      { id: '1-1', text: '凤姐听了，只把眼皮一抬。' },
    ]
    expect(blocksOf(serializeBlocks(blocks))).toEqual(blocks)
  })

  it('多行正文不丢行，也不把空行算成新段', () => {
    const input = '@@p1-0@@ 第一行\n第二行\n\n第四行\n'
    expect(blocksOf(input)).toEqual([{ id: '1-0', text: '第一行\n第二行\n\n第四行' }])
  })

  it('CRLF 换行按同样规则解析', () => {
    expect(blocksOf('@@p0-0@@ 甲\r\n@@p0-1@@ 乙\r\n')).toEqual([
      { id: '0-0', text: '甲' },
      { id: '0-1', text: '乙' },
    ])
  })

  it('正文中间出现 @@ 不受影响（只有行首才算标记）', () => {
    expect(blocksOf('@@p0-0@@ 他说 @@p 只是符号，不是标记。')).toEqual([
      { id: '0-0', text: '他说 @@p 只是符号，不是标记。' },
    ])
  })

  it('标记后没有空格也能解析', () => {
    expect(blocksOf('@@p2-3@@紧贴正文')).toEqual([{ id: '2-3', text: '紧贴正文' }])
  })

  it('首个标记之前的多余文本会被忽略并给出 warning', () => {
    const result = parseMarked('这是模型的寒暄\n@@p0-0@@ 正文')
    if (!result.ok) throw new Error('应解析成功')
    expect(result.blocks).toHaveLength(1)
    expect(result.warnings.length).toBe(1)
  })
})

describe('parseMarked 失败路径', () => {
  it('空输入', () => {
    expect(failuresOf('   \n  ')).toEqual(['empty-input'])
  })

  it('完全没有标记', () => {
    expect(failuresOf('这只是一段普通文本，没有任何标记。')).toEqual(['no-marker'])
  })

  it('重复 id 保留第一次，并给 warning（不再判整章失败）', () => {
    const result = parseMarked('@@p0-0@@ 甲\n@@p0-0@@ 乙\n@@p0-1@@ 丙')
    if (!result.ok) throw new Error('重复 id 应可修复')
    expect(result.blocks).toEqual([
      { id: '0-0', text: '甲' },
      { id: '0-1', text: '丙' },
    ])
    expect(result.warnings.some((warning) => warning.includes('重复'))).toBe(true)
  })

  it('空段落', () => {
    expect(failuresOf('@@p0-0@@\n\n@@p0-1@@ 有内容')).toEqual(['empty-body'])
  })
})

describe('checkCoverage', () => {
  const expected = ['0-0', '0-1', '0-2']

  it('完全对齐', () => {
    const report = checkCoverage(expected, blocksOf(serializeBlocks(expected.map((id) => ({ id, text: '文' })))))
    expect(report.complete).toBe(true)
    expect(report.outOfOrder).toBe(false)
  })

  it('漏段能被抓出来', () => {
    const report = checkCoverage(expected, [
      { id: '0-0', text: '文' },
      { id: '0-2', text: '文' },
    ])
    expect(report.missing).toEqual(['0-1'])
    expect(report.complete).toBe(false)
  })

  it('加戏（多出的 id）能被抓出来', () => {
    const report = checkCoverage(['0-0'], [
      { id: '0-0', text: '文' },
      { id: '0-9', text: '模型自己加的' },
    ])
    expect(report.extra).toEqual(['0-9'])
    expect(report.complete).toBe(false)
  })

  it('重复 id 能被抓出来', () => {
    const report = checkCoverage(['0-0'], [
      { id: '0-0', text: '甲' },
      { id: '0-0', text: '乙' },
    ])
    expect(report.duplicated).toEqual(['0-0'])
  })

  it('顺序错乱能被抓出来', () => {
    const report = checkCoverage(expected, [
      { id: '0-1', text: '文' },
      { id: '0-0', text: '文' },
      { id: '0-2', text: '文' },
    ])
    expect(report.outOfOrder).toBe(true)
    expect(report.complete).toBe(true)
  })
})
