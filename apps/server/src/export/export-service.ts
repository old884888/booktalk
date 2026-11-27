import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { buildEpub } from '@booktalk/adapters'
import type { EpubAssetInput } from '@booktalk/adapters'
import { AppError, asBlockId, asChapterId, assembleChapter, assembleWholeChapter, assetsOf } from '@booktalk/core'
import type { AssembledChapter, ChapterIr, RewriteMode } from '@booktalk/core'

import { isRewriteCurrent } from '../books/chapter-source'
import { bookDir } from '../books/paths'
import type { RewriteVersion } from '../books/rewrite-storage'
import { readRewrite } from '../books/rewrite-storage'
import type { ChapterFile } from '../books/storage'
import { readChapterFile, readIndex } from '../books/storage'
import type { Logger } from '../log/logger'
import type { StyleResolver } from '../styles/resolve-style'
import { resolveStyle } from '../styles/resolve-style'
import { selectChapters } from '../services/book-rewrite'
import { exportFileName } from './export-name'

export interface ExportDeps {
  dataDir: string
  logger: Logger
  /** 有它就能用自定义风格卡；不传只认内置卡 */
  styles?: StyleResolver
  /** 测试注入用 */
  now?: () => Date
}

export interface ExportInput {
  bookId: string
  styleId: string
  mode: RewriteMode
  /** 只导出这些章；不传 = 全书 */
  chapterIdxs?: number[] | undefined
  /** 没改写过的章节：true 用原文补（默认），false 直接跳过 —— 只导"已经改好的那几章" */
  includeUnrewritten?: boolean | undefined
  /** 自定义书名，拆卷时用 */
  title?: string | undefined
  /** 整章重写的章节：是否把原文插图按近似位置插回去（默认不插） */
  looseImages?: boolean | undefined
}

export interface ExportResult {
  /** 导出批次 id，也是目录名 */
  id: string
  /** 下载时展示的文件名，如「小岛经济学·说书人版.epub」 */
  fileName?: string
  file: string
  sizeBytes: number
  chapters: number
  /** 有多少章因为没改过而保留原文 */
  fallbackChapters: number
  images: number
  missingImages: number
  createdAt: string
  title: string
  styleId: string
  mode: RewriteMode
  /** 章节范围（1 起的章节号）；空书为 null */
  range: { from: number; to: number } | null
  /** 人话范围，如「全书 187 章」「第 1–20 章」「第 1、3、5 章」 */
  scope: string
  /** 整章重写（R1/R2）的章数 */
  wholeChapters?: number
  /** 整章重写时没带出来的原文插图数 */
  droppedImages?: number
  /** 整章重写且用户选择插回时，近似插入的插图数 */
  looseImages?: boolean
  /** 磁盘上有结果、但已经对不上当前章节的章数（按原文补，导出报告里要说） */
  staleChapters?: number
  /** 结果文件损坏、只能按原文补的章数 */
  corruptChapters?: number
}

const GENERATOR = '书说 BookTalk'
const META_FILE = 'meta.json'
const EXPORTS_DIR = 'exports'

function toChapterIr(file: ChapterFile): ChapterIr {
  return {
    id: asChapterId(file.id),
    idx: file.idx,
    title: file.title,
    level: file.level,
    charCount: file.charCount,
    blocks: file.blocks.map((block) => ({ ...block, id: asBlockId(block.id) })),
  }
}

/**
 * 批次目录名用的时间戳。
 * 用 **UTC** 而不是本地时间：批次 id 是机器用的键（界面上显示的时间来自 createdAt），
 * 用本地时间会让同一毫秒在不同时区生成不同 id，CI（UTC）和本地（UTC+8）就对不上。
 */
function stampOf(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
}

/** 一章怎么装配：整章重写的走整章版，逐段的走原装配器 */
function assembleOne(chapter: ChapterIr, version: RewriteVersion | null, looseImages: boolean): AssembledChapter {
  const wholeText = version !== null && version.status !== 'failed' ? (version.text ?? '') : ''
  if (wholeText.trim() !== '') {
    return assembleWholeChapter(chapter, wholeText, { ...(looseImages ? { looseImages: true } : {}) })
  }
  return assembleChapter(chapter, version)
}

/**
 * 把某一套「风格 + 档位」的改写结果组装成一本 EPUB。
 * 可以是全书，也可以只是选中的几章——改五章就能先出一本，剩下的以后再出。
 * 每本都单独一个目录，绝不覆盖上一本。
 */
export async function exportBook(deps: ExportDeps, input: ExportInput): Promise<ExportResult> {
  const style = resolveStyle(deps.styles, input.styleId)
  if (!style) throw new AppError('E_NOT_FOUND', `没有这个风格：${input.styleId}`)

  const index = await readIndex(deps.dataDir, input.bookId)
  const wanted = selectChapters(index.chapters, input.chapterIdxs)
  const includeUnrewritten = input.includeUnrewritten !== false

  const loaded = await loadExportChapters(deps, input, wanted, includeUnrewritten)
  const chapters = loaded.chapters
  const staleChapters = loaded.stale
  const corruptChapters = loaded.corrupt

  if (chapters.length === 0) {
    throw new AppError('E_PARSE_INPUT', '选中的章节都还没有改写结果，先改写再来成书')
  }

  const assets = await loadAssets(deps.dataDir, input.bookId, assetsOf(chapters))
  const now = (deps.now ?? ((): Date => new Date()))()
  const customTitle = input.title?.trim() ?? ''
  const title = customTitle === '' ? `${index.meta.title}（${style.name}改写版）` : customTitle
  const wholeChapters = chapters.filter((chapter) => chapter.whole === true).length
  const droppedImages = chapters.reduce((sum, chapter) => sum + (chapter.droppedImages ?? 0), 0)

  const built = buildEpub({
    title,
    author: index.meta.author,
    lang: index.meta.lang,
    identifier: index.id,
    generatedAt: now.toISOString(),
    chapters,
    assets,
    notice: {
      styleName: style.name,
      mode: input.mode,
      sourceTitle: index.meta.title,
      ...(wholeChapters > 0 ? { wholeChapters, droppedImages } : {}),
      ...(staleChapters > 0 ? { staleChapters } : {}),
      ...(corruptChapters > 0 ? { corruptChapters } : {}),
    },
    generator: GENERATOR,
  })

  const result: ExportResult = {
    id: await uniqueExportId(deps.dataDir, input.bookId, `${input.styleId}-${input.mode}-${stampOf(now)}`),
    fileName: exportFileName(title),
    file: 'book.epub',
    sizeBytes: built.bytes.byteLength,
    chapters: built.chapters,
    fallbackChapters: chapters.filter((chapter) => chapter.fallbackBlocks > 0).length,
    images: built.images,
    missingImages: built.missingImages,
    createdAt: now.toISOString(),
    title,
    styleId: input.styleId,
    mode: input.mode,
    range: rangeOf(chapters),
    scope: describeScope(chapters, index.chapters.length),
    ...(wholeChapters > 0 ? { wholeChapters, droppedImages } : {}),
    ...(input.looseImages === true ? { looseImages: true } : {}),
    ...(staleChapters > 0 ? { staleChapters } : {}),
    ...(corruptChapters > 0 ? { corruptChapters } : {}),
  }

  const dir = join(bookDir(deps.dataDir, input.bookId), EXPORTS_DIR, result.id)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, result.file), built.bytes)
  await writeFile(join(dir, META_FILE), JSON.stringify(result, null, 2), 'utf8')

  deps.logger.info('导出完成', {
    bookId: input.bookId,
    id: result.id,
    chapters: result.chapters,
    fallback: result.fallbackChapters,
    images: result.images,
  })
  return result
}

interface LoadedChapters {
  chapters: AssembledChapter[]
  stale: number
  corrupt: number
}

/** 逐章装配；坏结果/对不上的旧结果都按原文补，并记下数量交给声明页 */
async function loadExportChapters(
  deps: ExportDeps,
  input: ExportInput,
  wanted: ReturnType<typeof selectChapters>,
  includeUnrewritten: boolean,
): Promise<LoadedChapters> {
  const chapters: AssembledChapter[] = []
  let stale = 0
  let corrupt = 0

  for (const summary of wanted) {
    const file = await readChapterFile(deps.dataDir, input.bookId, summary.idx)
    let saved: RewriteVersion | null = null
    try {
      saved = await readRewrite(deps.dataDir, input.bookId, summary.idx, input.styleId, input.mode)
    } catch (error) {
      corrupt += 1
      deps.logger.warn('导出时发现改写结果损坏，按原文补', {
        bookId: input.bookId,
        chapterIdx: summary.idx,
        message: error instanceof Error ? error.message : String(error),
      })
    }
    const version = saved !== null && isRewriteCurrent(saved, file) ? saved : null
    if (saved !== null && version === null) stale += 1
    const rewritten = version !== null && version.status !== 'failed'
    if (!includeUnrewritten && !rewritten) continue
    chapters.push(assembleOne(toChapterIr(file), version, input.looseImages === true))
  }

  return { chapters, stale, corrupt }
}

/** 已导出的成书列表，新的在前 */
export async function listExports(deps: Pick<ExportDeps, 'dataDir'>, bookId: string): Promise<ExportResult[]> {
  const root = join(bookDir(deps.dataDir, bookId), EXPORTS_DIR)
  let names: string[]
  try {
    names = await readdir(root)
  } catch {
    return []
  }

  const out: ExportResult[] = []
  for (const name of names) {
    try {
      const raw = await readFile(join(root, name, META_FILE), 'utf8')
      out.push(JSON.parse(raw) as ExportResult)
    } catch {
      // 没有 meta（早期导出或手工放进去的）就跳过，不影响别的
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

function rangeOf(chapters: readonly AssembledChapter[]): ExportResult['range'] {
  if (chapters.length === 0) return null
  const idxs = chapters.map((chapter) => chapter.idx)
  return { from: Math.min(...idxs) + 1, to: Math.max(...idxs) + 1 }
}

/** 章节范围的人话描述：全书 / 连续区间 / 零散几章 */
function describeScope(chapters: readonly AssembledChapter[], totalInBook: number): string {
  if (chapters.length === 0) return ''
  if (chapters.length === totalInBook) return `全书 ${totalInBook} 章`
  const nums = chapters.map((chapter) => chapter.idx + 1)
  const contiguous = nums.every((num, index) => index === 0 || num === (nums[index - 1] ?? 0) + 1)
  if (contiguous) return `第 ${nums[0]}–${nums[nums.length - 1]} 章`
  const head = nums.slice(0, 6).join('、')
  return nums.length <= 6 ? `第 ${head} 章` : `第 ${head}… 共 ${nums.length} 章`
}

/** 同一秒内导两次会撞目录名，依次加 -2 -3 */
async function uniqueExportId(dataDir: string, bookId: string, base: string): Promise<string> {
  const root = join(bookDir(dataDir, bookId), EXPORTS_DIR)
  for (let attempt = 1; attempt < 50; attempt += 1) {
    const id = attempt === 1 ? base : `${base}-${attempt}`
    try {
      await readdir(join(root, id))
    } catch {
      return id
    }
  }
  throw new AppError('E_PARSE_INPUT', '导出目录太多，先清理一下')
}

/** 图片字节从书目录读；读不到就跳过，让 buildEpub 报「图片缺失」，不影响成书 */
async function loadAssets(dataDir: string, bookId: string, paths: readonly string[]): Promise<EpubAssetInput[]> {
  const assets: EpubAssetInput[] = []
  for (const path of paths) {
    try {
      const bytes = await readFile(join(bookDir(dataDir, bookId), path))
      assets.push({ path, bytes: new Uint8Array(bytes) })
    } catch {
      // 文件不在就算了，导出报告里会体现
    }
  }
  return assets
}
