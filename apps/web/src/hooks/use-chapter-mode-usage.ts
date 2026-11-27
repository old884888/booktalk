import { useEffect, useState } from 'react'

import type { ModeUsageView } from '../lib/rewrite-modes-api'
import { getChapterModeUsage } from '../lib/rewrite-modes-api'

/** 顶栏档位小圆点：当前章 + 当前风格下，各档位是否已经有结果 */
export function useChapterModeUsage(
  bookId: string,
  chapterIdx: number | null,
  styleId: string,
  revision: number,
): Record<string, ModeUsageView> {
  const [usage, setUsage] = useState<Record<string, ModeUsageView>>({})

  useEffect(() => {
    if (chapterIdx === null) {
      setUsage({})
      return
    }
    let cancelled = false
    setUsage({})
    void (async () => {
      try {
        const rows = await getChapterModeUsage(bookId, chapterIdx, styleId)
        if (cancelled) return
        const next: Record<string, ModeUsageView> = {}
        for (const row of rows) next[row.mode] = row
        setUsage(next)
      } catch {
        // 圆点只是提示，读不到不影响改写
      }
    })()
    return () => {
      cancelled = true
    }
  }, [bookId, chapterIdx, styleId, revision])

  return usage
}
