import { useMemo } from 'react'

import type { BookRewriteSummaryView, ChapterStatusView, ChapterSummary } from '../lib/api'

/** 章节树的状态标与「只选未改」都从当前风格/档位的汇总里来 */
export function useChapterStatus(
  summary: BookRewriteSummaryView | null,
  chapters: readonly ChapterSummary[],
): { statusByIdx: Map<number, ChapterStatusView>; unrewrittenIdx: number[] } {
  const statusByIdx = useMemo(() => {
    const map = new Map<number, ChapterStatusView>()
    for (const item of summary?.chapters ?? []) map.set(item.idx, { status: item.status, reviewed: item.reviewed })
    return map
  }, [summary])

  const unrewrittenIdx = useMemo(
    () => chapters.map((chapter) => chapter.idx).filter((idx) => !statusByIdx.has(idx)),
    [chapters, statusByIdx],
  )

  return { statusByIdx, unrewrittenIdx }
}
