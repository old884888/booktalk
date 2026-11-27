import { useState } from 'react'

import type { RewriteModeId } from '../lib/api'
import type { StyleView } from '../lib/style-api'
import { BloomSurface } from '../motion'
import { StyleDetailDialog } from './style-detail'

export interface StyleMenuProps {
  styles: StyleView[]
  styleId: string
  /** 每个风格改过本书的章数；用于「本书 N 章」标签 */
  styleUsage?: Record<string, number>
  onPick: (id: string) => void
  /** 打开风格卡管理抽屉 */
  onManage: () => void
}

/**
 * 全局风格（单选）：一颗按钮 + 点开的面板。
 * 正文不再被一排风格卡占着，但「看提示词」还是随手能点到。
 */
export function StyleMenu({ styles, styleId, styleUsage, onPick, onManage }: StyleMenuProps) {
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState<{ id: string; mode: RewriteModeId } | null>(null)
  const current = styles.find((item) => item.id === styleId) ?? styles[0]

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label="选择改写风格"
        onClick={() => setOpen((value) => !value)}
        className="btn btn-secondary btn-sm"
      >
        <span className="faint">风格</span>
        <span className="font-medium">{current?.name ?? '加载中'}</span>
        <span className="faint bloom-caret" aria-hidden>
          ▾
        </span>
      </button>

      {open ? (
        <button
          type="button"
          aria-label="收起风格面板"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-20 cursor-default"
        />
      ) : null}

      <BloomSurface
        open={open}
        className="absolute left-0 top-full z-30 mt-2 max-h-[70vh] w-[340px] overflow-y-auto rounded-2xl border border-[var(--line)] bg-white p-1.5 shadow-xl"
      >
        {styles.map((style) => {
          const used = styleUsage?.[style.id] ?? 0
          return (
            <div key={style.id} className="flex items-start gap-1 rounded-xl px-2 py-2 hover:bg-[rgba(120,120,128,0.08)]">
              <button
                type="button"
                onClick={() => {
                  onPick(style.id)
                  setOpen(false)
                }}
                className="flex min-w-0 flex-1 items-start gap-2 text-left"
              >
                <span
                  aria-hidden
                  className={`mt-1.5 h-[7px] w-[7px] shrink-0 rounded-full ${
                    style.id === styleId ? 'bg-[#0071e3]' : 'border border-[#c7c7cc]'
                  }`}
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[13px] font-medium">{style.name}</span>
                    {used > 0 ? (
                      <span
                        className="pill pill-blue shrink-0"
                        style={{ padding: '0 6px', fontSize: 10 }}
                        title={`这个风格已经给本书改过 ${used} 章`}
                      >
                        本书 {used} 章
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] faint">{style.tagline}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDetail({ id: style.id, mode: style.recommendedMode })}
                className="mt-0.5 shrink-0 text-[10px] text-[#0071e3] hover:underline"
              >
                看提示词
              </button>
            </div>
          )
        })}
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            onManage()
          }}
          className="hairline mt-1 w-full border-t px-2 py-2 text-left text-[12px] text-[#0071e3] hover:underline"
        >
          管理风格卡…
        </button>
      </BloomSurface>

      {detail ? <StyleDetailDialog styleId={detail.id} initialMode={detail.mode} onClose={() => setDetail(null)} /> : null}
    </div>
  )
}
