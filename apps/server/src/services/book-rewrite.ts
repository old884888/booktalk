import { AppError, tuningEquals } from '@booktalk/core'
import type { RewriteMode, RewriteTuning } from '@booktalk/core'

import { isRewriteCurrent } from '../books/chapter-source'
import type { BookIndex } from '../books/storage'
import { readChapterFile, readIndex } from '../books/storage'
import type { RewriteVersion } from '../books/rewrite-storage'
import { readRewrite, rewriteDir } from '../books/rewrite-storage'
import { buildManifest, readManifest, writeManifest } from '../books/rewrite-manifest'
import type { RewriteSummaryEntry } from '../books/rewrite-manifest'
import type { Logger } from '../log/logger'
import type { ProviderStore } from '../settings/provider-store'
import type { StyleResolver } from '../styles/resolve-style'
import { resolveStyle } from '../styles/resolve-style'
import type { LlmClient, ProviderConfig } from '@booktalk/providers'
import type { RewriteDeps } from './rewrite-service'
import { rewriteChapter } from './rewrite-service'

export interface BookRewriteDeps {
  dataDir: string
  providers: ProviderStore
  logger: Logger
  /** 有它就能用自定义风格卡；不传只认内置卡 */
  styles?: StyleResolver
  /**
   * 同时改几章。默认 3：能把 274 章从两小时压到半小时左右，
   * 又不至于把 provider 直接打成 429（客户端的退避重试兜得住偶发 429）。
   */
  chapterConcurrency?: number
  clientFactory?: (config: ProviderConfig) => LlmClient
}

export interface BookRewriteInput {
  bookId: string
  styleId: string
  mode: RewriteMode
  providerId?: string | undefined
  /** true = 忽略已有结果，全部重做（改坏了还能再点一次，失败也不会覆盖上一版） */
  force?: boolean
  /** 只改这些章（0 起的 idx）；不传 = 全书 */
  chapterIdxs?: number[] | undefined
  /** 高级设置，整批共用 */
  tuning?: RewriteTuning | undefined
}

export interface BookRewriteHooks {
  onProgress: (percent: number, note: string) => void
  signal: AbortSignal
}

export interface BookRewriteSummary {
  total: number
  /** 已改好：ok，或 needs_review 但已人工复核 */
  done: number
  /** 待人工复核（未复核的 needs_review） */
  needsReview: number
  /** 已人工复核的章数（含在 done 里） */
  reviewed: number
  failed: number
  pending: number
  outputChars: number
  cost: number
  tokens: number
  /** 最近一次跑的时间 */
  lastAt: string | null
  /** 每章状态，章节树右上角的小勾靠它 */
  chapters: Array<{ idx: number; status: RewriteVersion['status']; reviewed: boolean }>
}

export interface BookRewriteResult {
  completed: number
  failed: number
  skipped: number
  /** 中途被取消：已跑完的章节照样有效 */
  aborted: boolean
}

const DEFAULT_CHAPTER_CONCURRENCY = 3

/**
 * 整本逐章改写，多章并行。
 * 关键设计：已经有合格版本的章节直接跳过——所以"重跑"天然就是"续跑"，
 * 进程崩了、用户关了页面，重新入队就会从没写完的地方接着干。
 * 并发是章级的：每章各自读写自己的文件，不共享可变状态，所以不需要锁。
 */
export async function rewriteWholeBook(
  deps: BookRewriteDeps,
  input: BookRewriteInput,
  hooks: BookRewriteHooks,
): Promise<BookRewriteResult> {
  const style = resolveStyle(deps.styles, input.styleId)
  if (!style) throw new AppError('E_NOT_FOUND', `没有这个风格：${input.styleId}`)

  const index = await readIndex(deps.dataDir, input.bookId)
  if (index.chapters.length === 0) throw new AppError('E_PARSE_INPUT', '这本书没有章节')

  const targets = selectChapters(index.chapters, input.chapterIdxs)
  if (targets.length === 0) throw new AppError('E_PARSE_INPUT', '选中的章节在这本书里不存在')
  const total = targets.length

  const workers = Math.max(1, Math.min(deps.chapterConcurrency ?? DEFAULT_CHAPTER_CONCURRENCY, total))
  const rewriteDeps = chapterDeps(deps)

  let cursor = 0
  let finished = 0
  let completed = 0
  let failed = 0
  let skipped = 0

  const runOne = async (position: number): Promise<void> => {
    const chapter = targets[position]
    if (!chapter) return
    const existing = await readSaved(deps, input.bookId, chapter.idx, input.styleId, input.mode)
    const usable = await stillMatches(deps.dataDir, input.bookId, chapter.idx, existing)
    // 高级设置换过就不能算“已完成”，否则改完强度再点整本会全部跳过
    const sameTuning = usable !== null && tuningEquals(usable.meta.tuning, input.tuning)
    if (input.force !== true && usable && sameTuning && (usable.status === 'ok' || usable.status === 'needs_review')) {
      skipped += 1
    } else {
      try {
        const version = await rewriteChapter(rewriteDeps, {
          bookId: input.bookId,
          chapterIdx: chapter.idx,
          styleId: input.styleId,
          mode: input.mode,
          ...(input.providerId ? { providerId: input.providerId } : {}),
          ...(input.tuning ? { tuning: input.tuning } : {}),
          signal: hooks.signal,
        })
        if (version.status === 'failed') failed += 1
        else completed += 1
      } catch (error) {
        // 取消导致的请求中止不算“这一章失败”
        if (hooks.signal.aborted) return
        failed += 1
        deps.logger.error('整本改写：单章异常', {
          bookId: input.bookId,
          chapterIdx: chapter.idx,
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }

    finished += 1
    const percent = Math.round((finished / total) * 100)
    hooks.onProgress(percent, `已完成 ${finished}/${total} 章 · ${chapter.title}`)
  }

  const worker = async (): Promise<void> => {
    for (;;) {
      if (hooks.signal.aborted) return
      const position = cursor
      cursor += 1
      if (position >= total) return
      try {
        await runOne(position)
      } catch (error) {
        // 单章异常不该掐掉整本；这里兜的是 readRewrite 之类的意外
        if (hooks.signal.aborted) return
        failed += 1
        finished += 1
        deps.logger.error('整本改写：章节调度异常', {
          bookId: input.bookId,
          position,
          message: error instanceof Error ? error.message : String(error),
        })
        hooks.onProgress(Math.round((finished / total) * 100), `已完成 ${finished}/${total} 章`)
      }
    }
  }

  await Promise.all(Array.from({ length: workers }, () => worker()))

  const aborted = hooks.signal.aborted
  deps.logger.info(aborted ? '整本改写被中止' : '整本改写结束', {
    bookId: input.bookId,
    total,
    workers,
    completed,
    failed,
    skipped,
  })
  return { completed, failed, skipped, aborted }
}

function chapterDeps(deps: BookRewriteDeps): RewriteDeps {
  return {
    dataDir: deps.dataDir,
    providers: deps.providers,
    logger: deps.logger,
    ...(deps.styles ? { styles: deps.styles } : {}),
    ...(deps.clientFactory ? { clientFactory: deps.clientFactory } : {}),
  }
}

/** 结果文件坏了不该让整页/整批崩掉；按“没有结果”处理，主流程会重写覆盖它 */
async function readSaved(
  deps: Pick<BookRewriteDeps, 'dataDir' | 'logger'>,
  bookId: string,
  chapterIdx: number,
  styleId: string,
  mode: RewriteMode,
): Promise<RewriteVersion | null> {
  try {
    return await readRewrite(deps.dataDir, bookId, chapterIdx, styleId, mode)
  } catch (error) {
    deps.logger.warn('改写结果损坏，按未改写处理', {
      bookId,
      chapterIdx,
      message: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}

/**
 * 老结果没有 sourceHash，读一次章节原文来确认它还是不是这一章的。
 * 新结果带 hash，结构变更时整目录已经被隔离，这里不再重复读盘。
 */
async function stillMatches(
  dataDir: string,
  bookId: string,
  chapterIdx: number,
  version: RewriteVersion | null,
): Promise<RewriteVersion | null> {
  if (version === null || version.sourceHash !== undefined) return version
  try {
    const chapter = await readChapterFile(dataDir, bookId, chapterIdx)
    return isRewriteCurrent(version, chapter) ? version : null
  } catch {
    return null
  }
}

/** 按 idx 过滤章节；不传或空数组 = 全书。顺序永远按书里的顺序，不按用户传的顺序 */
export function selectChapters(chapters: BookIndex['chapters'], idxs?: readonly number[]): BookIndex['chapters'] {
  if (!idxs || idxs.length === 0) return [...chapters]
  const wanted = new Set(idxs)
  return chapters.filter((chapter) => wanted.has(chapter.idx))
}

export async function summariseRewrite(
  deps: Pick<BookRewriteDeps, 'dataDir' | 'logger'>,
  input: { bookId: string; styleId: string; mode: RewriteMode },
): Promise<BookRewriteSummary> {
  const index: BookIndex = await readIndex(deps.dataDir, input.bookId)
  const entries = await summaryEntries(deps, input)
  const summary: BookRewriteSummary = {
    total: index.chapters.length,
    done: 0,
    needsReview: 0,
    reviewed: 0,
    failed: 0,
    pending: 0,
    outputChars: 0,
    cost: 0,
    tokens: 0,
    lastAt: null,
    chapters: [],
  }

  for (const chapter of index.chapters) {
    const entry = entries[String(chapter.idx)]
    if (entry === undefined) {
      summary.pending += 1
      continue
    }
    summary.chapters.push({ idx: chapter.idx, status: entry.status, reviewed: entry.reviewed })
    if (entry.status === 'ok') {
      summary.done += 1
    } else if (entry.status === 'needs_review') {
      if (entry.reviewed) {
        summary.done += 1
        summary.reviewed += 1
      } else {
        summary.needsReview += 1
      }
    } else {
      summary.failed += 1
    }

    summary.outputChars += entry.outputChars
    summary.cost += entry.cost
    summary.tokens += entry.tokens
    if (summary.lastAt === null || entry.createdAt > summary.lastAt) summary.lastAt = entry.createdAt
  }

  return summary
}

/**
 * 这一档的结果清单。清单在就一个文件读完；不在（首次、或条目数和文件数对不上）就现扫一遍重建。
 * 重建只在升级后第一次或文件被外部改动时发生，平时不碰结果文件。
 */
async function summaryEntries(
  deps: Pick<BookRewriteDeps, 'dataDir' | 'logger'>,
  input: { bookId: string; styleId: string; mode: RewriteMode },
): Promise<Record<string, RewriteSummaryEntry>> {
  const modeDir = rewriteDir(deps.dataDir, input.bookId, input.styleId, input.mode)
  const cached = await readManifest(modeDir)
  if (cached !== null) return cached

  const scan = await buildManifest(modeDir)
  if (scan.skipped > 0) {
    deps.logger.warn('汇总清单重建时跳过读不动的结果文件', {
      bookId: input.bookId,
      styleId: input.styleId,
      mode: input.mode,
      skipped: scan.skipped,
    })
  }
  if (Object.keys(scan.entries).length > 0) {
    // 写不进去也无所谓：这次照样按现扫的结果算，下一次再重建
    await writeManifest(modeDir, scan.entries).catch(() => undefined)
  }
  return scan.entries
}
