import { useCallback, useMemo, useState } from 'react'

import { useLlmOptions } from '../hooks/use-llm-options'
import type { RewriteModeId, TryOnView } from '../lib/api'
import { runTryOn } from '../lib/api'
import type { RewriteTuning } from '../lib/tuning'
import { StylePicker, TryOnControls } from './tryon-controls'
import { TryOnResults } from './tryon-results'

export interface TryOnPanelProps {
  bookId: string
  chapterIdx: number
  /** 打开时默认勾上的风格（顶栏当前在用的那个） */
  defaultStyleId?: string | undefined
  /** 顶栏的高级设置 */
  tuning?: RewriteTuning | undefined
  /** 结果卡上的「用这个风格」 */
  onAdopt?: ((styleId: string) => void) | undefined
  onNeedSettings: () => void
}

export function TryOnPanel({ bookId, chapterIdx, defaultStyleId, tuning, onAdopt, onNeedSettings }: TryOnPanelProps) {
  const options = useLlmOptions()
  const [selected, setSelected] = useState<string[]>(() => [defaultStyleId ?? 'storyteller'])
  const [mode, setMode] = useState<RewriteModeId>('L2')
  const [maxChars, setMaxChars] = useState(900)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<TryOnView | null>(null)

  const toggle = useCallback((id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id].slice(0, 4)))
  }, [])

  const estimate = useMemo(() => {
    const provider = options.providers.find((item) => item.id === options.providerId) ?? options.providers[0]
    if (!provider || provider.priceIn === null || provider.priceOut === null || selected.length === 0) return null
    const inputTokens = Math.ceil(maxChars / 1.5) + 800
    const outputTokens = Math.ceil(maxChars / 1.2)
    const single = (inputTokens / 1_000_000) * provider.priceIn + (outputTokens / 1_000_000) * provider.priceOut
    return single * selected.length
  }, [options.providers, options.providerId, maxChars, selected.length])

  const start = async (): Promise<void> => {
    setRunning(true)
    options.setError(null)
    try {
      const data = await runTryOn(bookId, {
        chapterIdx,
        styleIds: selected,
        mode,
        maxChars,
        ...(options.providerId === '' ? {} : { providerId: options.providerId }),
        ...(tuning === undefined ? {} : { tuning }),
      })
      setResult(data)
    } catch (cause) {
      options.setError(cause instanceof Error ? cause.message : '试穿失败')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-[15px] font-semibold">挑几种说法，先看这一章的效果</h3>
        <p className="mt-1 text-xs muted">
          只改这一章开头 {maxChars} 字，最多同时比 4 种。看完点「用这个风格」，顶栏就换成它。
        </p>
      </div>

      <StylePicker styles={options.styles} selected={selected} onToggle={toggle} />

      <div className="toolbar">
        <TryOnControls
          modes={options.modes}
          mode={mode}
          onMode={setMode}
          providers={options.providers}
          providerId={options.providerId}
          onProvider={options.setProviderId}
          maxChars={maxChars}
          onMaxChars={setMaxChars}
          estimate={estimate}
          running={running}
          canRun={selected.length > 0 && options.providers.length > 0}
          onRun={() => void start()}
          onNeedSettings={onNeedSettings}
        />
      </div>

      {options.error ? <p className="pill pill-red w-full justify-start px-3 py-2 text-xs">{options.error}</p> : null}

      {result ? (
        <div className="space-y-3">
          <p className="mono text-[11px] faint">
            原文 {result.sourceChars} 字 · {result.provider.name} / {result.provider.model} · 档位 {result.mode}
          </p>
          <TryOnResults results={result.results} onAdopt={onAdopt} />
        </div>
      ) : null}
    </div>
  )
}
