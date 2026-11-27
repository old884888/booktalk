import { readFile } from 'node:fs/promises'

import { AppError, stripInlineMarkup } from '@booktalk/core'
import type { ChapterBlockDraft, ChapterDraft } from '@booktalk/core'

import type { ImportedAsset, ImportedBook } from '../types'
import { parsePackageDocument, readTocTitles } from './package-document'
import type { BlockDraft } from './xhtml'
import { blocksToBody, extractBlocks, firstShortParagraph, readDocumentTitle } from './xhtml'
import type { EpubFiles } from './zip'
import { dirOf, readZipText, unzipEpub } from './zip'

const ENCRYPTION = 'META-INF/encryption.xml'
/** 正文少于这个字数**且**名字像前置页时才跳过；短章节不该被误杀 */
const MIN_BODY_CHARS = 200
/** 真正读不到字的内容（纯图片页）一律跳过，没有内容可保 */
const EMPTY_BODY_CHARS = 0
/** 按文件路径/id 判断（ASCII，可包含） */
const FRONT_MATTER_PATH = /(cover|title[-_ ]?page|halftitle|copyright|colophon|dedication)/i
/** 按目录标题判断（必须整体像前置页，否则"目录学导论"这种会被误杀） */
const FRONT_MATTER_TITLE =
  /^(封面|扉页|前折页|后折页|折页|目录|版权|版权页|题记|献词|cip|contents?|copyright|cover|title ?page)$/i
/** 只搬这几类位图；SVG 里能塞脚本，先不往页面里送 */
const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif'])

export async function importEpub(path: string, titleHint?: string): Promise<ImportedBook> {
  const buffer = await readFile(path)
  return importEpubBuffer(buffer, titleHint)
}

export function importEpubBuffer(buffer: Uint8Array, titleHint?: string): ImportedBook {
  const files = unzipEpub(buffer)
  if (files.has(ENCRYPTION)) {
    throw new AppError('E_PARSE_EPUB', '这本书带 DRM 加密，本工具不支持（也不提供破解）', {
      context: { file: ENCRYPTION },
    })
  }

  const pkg = parsePackageDocument(files)
  const tocTitles = readTocTitles(files, pkg)
  const spine = pkg.spine.filter((item) => item.href !== pkg.navPath)
  const chapters: ChapterDraft[] = []
  const warnings: string[] = []
  const assets: ImportedAsset[] = []
  const assetByZipPath = new Map<string, string>()
  let skipped = 0
  let missingImages = 0

  /** 把图片字节抽出来单独存：同一个文件只存一份，名字用序号保证不撞 */
  function takeAsset(zipPath: string): string | null {
    const cached = assetByZipPath.get(zipPath)
    if (cached !== undefined) return cached
    const bytes = files.get(zipPath)
    if (!bytes) return null
    if (!IMAGE_EXT.has(extensionOf(zipPath))) return null

    const path = `assets/${String(assets.length + 1).padStart(4, '0')}-${safeBaseName(zipPath)}`
    assets.push({ path, bytes })
    assetByZipPath.set(zipPath, path)
    return path
  }

  for (const item of spine) {
    const html = readZipText(files, item.href)
    if (html === null) {
      warnings.push(`目录里列了 ${item.href}，但压缩包里没有，已跳过`)
      continue
    }

    const blocks = extractBlocks(html, { baseDir: dirOf(item.href) })
    const bodyChars = blocks.reduce((sum, block) => sum + (block.kind === 'heading' ? 0 : block.text.length), 0)
    const tocTitle = tocTitles.get(item.href)

    if (shouldSkipSpineItem({ id: item.id, href: item.href, tocTitle, html, blocks, bodyChars })) {
      skipped += 1
      continue
    }

    const headingIndex = blocks.findIndex((block) => block.kind === 'heading')
    const heading = headingIndex >= 0 ? blocks[headingIndex] : undefined
    const { blocks: draftBlocks, missing } = toDraftBlocks(blocks, headingIndex, takeAsset)
    missingImages += missing

    chapters.push({
      title: resolveTitle(tocTitle, heading?.text, readDocumentTitle(html), firstShortParagraph(blocks), chapters.length),
      level: heading?.headingLevel ?? 2,
      body: blocksToBody(blocks, headingIndex),
      blocks: draftBlocks,
      startLine: chapters.length + 1,
    })
  }

  if (chapters.length === 0) {
    throw new AppError('E_PARSE_EPUB', '解析完没有拿到任何正文，这本书的结构可能不受支持', {
      context: { spine: pkg.spine.length, skipped },
    })
  }
  if (skipped > 0) warnings.push(`跳过 ${skipped} 个空白页（封面/版权/目录等）`)
  if (assets.length > 0) warnings.push(`已保留 ${assets.length} 张图片，图片不参与改写，导出时原样放回`)
  if (missingImages > 0) warnings.push(`${missingImages} 处图片没能提取（文件缺失或格式不支持），正文不受影响`)

  return {
    title: titleHint ?? pkg.title,
    author: pkg.author,
    lang: pkg.lang,
    format: 'epub',
    chapters,
    assets,
    warnings,
  }
}

interface SpinePage {
  id: string
  href: string
  tocTitle: string | undefined
  html: string
  blocks: readonly BlockDraft[]
  bodyChars: number
}

/**
 * 三类页面不要：纯图片页（没字可保）、名字像前置页且内容很少、目录页。
 * 只有"名字像前置页 + 内容很少"才跳，不按位置猜，宁可多留一章让用户自己删。
 */
function shouldSkipSpineItem(page: SpinePage): boolean {
  if (page.bodyChars === EMPTY_BODY_CHARS) return true
  const looksFrontMatter =
    FRONT_MATTER_PATH.test(`${page.id} ${page.href}`) ||
    (page.tocTitle !== undefined && FRONT_MATTER_TITLE.test(page.tocTitle.replace(/\s/g, '').trim()))
  if (looksFrontMatter && page.bodyChars < MIN_BODY_CHARS) return true
  return looksLikeTocPage(page.html, page.blocks)
}

/** 块列表 → 章节草稿块；标题块由章节标题承担，这里剔掉避免重复 */
function toDraftBlocks(
  blocks: readonly BlockDraft[],
  headingIndex: number,
  takeAsset: (zipPath: string) => string | null,
): { blocks: ChapterBlockDraft[]; missing: number } {
  const out: ChapterBlockDraft[] = []
  let missing = 0

  for (const [index, block] of blocks.entries()) {
    if (index === headingIndex) continue
    if (block.kind !== 'image') {
      out.push({ kind: block.kind, text: block.text })
      continue
    }
    const asset = block.assetZipPath === undefined ? null : takeAsset(block.assetZipPath)
    if (asset === null) missing += 1
    out.push({
      kind: 'image',
      text: block.text,
      ...(asset !== null ? { asset } : {}),
      ...(block.assetZipPath !== undefined ? { srcRef: block.assetZipPath } : {}),
    })
  }

  return { blocks: out, missing }
}

function extensionOf(path: string): string {
  const index = path.lastIndexOf('.')
  return index === -1 ? '' : path.slice(index + 1).toLowerCase()
}

/** 图片落盘用的文件名：只要安全字符，长文件名截断，扩展名保留 */
function safeBaseName(zipPath: string): string {
  const base = zipPath.split('/').pop() ?? 'image'
  const dot = base.lastIndexOf('.')
  const stem = (dot === -1 ? base : base.slice(0, dot)).replace(/[^A-Za-z0-9_-]+/g, '-').slice(-40) || 'image'
  const ext = dot === -1 ? 'bin' : base.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '')
  return `${stem}.${ext}`
}

/** 标题优先级：目录 > 正文标题 > 文档 title > 首段短文 > 位置编号。绝不把 part0012 这种文件名暴露给用户 */
function resolveTitle(
  tocTitle: string | undefined,
  heading: string | undefined,
  documentTitle: string,
  shortParagraph: string,
  index: number,
): string {
  const candidates = [tocTitle, heading, documentTitle, shortParagraph]
  for (const candidate of candidates) {
    const trimmed = candidate?.trim()
    // 标题不能带行内标记，否则目录和页头会显示 **
    if (trimmed) return stripInlineMarkup(trimmed)
  }
  return `第 ${index + 1} 节`
}

const LINK_TAG = /<a\s/gi
const TOC_PAGE_LINKS = 20
const TOC_PAGE_BLOCK_CHARS = 40

/** 目录页特征：链接特别多，而且每块都只是一行标题 */
function looksLikeTocPage(html: string, blocks: readonly { text: string }[]): boolean {
  const links = (html.match(LINK_TAG) ?? []).length
  if (links < TOC_PAGE_LINKS || blocks.length < 5) return false
  const total = blocks.reduce((sum, block) => sum + block.text.length, 0)
  return total / blocks.length < TOC_PAGE_BLOCK_CHARS
}

export type { EpubFiles }
