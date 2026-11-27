import { describe, expect, it } from 'vitest'

import { contentDisposition, exportFileName } from './export-name'

describe('exportFileName', () => {
  it('用书名，不把批次 id 丢给用户', () => {
    expect(exportFileName('小岛经济学（说书人改写版）')).toBe('小岛经济学（说书人改写版）.epub')
  })

  it('非法字符替换，空标题兜底', () => {
    expect(exportFileName('卷一：渡口/风雪')).toBe('卷一：渡口_风雪.epub')
    expect(exportFileName('   ')).toBe('book.epub')
  })
})

describe('contentDisposition', () => {
  it('同时给 ASCII 兜底和 UTF-8 文件名', () => {
    const header = contentDisposition('渡口.epub', 'abc.epub')
    expect(header).toContain('filename="abc.epub"')
    expect(header).toContain(`filename*=UTF-8''${encodeURIComponent('渡口.epub')}`)
  })
})
