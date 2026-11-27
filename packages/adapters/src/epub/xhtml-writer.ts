import { parseInline } from '@booktalk/core'
import type { AssembledBlock, AssembledChapter } from '@booktalk/core'

/** XML 转义：正文里出现 & < > 是常态，漏一个整本书就打不开 */
export function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * 行内标记 → `<strong>` / `<em>`。
 * 只认成对的 `**` / `*`；没闭合的按普通字符输出，不会毁掉整段。
 */
export function renderInline(text: string): string {
  return parseInline(text)
    .map((run) => {
      const content = escapeXml(run.text)
      if (run.bold && run.italic) return `<strong><em>${content}</em></strong>`
      if (run.bold) return `<strong>${content}</strong>`
      if (run.italic) return `<em>${content}</em>`
      return content
    })
    .join('')
}

const HEADING_TAG: Record<1 | 2 | 3, string> = { 1: 'h1', 2: 'h2', 3: 'h3' }

/** 一个 xhtml 文档的骨架；title 与 body 由调用方给 */
export function renderXhtml(title: string, body: string, lang: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(lang)}" lang="${escapeXml(lang)}">
<head>
<meta charset="utf-8"/>
<title>${escapeXml(title)}</title>
<link rel="stylesheet" type="text/css" href="../style.css"/>
</head>
<body>
${body}
</body>
</html>
`
}

function assetName(asset: string): string {
  return asset.split('/').pop() ?? asset
}

function renderBlock(block: AssembledBlock, title: string, available: ReadonlySet<string>): string {
  if (block.kind === 'heading') {
    // 章标题单独渲染，正文里重复的那一块跳过
    if (block.text.trim() === title.trim()) return ''
    return `<h3 class="subheading">${renderInline(block.text)}</h3>`
  }
  if (block.kind === 'image') {
    const name = block.asset === null ? null : assetName(block.asset)
    if (name === null || !available.has(name)) return `<p class="missing">〔图片缺失〕</p>`
    const caption = block.text.trim() === '' ? '' : `<figcaption>${escapeXml(block.text)}</figcaption>`
    return `<figure class="image"><img src="../assets/${escapeXml(name)}" alt="${escapeXml(block.text)}"/>${caption}</figure>`
  }
  if (block.kind === 'divider') return '<hr class="divider"/>'
  if (block.kind === 'quote') return `<blockquote><p>${renderInline(block.text)}</p></blockquote>`
  if (block.kind === 'list') return `<p class="list">${renderInline(block.text)}</p>`
  if (block.kind === 'footnote') return `<p class="footnote">${renderInline(block.text)}</p>`
  return `<p>${renderInline(block.text)}</p>`
}

/** 一章的正文页：章标题 + 按原顺序排好的块；available 是实际打进包里的图片名 */
export function renderChapterPage(chapter: AssembledChapter, lang: string, available: ReadonlySet<string>): string {
  const heading = `<${HEADING_TAG[chapter.level]} class="chapter-title">${escapeXml(chapter.title)}</${HEADING_TAG[chapter.level]}>`
  const body = chapter.blocks
    .map((block) => renderBlock(block, chapter.title, available))
    .filter((html) => html !== '')
    .join('\n')
  return renderXhtml(chapter.title, `${heading}\n${body}`, lang)
}
