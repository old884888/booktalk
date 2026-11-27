import type { ReactNode } from 'react'

import { useSegmentThumb } from './use-segment-thumb'

export interface SegmentedItem<T extends string = string> {
  id: T
  label: ReactNode
  title?: string | undefined
}

export interface SegmentedProps<T extends string> {
  items: readonly SegmentedItem<T>[]
  value: T
  onChange: (id: T) => void
  className?: string | undefined
  /** 每格等宽：抽屉里的档位行用得上 */
  stretch?: boolean | undefined
  ariaLabel?: string | undefined
}

/**
 * 图二：分段切换的白色药丸。前缘先冲、后缘追上，到位后后缘多走不到一像素再放开。
 * 白底不再挂在选中项上，而是下面那条独立的 .seg-thumb。
 */
export function Segmented<T extends string>(props: SegmentedProps<T>) {
  const { items, value, onChange, className = '', stretch = false, ariaLabel } = props
  const index = Math.max(
    0,
    items.findIndex((item) => item.id === value),
  )
  const itemKey = items.map((item) => item.id).join('|')
  const { trackRef, thumbRef } = useSegmentThumb(index, itemKey)

  return (
    <div
      ref={trackRef}
      className={`seg ${stretch ? 'w-full' : ''} ${className}`.trim()}
      role="group"
      aria-label={ariaLabel}
    >
      <div ref={thumbRef} aria-hidden className="seg-thumb" />
      {items.map((item) => {
        const active = item.id === value
        return (
          <button
            key={item.id}
            type="button"
            className={`seg-item ${stretch ? 'flex-1 whitespace-nowrap' : ''}`.trim()}
            data-active={active}
            aria-pressed={active}
            title={item.title}
            onClick={() => onChange(item.id)}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}
