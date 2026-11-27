import { useEffect, useState } from 'react'

import { estimatePercent } from '../lib/estimate-progress'

const TICK_MS = 250

/**
 * 单章改写的“进度”：没有真实回报，只能按耗时估。
 * 结束或失败时 active 变 false，进度归零并隐藏。
 */
export function useRewriteProgress(active: boolean): number {
  const [percent, setPercent] = useState(0)

  useEffect(() => {
    if (!active) {
      setPercent(0)
      return
    }
    const startedAt = Date.now()
    setPercent(estimatePercent(0))
    const timer = setInterval(() => {
      setPercent(estimatePercent(Date.now() - startedAt))
    }, TICK_MS)
    return () => clearInterval(timer)
  }, [active])

  return percent
}
