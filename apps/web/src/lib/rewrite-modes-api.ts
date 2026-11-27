import type { RewriteModeId, RewriteStatusView } from './api'
import { request } from './http'

export interface ModeUsageView {
  mode: RewriteModeId
  status: RewriteStatusView
  reviewed: boolean
}

/** 当前章 + 当前风格下，哪些档位已经有结果 */
export async function getChapterModeUsage(
  bookId: string,
  chapterIdx: number,
  styleId: string,
): Promise<ModeUsageView[]> {
  const query = `styleId=${encodeURIComponent(styleId)}`
  const data = await request<{ modes: ModeUsageView[] }>(`/api/books/${bookId}/chapters/${chapterIdx}/rewrite-modes?${query}`)
  return data.modes
}
