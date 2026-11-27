import type { RewriteMode } from '@booktalk/core'

import { isRewriteCurrent } from '../books/chapter-source'
import type { ChapterContent } from '../books/chapter-source'
import type { RewriteVersion } from '../books/rewrite-storage'
import { readRewrite } from '../books/rewrite-storage'
import type { Logger } from '../log/logger'

export interface PreviousQuery {
  dataDir: string
  logger: Logger
  bookId: string
  chapterIdx: number
  styleId: string
  mode: RewriteMode
}

/**
 * 读上一版，只在这份结果仍然属于当前章节时才算数。
 * 读坏了也按“没有上一版”处理：能重写覆盖，别让整批崩掉。
 */
export async function readPreviousRewrite(query: PreviousQuery, chapter: ChapterContent): Promise<RewriteVersion | null> {
  let saved: RewriteVersion | null = null
  try {
    saved = await readRewrite(query.dataDir, query.bookId, query.chapterIdx, query.styleId, query.mode)
  } catch (error) {
    query.logger.warn('上一版改写结果损坏，按没有处理', {
      bookId: query.bookId,
      chapterIdx: query.chapterIdx,
      message: error instanceof Error ? error.message : String(error),
    })
  }
  if (saved === null) return null
  if (isRewriteCurrent(saved, chapter)) return saved

  query.logger.warn('忽略与当前章节不匹配的旧改写结果', {
    bookId: query.bookId,
    chapterIdx: query.chapterIdx,
    style: query.styleId,
    mode: query.mode,
  })
  return null
}
