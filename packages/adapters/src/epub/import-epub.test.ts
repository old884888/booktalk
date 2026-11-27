import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { importEpubBuffer } from './import-epub'

interface FixtureChapter {
  id: string
  title: string
  paragraphs: string[]
  /** 直接给整章 XHTML（用于测试引文/列表/图片等复杂结构） */
  html?: string
}

interface EpubFixtureOptions {
  title?: string
  author?: string
  chapters?: FixtureChapter[]
  includeNcx?: boolean
  includeEncryption?: boolean
  broken?: boolean
  /** 往压缩包里塞二进制资源，key 是 zip 内路径 */
  images?: Record<string, Uint8Array>
}

const DEFAULT_CHAPTERS: FixtureChapter[] = [
  { id: 'c1', title: '第一章 桃园结义', paragraphs: ['话说天下大势，分久必合，合久必分。', '玄德看罢，长叹一声。'] },
  { id: 'c2', title: '第二章 怒鞭督邮', paragraphs: ['张飞大怒，提鞭便打。'] },
]

function xhtml(title: string, paragraphs: readonly string[]): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head>
<body><h1>${title}</h1>${paragraphs.map((text) => `<p>${text}</p>`).join('')}</body></html>`
}

function makeEpub(options: EpubFixtureOptions = {}): Uint8Array {
  if (options.broken) return strToU8('这不是一个 zip 文件')
  const chapters = options.chapters ?? DEFAULT_CHAPTERS
  const includeNcx = options.includeNcx ?? true
  const files: Record<string, Uint8Array> = {
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(
      `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    ),
  }
  if (options.includeEncryption) {
    files['META-INF/encryption.xml'] = strToU8('<encryption/>')
  }

  const manifest = chapters
    .map((chapter) => `<item id="${chapter.id}" href="text/${chapter.id}.xhtml" media-type="application/xhtml+xml"/>`)
    .join('')
  const spine = chapters.map((chapter) => `<itemref idref="${chapter.id}"/>`).join('')
  const ncxItem = includeNcx ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' : ''

  files['OEBPS/content.opf'] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>${options.title ?? '测试书名'}</dc:title>
    <dc:creator>${options.author ?? '测试作者'}</dc:creator>
    <dc:language>zh-CN</dc:language>
  </metadata>
  <manifest>${ncxItem}${manifest}</manifest>
  <spine${includeNcx ? ' toc="ncx"' : ''}>${spine}</spine>
</package>`)

  if (includeNcx) {
    files['OEBPS/toc.ncx'] = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <navMap>
    ${chapters
      .map(
        (chapter, index) =>
          `<navPoint id="np${index + 1}" playOrder="${index + 1}"><navLabel><text>章节：${chapter.title}</text></navLabel><content src="text/${chapter.id}.xhtml"/></navPoint>`,
      )
      .join('')}
  </navMap>
</ncx>`)
  }

  for (const chapter of chapters) {
    files[`OEBPS/text/${chapter.id}.xhtml`] = strToU8(chapter.html ?? xhtml(chapter.title, chapter.paragraphs))
  }
  for (const [path, bytes] of Object.entries(options.images ?? {})) {
    files[path] = bytes
  }

  return zipSync(files)
}

/** 生成一段足够长的正文，避免被前置页规则误杀 */
function longParagraph(times = 10): string {
  return '很久以前，海边有个小岛，岛上的人靠打鱼过日子。'.repeat(times)
}

describe('importEpubBuffer', () => {
  it('解析出书名、作者、章节与正文', () => {
    const book = importEpubBuffer(makeEpub())
    expect(book.title).toBe('测试书名')
    expect(book.author).toBe('测试作者')
    expect(book.lang).toBe('zh-CN')
    expect(book.chapters).toHaveLength(2)
    expect(book.chapters[0]?.body).toContain('分久必合')
    expect(book.chapters[0]?.body).not.toContain('第一章 桃园结义')
  })

  it('目录标题优先于正文标题', () => {
    const book = importEpubBuffer(makeEpub())
    expect(book.chapters[0]?.title).toBe('章节：第一章 桃园结义')
  })

  it('粗体/斜体保留成行内标记，嵌套只留外层', () => {
    const html = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>第一章</title></head>
<body><h1>第一章</h1><p>这是<strong>粗体</strong>和<em>斜体</em>，还有<strong>外层<em>内层</em></strong>。</p></body></html>`
    const book = importEpubBuffer(
      makeEpub({ chapters: [{ id: 'c1', title: '第一章 行内格式', paragraphs: [], html }] }),
    )
    const para = book.chapters[0]?.blocks?.find((block) => block.kind === 'para')
    expect(para?.text).toContain('**粗体**')
    expect(para?.text).toContain('*斜体*')
    expect(para?.text).toContain('**外层内层**')
  })

  it('没有 NCX 时回退到正文第一个标题', () => {
    const book = importEpubBuffer(makeEpub({ includeNcx: false }))
    expect(book.chapters[0]?.title).toBe('第一章 桃园结义')
    expect(book.chapters[0]?.level).toBe(1)
  })

  it('空白页会被跳过并计入 warning', () => {
    const chapters = [{ id: 'cover', title: '封面', paragraphs: ['短'] }, ...DEFAULT_CHAPTERS]
    const book = importEpubBuffer(makeEpub({ chapters }))
    expect(book.chapters).toHaveLength(2)
    expect(book.warnings.some((warning) => warning.includes('跳过'))).toBe(true)
  })

  it('正文完全为空的页面直接跳过，不会有 0 字章节', () => {
    const chapters = [{ id: 'blank', title: '空白页', paragraphs: [] }, ...DEFAULT_CHAPTERS]
    const book = importEpubBuffer(makeEpub({ chapters }))
    expect(book.chapters).toHaveLength(2)
    expect(book.chapters.every((chapter) => chapter.body.length > 0)).toBe(true)
  })

  it('目录页（大量链接 + 短块）会被跳过', () => {
    const links = Array.from({ length: 30 }, (_, index) => `<a href="text/c${index}.xhtml">第 ${index} 章</a>`).join('\n')
    const tocHtml = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>目录</title></head><body><div>${links}</div></body></html>`
    const chapters = [{ id: 'tocpage', title: '目录', paragraphs: [], html: tocHtml }, ...DEFAULT_CHAPTERS]
    const book = importEpubBuffer(makeEpub({ chapters }))
    expect(book.chapters).toHaveLength(2)
  })

  it('不是 zip 的文件给出明确错误码', () => {
    try {
      importEpubBuffer(makeEpub({ broken: true }))
      throw new Error('应当抛错')
    } catch (error) {
      expect((error as { code?: string }).code).toBe('E_PARSE_EPUB')
    }
  })

  it('带 DRM 的书明确拒绝，而不是尝试解析', () => {
    try {
      importEpubBuffer(makeEpub({ includeEncryption: true }))
      throw new Error('应当抛错')
    } catch (error) {
      expect((error as { code?: string }).code).toBe('E_PARSE_EPUB')
      expect((error as Error).message).toContain('DRM')
    }
  })

  it('空书名时用 fallback，不会得到 undefined', () => {
    const book = importEpubBuffer(makeEpub({ title: '' }))
    expect(book.title).toBe('未命名')
  })

  it('没有目录也没有标题时，用文档 title 而不是文件名', () => {
    const html = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>楔子</title></head><body><p>${longParagraph()}</p></body></html>`
    const book = importEpubBuffer(
      makeEpub({ includeNcx: false, chapters: [{ id: 'p1', title: '楔子', paragraphs: [], html }] }),
    )
    expect(book.chapters[0]?.title).toBe('楔子')
  })

  it('实在没有标题时给位置编号，绝不暴露 part0012 这种文件名', () => {
    const html = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>未知</title></head><body><p>${longParagraph()}</p></body></html>`
    const book = importEpubBuffer(
      makeEpub({ includeNcx: false, chapters: [{ id: 'part0012', title: 'part0012', paragraphs: [], html }] }),
    )
    expect(book.chapters[0]?.title).toBe('第 1 节')
  })

  it('复杂结构：引文、列表、图片、子标题、HTML 实体都能处理', () => {
    const rich = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>复杂</title></head>
<body>
  <h1>第一卷 风起</h1>
  <p>正文开头 &amp; 一个实体，后面还有&nbsp;空格。${longParagraph(3)}</p>
  <blockquote>这是一段引文，应该保留。</blockquote>
  <ul><li>列表第一项</li><li>列表第二项</li></ul>
  <p><img src="cover.jpg" alt="插图"/></p>
  <h2>子标题</h2>
  <p>子标题下面的正文，也不能丢。</p>
</body></html>`

    const book = importEpubBuffer(makeEpub({ chapters: [{ id: 'c1', title: '复杂', paragraphs: [], html: rich }] }))
    const chapter = book.chapters[0]
    const body = chapter?.body ?? ''

    expect(chapter?.level).toBe(1)
    expect(body).toContain('正文开头 & 一个实体')
    expect(body).toContain('这是一段引文，应该保留。')
    expect(body).toContain('列表第一项')
    expect(body).toContain('子标题')
    expect(body).toContain('子标题下面的正文，也不能丢。')
    expect(body).not.toContain('插图')
  })

  it('图片被抽成独立资源，图注保留在图片块里、不进正文', () => {
    const withFigure = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>有图</title></head>
<body>
  <h1>第一章 有图</h1>
  <p>${longParagraph(3)}</p>
  <figure><img src="../images/pic.png" alt="alt 文字"/><figcaption>图 1：小岛地图</figcaption></figure>
  <p>${longParagraph(2)}</p>
</body></html>`
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
    const book = importEpubBuffer(
      makeEpub({
        includeNcx: false,
        chapters: [{ id: 'c1', title: '有图', paragraphs: [], html: withFigure }],
        images: { 'OEBPS/images/pic.png': png },
      }),
    )

    const chapter = book.chapters[0]
    const image = chapter?.blocks?.find((block) => block.kind === 'image')
    expect(image?.text).toBe('图 1：小岛地图')
    expect(image?.asset).toBe('assets/0001-pic.png')
    expect(book.assets).toHaveLength(1)
    expect(book.assets?.[0]?.bytes.byteLength).toBe(png.byteLength)
    // 图注是图的一部分，不能被当成正文送去改写
    expect(chapter?.body).not.toContain('小岛地图')
    expect(chapter?.blocks?.some((block) => block.kind === 'para' && block.text.includes('小岛地图'))).toBe(false)
  })

  it('图片文件缺失时降级：块还在、正文不受影响、有 warning', () => {
    const html = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>缺图</title></head>
<body><p>${longParagraph(3)}</p><p><img src="../images/none.png" alt="丢了的图"/></p></body></html>`
    const book = importEpubBuffer(makeEpub({ includeNcx: false, chapters: [{ id: 'c1', title: '缺图', paragraphs: [], html }] }))

    const chapter = book.chapters[0]
    const image = chapter?.blocks?.find((block) => block.kind === 'image')
    expect(image?.asset).toBeUndefined()
    expect(image?.text).toBe('丢了的图')
    expect(book.assets ?? []).toHaveLength(0)
    expect(book.warnings.some((warning) => warning.includes('没能提取'))).toBe(true)
    expect(chapter?.body.length).toBeGreaterThan(0)
  })

  it('同一个图片被引用两次只存一份', () => {
    const html = `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>复用</title></head>
<body>
  <p>${longParagraph(3)}</p>
  <p><img src="../images/same.png" alt="一"/></p>
  <p><img src="../images/same.png" alt="二"/></p>
</body></html>`
    const book = importEpubBuffer(
      makeEpub({
        includeNcx: false,
        chapters: [{ id: 'c1', title: '复用', paragraphs: [], html }],
        images: { 'OEBPS/images/same.png': new Uint8Array([1, 2, 3]) },
      }),
    )
    const images = (book.chapters[0]?.blocks ?? []).filter((block) => block.kind === 'image')
    expect(images).toHaveLength(2)
    expect(images[0]?.asset).toBe(images[1]?.asset)
    expect(book.assets).toHaveLength(1)
  })
})
