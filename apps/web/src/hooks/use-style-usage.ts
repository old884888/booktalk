import { useCallback, useEffect, useState } from 'react'

import { getBookStyleUsage } from '../lib/style-usage-api'

/**
 * 风格下拉框的「本书 N 章」标签：哪些风格已经改过这本书。
 * 读不到就保持空表，不影响改写主流程。
 */
export function useStyleUsage(bookId: string): { usage: Record<string, number>; refresh: () => void } {
  const [usage, setUsage] = useState<Record<string, number>>({})

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const rows = await getBookStyleUsage(bookId)
      const next: Record<string, number> = {}
      for (const row of rows) next[row.styleId] = row.chapters
      setUsage(next)
    } catch {
      // 标签是锦上添花，失败不打断书页
    }
  }, [bookId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return { usage, refresh }
}
