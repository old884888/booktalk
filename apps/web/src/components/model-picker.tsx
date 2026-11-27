import { useState } from 'react'

import type { ProviderView } from '../lib/api'
import { BloomSurface } from '../motion'

export interface ModelPickerProps {
  providers: ProviderView[]
  value: string
  onChange: (id: string) => void
  /** 触发按钮宽度类，窄的用 w-[158px] */
  widthClass?: string | undefined
  /** 列表里是否带 model id（试看要看清是哪个模型） */
  showModel?: boolean | undefined
  /** 没配模型时的兜底入口 */
  onNeedSettings?: (() => void) | undefined
  ariaLabel?: string | undefined
}

/**
 * 模型选择：按钮本身就是触发器，列表从它左下角长出来。
 * 原生 `<select>` 的下拉是系统画的，改不动圆角和入场，所以这里自己做一个。
 */
export function ModelPicker({
  providers,
  value,
  onChange,
  widthClass = 'w-[158px]',
  showModel = false,
  onNeedSettings,
  ariaLabel = '改写模型',
}: ModelPickerProps) {
  const [open, setOpen] = useState(false)
  const current = providers.find((item) => item.id === value) ?? providers[0]

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((previous) => !previous)}
        className={`btn btn-secondary btn-sm model-trigger ${widthClass}`}
      >
        <span className="min-w-0 truncate">{current?.name ?? '（未配置模型）'}</span>
        <span className="faint bloom-caret shrink-0" aria-hidden>
          ▾
        </span>
      </button>

      {open ? (
        <button
          type="button"
          aria-label="收起模型列表"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-20 cursor-default"
        />
      ) : null}

      <BloomSurface
        open={open}
        className="absolute left-0 top-full z-30 mt-2 w-[264px] rounded-2xl border border-[var(--line)] bg-white p-1.5 shadow-xl"
      >
        <ul role="listbox" aria-label={ariaLabel}>
          {providers.map((provider) => {
            const active = provider.id === current?.id
            return (
              <li key={provider.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(provider.id)
                    setOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left hover:bg-[rgba(120,120,128,0.08)]"
                >
                  <span
                    aria-hidden
                    className={`h-[7px] w-[7px] shrink-0 rounded-full ${
                      active ? 'bg-[#0071e3]' : 'border border-[#c7c7cc]'
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{provider.name}</span>
                    {showModel ? <span className="mono block truncate text-[10px] faint">{provider.model}</span> : null}
                  </span>
                </button>
              </li>
            )
          })}
          {providers.length === 0 ? (
            <li className="px-2 py-2 text-[11px] faint">还没有配置模型</li>
          ) : null}
        </ul>

        {onNeedSettings ? (
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              onNeedSettings()
            }}
            className="hairline mt-1 w-full border-t px-2 py-2 text-left text-[12px] text-[#0071e3] hover:underline"
          >
            打开模型设置…
          </button>
        ) : null}
      </BloomSurface>
    </div>
  )
}
