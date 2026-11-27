import { useState } from 'react'

import type { ModeView, ProviderView, RewriteModeId } from '../lib/api'
import type { StyleView } from '../lib/style-api'
import { ModelPicker } from './model-picker'
import { StyleDetailDialog } from './style-detail'

export interface StylePickerProps {
  styles: StyleView[]
  selected: string[]
  onToggle: (id: string) => void
  /** 单选（改写/成书）用圆点；多选（试看）用方框 */
  multi?: boolean
}

export function StylePicker({ styles, selected, onToggle, multi = true }: StylePickerProps) {
  const [detail, setDetail] = useState<{ id: string; mode: RewriteModeId } | null>(null)
  const marker = multi ? 'rounded-[5px]' : 'rounded-full'

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {styles.map((style) => {
          const active = selected.includes(style.id)
          return (
            <div
              key={style.id}
              role="button"
              tabIndex={0}
              onClick={() => onToggle(style.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onToggle(style.id)
                }
              }}
              className={`card card-hover relative cursor-pointer p-4 pr-12 text-left ${active ? 'ring-2 ring-[rgba(0,113,227,0.45)]' : ''}`}
              style={active ? { background: 'rgba(0,113,227,0.06)' } : undefined}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-semibold">{style.name}</span>
                <span
                  className={`flex h-4 w-4 items-center justify-center border text-[9px] text-white ${marker} ${
                    active ? 'border-[#0071e3] bg-[#0071e3]' : 'border-[#c7c7cc]'
                  }`}
                >
                  {active ? '✓' : ''}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-5 muted">{style.tagline}</p>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  setDetail({ id: style.id, mode: style.recommendedMode })
                }}
                className="absolute bottom-2.5 right-3 text-[10px] text-[#0071e3] hover:underline"
              >
                看提示词
              </button>
            </div>
          )
        })}
      </div>

      {detail ? (
        <StyleDetailDialog styleId={detail.id} initialMode={detail.mode} onClose={() => setDetail(null)} />
      ) : null}
    </>
  )
}

export interface TryOnControlsProps {
  modes: ModeView[]
  mode: RewriteModeId
  onMode: (mode: RewriteModeId) => void
  providers: ProviderView[]
  providerId: string
  onProvider: (id: string) => void
  maxChars: number
  onMaxChars: (chars: number) => void
  estimate: number | null
  running: boolean
  canRun: boolean
  onRun: () => void
  onNeedSettings: () => void
}

const LENGTHS = [600, 900, 1_200]

export function TryOnControls(props: TryOnControlsProps) {
  const { modes, mode, onMode, providers, providerId, onProvider, maxChars, onMaxChars, estimate, running, canRun, onRun } =
    props

  return (
    <div className="space-y-4">
      <div>
        <p className="field-label">改写档位</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {modes.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onMode(item.id)}
              className={`rounded-2xl border p-3 text-left text-[11px] leading-5 transition ${
                mode === item.id
                  ? 'border-[rgba(0,113,227,0.45)] bg-[rgba(0,113,227,0.06)]'
                  : 'border-[var(--line)] bg-white/60 hover:bg-white'
              }`}
            >
              <span className="block mono text-xs font-semibold">{item.short}</span>
              <span className="muted">{item.label.split('：')[1] ?? item.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <span className="field-label">模型</span>
          <ModelPicker
            providers={providers}
            value={providerId}
            onChange={onProvider}
            widthClass="w-[220px]"
            showModel
          />
        </div>

        <label className="text-xs">
          <span className="field-label">片段长度</span>
          <select
            value={maxChars}
            onChange={(event) => onMaxChars(Number(event.target.value))}
            className="field"
            style={{ width: 120 }}
          >
            {LENGTHS.map((length) => (
              <option key={length} value={length}>
                {length} 字
              </option>
            ))}
          </select>
        </label>

        <button type="button" disabled={!canRun || running} onClick={onRun} className="btn btn-primary">
          {running ? '正在试看…' : '开始试看'}
        </button>

        {providers.length === 0 ? (
          <button type="button" onClick={props.onNeedSettings} className="btn btn-ghost">
            先去配置模型
          </button>
        ) : null}

        <span className="ml-auto mono text-[11px] faint">
          {estimate === null ? '未配置价目' : `约 ¥${estimate.toFixed(4)}`}
        </span>
      </div>
    </div>
  )
}
