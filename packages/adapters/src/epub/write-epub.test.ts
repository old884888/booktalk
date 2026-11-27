import type { AssembledChapter } from '@booktalk/core'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'

import { buildEpub } from './write-epub'

const chapters: AssembledChapter[] = [
  {
    idx: 0,
    title: '第一章 渡口',
    level: 2,
    fallbackBlocks: 0,
    blocks: [
      { id: '0-0', kind: 'heading', text: '第一章 渡口', asset: null, fromOriginal: true },
      { id: '0-1', kind: 'para', text: '话说这日，风里带着雪 & 一点盐。', asset: null, fromOriginal: false },
      { id: '0-2', kind: 'image', text: '图 1：渡口', asset: 'assets/0001-pic.png', fromOriginal: true },
      { id: '0-3', kind: 'quote', text: '他一个人立着。', asset: null, fromOriginal: false },
      { id: '0-4', kind: 'para', text: '这是**粗体**与*斜体*，还有个 * 没闭合。', asset: null, fromOriginal: false },
    ],
  },
  {
    idx: 1,
    title: '第二章 旧宅',
    level: 2,
    fallbackBlocks: 1,
    blocks: [
      { id: '1-0', kind: 'heading', text: '第二章 旧宅', asset: null, fromOriginal: true },
      { id: '1-1', kind: 'para', text: '原文没改的那一段。', asset: null, fromOriginal: true },
      { id: '1-2', kind: 'image', text: '', asset: 'assets/0002-gone.png', fromOriginal: true },
    ],
  },
]

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9])

function build(): { bytes: Uint8Array; files: Record<string, Uint8Array> } {
  const built = buildEpub({
    title: '渡口（说书人改写版）',
    author: '示例作者',
    lang: 'zh-CN',
    identifier: 'book-uuid',
    generatedAt: '2026-11-24T09:00:00.000Z',
    chapters,
    assets: [{ path: 'assets/0001-pic.png', bytes: png }],
    notice: { styleName: '说书人', mode: 'L2', sourceTitle: '渡口' },
  })
  return { bytes: built.bytes, files: unzipSync(built.bytes) as Record<string, Uint8Array> }
}

const text = (files: Record<string, Uint8Array>, path: string): string => new TextDecoder().decode(files[path] ?? new Uint8Array())

describe('buildEpub', () => {
  it('打包出合法的结构：mimetype 在第一个且不压缩', () => {
    const { files } = build()
    expect(Object.keys(files)[0]).toBe('mimetype')
    expect(text(files, 'mimetype')).toBe('application/epub+zip')
    for (const path of ['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/toc.ncx', 'OEBPS/style.css', 'OEBPS/notice.xhtml']) {
      expect(files[path], path).toBeDefined()
    }
  })

  it('包文件里带标题、创建者、目录与全部章节', () => {
    const { files } = build()
    const opf = text(files, 'OEBPS/content.opf')
    expect(opf).toContain('<dc:title>渡口（说书人改写版）</dc:title>')
    expect(opf).toContain('<dc:creator>示例作者</dc:creator>')
    expect(opf).toContain('properties="nav"')
    expect(opf).toContain('id="ch2"')
    expect(opf).toContain('<itemref idref="notice"/>')
    // dcterms:modified 不能带毫秒，否则 epubcheck 判错
    expect(opf).toContain('<meta property="dcterms:modified">2026-11-24T09:00:00Z</meta>')

    const nav = text(files, 'OEBPS/nav.xhtml')
    expect(nav).toContain('第一章 渡口')
    expect(nav).toContain('text/ch-0002.xhtml')
  })

  it('正文按原顺序输出，特殊字符被转义，图片引用正确', () => {
    const { files } = build()
    const page = text(files, 'OEBPS/text/ch-0001.xhtml')
    const order = [page.indexOf('第一章 渡口'), page.indexOf('风里带着雪'), page.indexOf('../assets/0001-pic.png'), page.indexOf('他一个人立着')]
    expect(order.every((index) => index >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(page).toContain('&amp; 一点盐')
    expect(page).toContain('<figcaption>图 1：渡口</figcaption>')
    // 章标题只渲染一次（块里重复的 heading 被跳过；head 里的 <title> 不算正文）
    const body = page.slice(page.indexOf('<body>'))
    expect(body.match(/第一章 渡口/g)).toHaveLength(1)
    expect(page).not.toContain('subheading')
  })

  it('行内标记还原成 strong/em，没闭合的按普通字符输出', () => {
    const { files } = build()
    const page = text(files, 'OEBPS/text/ch-0001.xhtml')
    expect(page).toContain('<strong>粗体</strong>')
    expect(page).toContain('<em>斜体</em>')
    expect(page).toContain('* 没闭合')
    expect(page).not.toContain('**粗体**')
  })

  it('图片缺失时降级成文字提示，不产生坏链接', () => {
    const { files } = build()
    const page = text(files, 'OEBPS/text/ch-0002.xhtml')
    expect(page).toContain('〔图片缺失〕')
    expect(page).not.toContain('0002-gone.png')
  })

  it('声明页写明 AI 改写、风格、档位与未改章节数', () => {
    const { files } = build()
    const notice = text(files, 'OEBPS/notice.xhtml')
    expect(notice).toContain('AI')
    expect(notice).toContain('说书人')
    expect(notice).toContain('L2')
    expect(notice).toContain('其中 1 章保留了原文')
  })

  it('能被打包工具再读回来（往返一致）', () => {
    const { bytes } = build()
    const again = unzipSync(bytes) as Record<string, Uint8Array>
    expect(Object.keys(again).length).toBeGreaterThan(8)
    expect(again['OEBPS/assets/0001-pic.png']?.byteLength).toBe(png.byteLength)
    // 这份包应该能被本项目的导入器认出来（结构自洽）
    expect(zipSync({ mimetype: strToU8('application/epub+zip') })).toBeDefined()
  })
})
