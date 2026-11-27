import { parseHTML } from 'linkedom'

import type { BlockKind } from '@booktalk/core'

import { elementName, normalizeText } from './xml'
import { joinZipPath } from './zip'

export interface BlockDraft {
  kind: BlockKind
  text: string
  headingLevel: 1 | 2 | 3 | null
  /** 图片块：解析成压缩包内路径；解析不出来（外链/data:）就没有这个字段 */
  assetZipPath?: string
}

const SKIP = new Set(['script', 'style', 'head', 'nav', 'svg', 'iframe', 'noscript', 'sup'])
const HEADING_LEVEL: Record<string, 1 | 2 | 3> = { h1: 1, h2: 2, h3: 3, h4: 3, h5: 3, h6: 3 }

/**
 * 从一章 XHTML 里抽块。
 * 刻意不处理复杂布局（多栏、浮动）：EPUB 正文基本都是线性 p 序列，
 * 过拟合布局反而会在畸形文件上崩掉。
 * 图片只记路径与图注，字节由导入器统一抽出来另存。
 */
export function extractBlocks(html: string, options: { baseDir?: string } = {}): BlockDraft[] {
  const { document } = parseHTML(html)
  const body = document.querySelector('body') ?? document.documentElement
  const blocks: BlockDraft[] = []
  if (body) walk(body, blocks)
  const baseDir = options.baseDir ?? ''
  return blocks
    .filter((block) => block.kind === 'divider' || block.kind === 'image' || block.text !== '')
    .map((block) => {
      if (block.assetZipPath === undefined) return block
      const resolved = resolveZipPath(baseDir, block.assetZipPath)
      return resolved === null ? stripSource(block) : { ...block, assetZipPath: resolved }
    })
}

function stripSource(block: BlockDraft): BlockDraft {
  const { assetZipPath: _ignored, ...rest } = block
  return rest
}

function resolveZipPath(baseDir: string, src: string): string | null {
  const trimmed = src.trim()
  if (trimmed === '' || /^(https?:|data:|javascript:)/i.test(trimmed)) return null
  return joinZipPath(baseDir, trimmed)
}

function walk(node: Element, out: BlockDraft[]): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      const text = normalizeText(child.textContent ?? '')
      if (text !== '') out.push({ kind: 'para', text, headingLevel: null })
      continue
    }
    if (child.nodeType !== 1) continue

    // nodeType === 1 即 Element；DOM 类型在这一层没有更细的收窄手段
    const element = child as Element
    const name = elementName(element)
    if (SKIP.has(name)) continue
    if (emitLeaf(element, name, out)) continue
    walk(element, out)
  }
}

/**
 * 行内文本：把 <strong>/<b>、<em>/<i> 变成 `**` / `*`。
 * 不支持嵌套强调（内层降级成普通文字），保证模型和导出解析都不会遇到歧义。
 */
function inlineRaw(node: Element, depth: number): string {
  let out = ''
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      out += child.textContent ?? ''
      continue
    }
    if (child.nodeType !== 1) continue

    const element = child as Element
    const name = elementName(element)
    if (SKIP.has(name) || name === 'img') continue
    if (name === 'br') {
      out += '\n'
      continue
    }

    const inner = inlineRaw(element, depth + (name === 'strong' || name === 'b' || name === 'em' || name === 'i' ? 1 : 0))
    if (depth === 0 && (name === 'strong' || name === 'b')) {
      out += `**${inner}**`
      continue
    }
    if (depth === 0 && (name === 'em' || name === 'i')) {
      out += `*${inner}*`
      continue
    }
    out += inner
  }
  return out
}

function inlineText(element: Element): string {
  return normalizeText(inlineRaw(element, 0))
}

/** 叶子块直接产出，返回 true 表示不再往下走 */
function emitLeaf(element: Element, name: string, out: BlockDraft[]): boolean {
  const headingLevel = HEADING_LEVEL[name]
  if (headingLevel) {
    out.push({ kind: 'heading', text: inlineText(element), headingLevel })
    return true
  }
  if (name === 'hr') {
    out.push({ kind: 'divider', text: '', headingLevel: null })
    return true
  }
  if (name === 'figure') {
    const image = element.querySelector('img')
    if (image) {
      out.push(imageBlock(element, image))
      return true
    }
  }
  if (name === 'img') {
    out.push(imageBlock(null, element))
    return true
  }
  if (name === 'blockquote') {
    out.push({ kind: 'quote', text: inlineText(element), headingLevel: null })
    return true
  }
  if (name === 'li') {
    out.push({ kind: 'list', text: inlineText(element), headingLevel: null })
    return true
  }
  if (name === 'p') {
    const image = element.querySelector('img')
    // 图片段：图注（图下方那行字）当成图片块的一部分，永远不送进模型
    if (image) {
      out.push(imageBlock(element, image))
      return true
    }
    const text = inlineText(element)
    if (text !== '') out.push({ kind: 'para', text, headingLevel: null })
    return true
  }
  return false
}

/** 图注优先 figcaption，其次 paragraph 里的文字，最后退到 alt */
function imageBlock(wrapper: Element | null, image: Element): BlockDraft {
  const caption = normalizeText(wrapper?.querySelector('figcaption')?.textContent ?? '')
  const alt = normalizeText(image.getAttribute('alt') ?? '')
  const text = caption !== '' ? caption : alt
  const src = image.getAttribute('src') ?? ''
  return src === '' ? { kind: 'image', text, headingLevel: null } : { kind: 'image', text, headingLevel: null, assetZipPath: src }
}

/** 文档自带的 <title>，作为目录与标题都缺失时的兜底；"未知/目录"这类占位值不要 */
export function readDocumentTitle(html: string): string {
  const { document } = parseHTML(html)
  const title = normalizeText(document.querySelector('title')?.textContent ?? '')
  if (title === '') return ''
  if (/^(未知|无标题|untitled|unknown|contents?|toc|目录|封面|cover)$/i.test(title)) return ''
  return title.length <= 60 ? title : ''
}

/** 正文第一段如果很短，多半就是被排版成段落的标题 */
export function firstShortParagraph(blocks: readonly BlockDraft[]): string {
  for (const block of blocks) {
    if (block.kind !== 'para') continue
    const text = block.text.trim()
    if (text.length >= 2 && text.length <= 30) return text
    break
  }
  return ''
}

/** 章节正文：保留子标题文本（作为普通段落），丢图片与分隔线 */
export function blocksToBody(blocks: readonly BlockDraft[], skipHeadingIndex: number): string {
  return blocks
    .map((block, index) => (index === skipHeadingIndex ? null : block))
    .filter((block): block is BlockDraft => block !== null)
    .filter((block) => block.kind === 'para' || block.kind === 'quote' || block.kind === 'list' || block.kind === 'heading')
    .map((block) => block.text)
    .filter((text) => text !== '')
    .join('\n\n')
}
