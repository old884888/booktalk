import { useEffect, useState } from 'react'

import type { RewriteModeId } from '../lib/api'
import type { StyleDetailView } from '../lib/style-api'
import { getStyleDetail } from '../lib/style-api'
import { Segmented } from '../motion'
import type { SegmentedItem } from '../motion'

export interface StyleDetailDialogProps {
  styleId: string
  initialMode: RewriteModeId
  onClose: () => void
}

const MODES: RewriteModeId[] = ['L1', 'L2', 'L3', 'R1', 'R2']

const MODE_ITEMS: readonly SegmentedItem<RewriteModeId>[] = MODES.map((id) => ({ id, label: id }))

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h4 className="mb-1 text-[12px] font-semibold muted">{title}</h4>
      {children}
    </section>
  )
}

function Bullets({ items }: { items: readonly string[] }) {
  return (
    <ul className="space-y-1 text-[12px] leading-6">
      {items.map((item) => (
        <li key={item}>
          <span className="mr-1 faint">·</span>
          {item}
        </li>
      ))}
    </ul>
  )
}

function PromptBlock({ prompt }: { prompt: string }) {
  return (
    <details className="card-solid p-3 text-[11px]">
      <summary className="cursor-pointer select-none">看实际发给模型的提示词（正文用占位符）</summary>
      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words faint">{prompt}</pre>
    </details>
  )
}

/** 风格卡详情：先给描述，再给"实际生效的提示词"。改卡、分享卡都从这里进 */
export function StyleDetailDialog({ styleId, initialMode, onClose }: StyleDetailDialogProps) {
  const [mode, setMode] = useState<RewriteModeId>(initialMode)
  const [data, setData] = useState<StyleDetailView | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setData(null)
    void (async () => {
      try {
        const next = await getStyleDetail(styleId, mode)
        if (!cancelled) setData(next)
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '读取风格卡失败')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [styleId, mode])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ background: 'rgba(0,0,0,0.18)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
    >
      <div
        className="card-solid max-h-[86vh] w-full max-w-3xl space-y-4 overflow-y-auto p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div>
            <h3 className="text-[16px] font-semibold">{data?.style.name ?? '风格卡'}</h3>
            <p className="mt-0.5 text-[12px] muted">{data?.style.tagline ?? '读取中…'}</p>
          </div>
          <Segmented className="ml-auto" ariaLabel="档位" items={MODE_ITEMS} value={mode} onChange={setMode} />
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            关闭
          </button>
        </div>

        {error ? <p className="pill pill-red justify-start px-3 py-2 text-xs">{error}</p> : null}

        {data ? (
          <div className="space-y-4">
            <p className="text-[13px] leading-7">{data.style.description}</p>

            <div className="grid gap-3 sm:grid-cols-2">
              <Section title="声腔（谁在讲）">
                <p className="text-[12px] leading-6">{data.style.voice}</p>
              </Section>
              <Section title="用词与句法">
                <p className="text-[12px] leading-6">{data.style.diction}</p>
              </Section>
            </div>

            <Section title="手法">
              <Bullets items={data.style.techniques} />
            </Section>
            <Section title="禁用腔调">
              <Bullets items={data.style.avoid} />
            </Section>
            <Section title="文风样例">
              <Bullets items={data.style.samples} />
            </Section>

            <PromptBlock prompt={data.systemPrompt} />
            <p className="text-[11px] faint">
              档位 {data.mode} 会改写提示词里的长度与改写要求；换档位上面的提示词会跟着变。内置卡只读，顶栏「风格 → 管理风格卡」里可以新建、复制、导入导出。
            </p>
          </div>
        ) : null}
      </div>
    </div>
  )
}
