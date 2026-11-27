import { useState } from 'react'

import type { StyleCardInput, StyleDraftMeta } from '../lib/style-api'
import { draftStyle } from '../lib/style-api'
import { Segmented } from '../motion'
import type { SegmentedItem } from '../motion'

export interface StyleDraftPanelProps {
  bookId: string
  bookTitle: string
  providerId: string
  providerName: string
  onCancel: () => void
  onDraft: (draft: StyleCardInput, meta: StyleDraftMeta) => void
}

type Mode = 'brief' | 'book'

const MODE_ITEMS: readonly SegmentedItem<Mode>[] = [
  { id: 'brief', label: '描述想要的样子' },
  { id: 'book', label: '从当前这本书学' },
]

/** AI 起草：一句描述，或者从当前这本书的开头反推写法 */
export function StyleDraftPanel(props: StyleDraftPanelProps) {
  const [mode, setMode] = useState<Mode>('brief')
  const [brief, setBrief] = useState('')
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canRun = !running && (mode === 'book' || brief.trim().length >= 4)

  const run = async (): Promise<void> => {
    setRunning(true)
    setError(null)
    try {
      const result = await draftStyle({
        ...(mode === 'brief' ? { brief: brief.trim() } : { bookId: props.bookId }),
        ...(props.providerId === '' ? {} : { providerId: props.providerId }),
      })
      props.onDraft(result.draft, result.meta)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '起草失败')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={props.onCancel}>
          ← 返回
        </button>
        <p className="text-[13px] font-medium">AI 起草风格卡</p>
      </div>

      <Segmented ariaLabel="起草方式" items={MODE_ITEMS} value={mode} onChange={setMode} />

      {mode === 'brief' ? (
        <div className="space-y-2">
          <textarea
            className="field"
            rows={5}
            maxLength={600}
            value={brief}
            placeholder={'比如：像茶馆里说书的人，句子短，爱插话，不煽情。\n再具体一点：多用动词，少用成语。'}
            onChange={(event) => setBrief(event.target.value)}
          />
          <p className="text-[11px] faint">写得越具体越准。生成的是草稿，还要你过一遍再保存。</p>
        </div>
      ) : (
        <div className="card-solid space-y-2 p-4 text-[12px] leading-6">
          <p>
            会从《{props.bookTitle}》里分布在不同位置取最多 6 段正文（自动跳过序言、目录这类），共约 6000 字，
            只发给你自己配的模型（{props.providerName}）。
          </p>
          <p className="faint">只分析「怎么写」，不摘抄原文；书名、作者名、人物名都不会写进卡里。</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary" disabled={!canRun} onClick={() => void run()}>
          {running ? '正在起草…' : '生成草稿'}
        </button>
        <span className="mono text-[11px] faint">{running ? '一般 10~30 秒' : `用 ${props.providerName}`}</span>
      </div>

      {error ? <p className="pill pill-red w-full justify-start px-3 py-2 text-xs">{error}</p> : null}
    </div>
  )
}
