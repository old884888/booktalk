import type { AssembledChapter } from '@booktalk/core'
import type { Zippable } from 'fflate'
import { strToU8, zipSync } from 'fflate'

import type { EpubImageRef, EpubMeta, EpubNotice } from './package-files'
import { renderContainer, renderNav, renderNcx, renderNotice, renderOpf, renderStyle } from './package-files'
import { renderChapterPage } from './xhtml-writer'

export interface EpubAssetInput {
  /** 与章节块里的 asset 对应，形如 assets/0001-fig.png */
  path: string
  bytes: Uint8Array
}

export interface BuildEpubInput {
  title: string
  author: string
  lang: string
  identifier: string
  /** ISO8601 */
  generatedAt: string
  chapters: readonly AssembledChapter[]
  assets: readonly EpubAssetInput[]
  /** 声明页要写清楚用了什么风格、多少章没改 */
  notice: {
    styleName: string
    mode: string
    sourceTitle: string
    /** 整章重写的章数；不传就不提这一句 */
    wholeChapters?: number
    /** 整章重写时没带出来的原文插图数 */
    droppedImages?: number
    /** 旧结果与当前章节不匹配的章数 */
    staleChapters?: number
    /** 结果文件损坏、按原文补的章数 */
    corruptChapters?: number
  }
  generator?: string
}

export interface BuiltEpub {
  bytes: Uint8Array
  chapters: number
  images: number
  /** 章节里引用了、但包内没有字节的图片数（会渲染成「图片缺失」） */
  missingImages: number
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
}

const DEFAULT_GENERATOR = '书说 BookTalk'

function baseName(path: string): string {
  return path.split('/').pop() ?? path
}

/** EPUB3 的 dcterms:modified 只接受 CCYY-MM-DDThh:mm:ssZ，带毫秒会被 epubcheck 判错 */
function toEpubTime(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z$/.test(iso) ? iso.replace(/\.\d+Z$/, 'Z') : iso
}

function mediaTypeOf(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  return MIME[ext] ?? 'application/octet-stream'
}

/**
 * 组装一本可读的 EPUB3（同时带 NCX，兼容老阅读器）。
 * 纯内存操作：写盘、建目录这些事由调用方负责，core/adapters 不碰存储布局。
 */
export function buildEpub(input: BuildEpubInput): BuiltEpub {
  const generator = input.generator ?? DEFAULT_GENERATOR
  const meta: EpubMeta = {
    title: input.title,
    author: input.author,
    lang: input.lang,
    identifier: input.identifier,
    modifiedAt: toEpubTime(input.generatedAt),
    generator,
  }

  const available = new Set(input.assets.map((asset) => baseName(asset.path)))
  const chapterRefs = input.chapters.map((chapter, index) => ({
    href: `text/ch-${String(index + 1).padStart(4, '0')}.xhtml`,
    title: chapter.title,
  }))
  const imageRefs: EpubImageRef[] = input.assets.map((asset) => ({
    href: `assets/${baseName(asset.path)}`,
    mediaType: mediaTypeOf(asset.path),
  }))

  const notice: EpubNotice = {
    styleName: input.notice.styleName,
    mode: input.notice.mode,
    chapters: input.chapters.length,
    fallbackChapters: input.chapters.filter((chapter) => chapter.fallbackBlocks > 0).length,
    generatedAt: input.generatedAt,
    sourceTitle: input.notice.sourceTitle,
    ...(input.notice.wholeChapters !== undefined ? { wholeChapters: input.notice.wholeChapters } : {}),
    ...(input.notice.droppedImages !== undefined ? { droppedImages: input.notice.droppedImages } : {}),
    ...(input.notice.staleChapters !== undefined ? { staleChapters: input.notice.staleChapters } : {}),
    ...(input.notice.corruptChapters !== undefined ? { corruptChapters: input.notice.corruptChapters } : {}),
  }

  const files: Zippable = {}
  // mimetype 必须是第一个条目且不压缩，否则部分阅读器直接判为非法 EPUB
  files['mimetype'] = [strToU8('application/epub+zip'), { level: 0 }]
  files['META-INF/container.xml'] = strToU8(renderContainer())
  files['OEBPS/content.opf'] = strToU8(renderOpf(meta, chapterRefs, imageRefs))
  files['OEBPS/nav.xhtml'] = strToU8(renderNav(meta, chapterRefs))
  files['OEBPS/toc.ncx'] = strToU8(renderNcx(meta, chapterRefs))
  files['OEBPS/style.css'] = strToU8(renderStyle())
  files['OEBPS/notice.xhtml'] = strToU8(renderNotice(meta, notice))

  let missingImages = 0
  let usedImages = 0
  for (const [index, chapter] of input.chapters.entries()) {
    const href = chapterRefs[index]?.href
    if (!href) continue
    files[`OEBPS/${href}`] = strToU8(renderChapterPage(chapter, input.lang, available))
    for (const block of chapter.blocks) {
      if (block.kind === 'image' && block.asset !== null && !available.has(baseName(block.asset))) missingImages += 1
    }
  }

  for (const asset of input.assets) {
    files[`OEBPS/assets/${baseName(asset.path)}`] = asset.bytes
    usedImages += 1
  }

  return {
    bytes: zipSync(files, { level: 6 }),
    chapters: input.chapters.length,
    images: usedImages,
    missingImages,
  }
}
