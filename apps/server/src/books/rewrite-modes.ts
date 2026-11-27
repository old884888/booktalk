import { REWRITE_MODES } from '@booktalk/core'
import type { RewriteMode, RewriteStatus } from '@booktalk/core'

import type { ChapterContent } from './chapter-source'
import { isRewriteCurrent } from './chapter-source'
import type { RewriteVersion } from './rewrite-storage'
import { readRewrite } from './rewrite-storage'

export interface ModeUsage {
  mode: RewriteMode
  status: RewriteStatus
  reviewed: boolean
}

/**
 * 当前这一章、当前风格下，哪些档位已经有结果。
 * 给顶栏 L1/L2/L3/重写/重构 打小圆点用；按章读取，不做全盘扫描。
 */
export async function readChapterModeUsage(
  dataDir: string,
  bookId: string,
  chapterIdx: number,
  styleId: string,
  chapter: ChapterContent,
): Promise<ModeUsage[]> {
  const rows: ModeUsage[] = []
  for (const mode of REWRITE_MODES) {
    let version: RewriteVersion | null
    try {
      version = await readRewrite(dataDir, bookId, chapterIdx, styleId, mode)
    } catch {
      // 单个档位的结果文件坏了，不影响其它档位的标记
      continue
    }
    if (version === null || !isRewriteCurrent(version, chapter)) continue
    rows.push({ mode, status: version.status, reviewed: version.meta.reviewedAt !== undefined })
  }
  return rows
}
