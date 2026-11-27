import { escapeXml } from './xhtml-writer'

export interface EpubChapterRef {
  href: string
  title: string
}

export interface EpubImageRef {
  href: string
  mediaType: string
}

export interface EpubMeta {
  title: string
  author: string
  lang: string
  /** urn 里用的稳定标识（书 id） */
  identifier: string
  /** ISO8601，EPUB3 要求的 dcterms:modified */
  modifiedAt: string
  generator: string
}

export interface EpubNotice {
  styleName: string
  mode: string
  chapters: number
  fallbackChapters: number
  generatedAt: string
  sourceTitle: string
  /** 整章重写的章数；老调用方不传就不提这一句 */
  wholeChapters?: number
  /** 整章重写时没带出来的原文插图数 */
  droppedImages?: number
  /** 磁盘上的结果与当前章节对不上的章数 */
  staleChapters?: number
  /** 结果文件损坏、只能按原文补的章数 */
  corruptChapters?: number
}

export function renderContainer(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`
}

/** EPUB3 包文件；同时挂 NCX，老阅读器（Calibre、旧 Kindle 转换器）也能认出目录 */
export function renderOpf(meta: EpubMeta, chapters: readonly EpubChapterRef[], images: readonly EpubImageRef[]): string {
  const manifestChapters = chapters
    .map((chapter, index) => `<item id="ch${index + 1}" href="${chapter.href}" media-type="application/xhtml+xml"/>`)
    .join('\n')
  const manifestImages = images
    .map((image, index) => `<item id="img${index + 1}" href="${image.href}" media-type="${image.mediaType}"/>`)
    .join('\n')
  const spine = chapters.map((_, index) => `<itemref idref="ch${index + 1}"/>`).join('\n')

  return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${escapeXml(meta.lang)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">urn:booktalk:${escapeXml(meta.identifier)}</dc:identifier>
<dc:title>${escapeXml(meta.title)}</dc:title>
<dc:creator>${escapeXml(meta.author)}</dc:creator>
<dc:language>${escapeXml(meta.lang)}</dc:language>
<meta property="dcterms:modified">${escapeXml(meta.modifiedAt)}</meta>
<meta name="generator" content="${escapeXml(meta.generator)}"/>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
<item id="notice" href="notice.xhtml" media-type="application/xhtml+xml"/>
${manifestChapters}
${manifestImages}
</manifest>
<spine toc="ncx">
<itemref idref="notice"/>
${spine}
</spine>
</package>
`
}

export function renderNav(meta: EpubMeta, chapters: readonly EpubChapterRef[]): string {
  const items = chapters
    .map((chapter) => `<li><a href="${chapter.href}">${escapeXml(chapter.title)}</a></li>`)
    .join('\n')
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(meta.lang)}" lang="${escapeXml(meta.lang)}">
<head><meta charset="utf-8"/><title>目录</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
<nav epub:type="toc" id="toc">
<h1>目录</h1>
<ol>
${items}
</ol>
</nav>
</body>
</html>
`
}

export function renderNcx(meta: EpubMeta, chapters: readonly EpubChapterRef[]): string {
  const points = chapters
    .map(
      (chapter, index) =>
        `<navPoint id="np${index + 1}" playOrder="${index + 1}"><navLabel><text>${escapeXml(chapter.title)}</text></navLabel><content src="${chapter.href}"/></navPoint>`,
    )
    .join('\n')
  return `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head>
<meta name="dtb:uid" content="urn:booktalk:${escapeXml(meta.identifier)}"/>
<meta name="dtb:depth" content="1"/>
</head>
<docTitle><text>${escapeXml(meta.title)}</text></docTitle>
<navMap>
${points}
</navMap>
</ncx>
`
}

/** 中文竖排不折腾，只把行高、首行缩进、图注、引用这些排顺 */
export function renderStyle(): string {
  return `@charset "utf-8";
html { font-size: 100%; }
body {
  font-family: "Songti SC", "SimSun", "Noto Serif SC", "Source Han Serif SC", serif;
  line-height: 1.85;
  margin: 0 5%;
  text-align: justify;
}
h1, h2, h3 { font-family: "PingFang SC", "Microsoft YaHei", sans-serif; line-height: 1.4; }
.chapter-title { margin: 0 0 1.4em; font-size: 1.5em; }
.subheading { margin: 1.6em 0 0.8em; font-size: 1.15em; }
p { margin: 0 0 0.9em; text-indent: 2em; }
p.list { padding-left: 1em; text-indent: 0; }
p.footnote { font-size: 0.9em; color: #555; text-indent: 0; }
p.missing { text-align: center; color: #888; text-indent: 0; }
blockquote { margin: 1em 2em; padding-left: 0.8em; border-left: 3px solid #d0d0d0; color: #444; }
blockquote p { text-indent: 0; }
figure.image { margin: 1.4em 0; text-align: center; text-indent: 0; }
figure.image img { max-width: 100%; max-height: 80vh; }
figcaption { margin-top: 0.5em; font-size: 0.9em; color: #666; text-indent: 0; }
hr.divider { margin: 1.6em auto; width: 30%; border: 0; border-top: 1px solid #ccc; }
nav#toc ol { list-style: none; padding-left: 0; }
nav#toc li { margin: 0.5em 0; }
`
}

/** 声明页：AI 改写必须自己说清楚，别让读者以为是原作者写的 */
export function renderNotice(meta: EpubMeta, notice: EpubNotice): string {
  const whole = notice.wholeChapters ?? 0
  const dropped = notice.droppedImages ?? 0
  const imageLine =
    whole > 0
      ? `<p>其中 ${whole} 章为「整章重写」，${dropped > 0 ? `原文里 ${dropped} 张插图未带入` : '插图按近似位置插入'}。</p>`
      : ''
  const stale = notice.staleChapters ?? 0
  const corrupt = notice.corruptChapters ?? 0
  const problems: string[] = []
  if (stale > 0) problems.push(`${stale} 章旧改写结果与当前章节不匹配`)
  if (corrupt > 0) problems.push(`${corrupt} 章结果文件损坏`)
  const integrityLine = problems.length > 0 ? `<p>${problems.join('；')}，这些章已按原文保留。</p>` : ''

  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(meta.lang)}" lang="${escapeXml(meta.lang)}">
<head><meta charset="utf-8"/><title>关于这本书</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
<h1 class="chapter-title">关于这本书</h1>
<p>《${escapeXml(meta.title)}》的正文由 AI 依据原书《${escapeXml(notice.sourceTitle)}》改写而成，风格为「${escapeXml(notice.styleName)}」，改写档位 ${escapeXml(notice.mode)}。</p>
<p>全书 ${notice.chapters} 章，其中 ${notice.fallbackChapters} 章保留了原文（尚未改写或改写未通过校验）。图片取自原书，未作任何改动或翻译。</p>
${imageLine}
${integrityLine}
<p>AI 改写可能与原书在语气、细节、逻辑上存在出入，仅供个人阅读与学习，不代表原作者观点，也不得用于商业分发。</p>
<p class="footnote">由 ${escapeXml(meta.generator)} 生成于 ${escapeXml(notice.generatedAt)}。</p>
</body>
</html>
`
}
