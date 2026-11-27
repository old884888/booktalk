import { useCallback, useMemo, useRef, useState } from 'react'

export interface ChapterSelection {
  selected: ReadonlySet<number>
  count: number
  /** 排好序的 idx，直接发给接口 */
  idxs: number[]
  isSelected: (idx: number) => boolean
  /** extend = 按住 shift 点：按区间连选 */
  toggle: (idx: number, extend?: boolean) => void
  selectAll: () => void
  clear: () => void
  /** 只选还没改过的那些章 */
  selectOnly: (idxs: readonly number[]) => void
}

/**
 * 章节多选。idx 是 0..total-1 的连续整数，所以区间选择直接按下标来。
 * 藏在这一层是为了让章节树只管渲染，业务面板只管拿 idxs。
 */
export function useChapterSelection(total: number): ChapterSelection {
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set())
  const anchor = useRef<number | null>(null)

  const toggle = useCallback(
    (idx: number, extend = false): void => {
      setSelected((prev) => {
        const next = new Set(prev)
        const shouldSelect = !prev.has(idx)
        const from = extend && anchor.current !== null ? Math.min(anchor.current, idx) : idx
        const to = extend && anchor.current !== null ? Math.max(anchor.current, idx) : idx
        for (let cursor = from; cursor <= to; cursor += 1) {
          if (shouldSelect) next.add(cursor)
          else next.delete(cursor)
        }
        return next
      })
      anchor.current = idx
    },
    [],
  )

  const selectAll = useCallback(() => {
    setSelected(new Set(Array.from({ length: total }, (_, index) => index)))
    anchor.current = null
  }, [total])

  const clear = useCallback(() => {
    setSelected(new Set())
    anchor.current = null
  }, [])

  const selectOnly = useCallback((idxs: readonly number[]) => {
    setSelected(new Set(idxs))
    anchor.current = null
  }, [])

  const idxs = useMemo(() => [...selected].sort((a, b) => a - b), [selected])

  return {
    selected,
    count: selected.size,
    idxs,
    isSelected: (idx: number) => selected.has(idx),
    toggle,
    selectAll,
    clear,
    selectOnly,
  }
}
