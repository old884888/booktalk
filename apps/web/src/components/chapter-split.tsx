import { useEffect, useState } from 'react'

import type { SplitCandidateView } from '../lib/chapter-split-api'
import { getSplitCandidates } from '../lib/chapter-split-api'
import { Sheet } from './sheet'

/** 章内像标题的那些行：点一下就把切点挪过去，标题顺手填好 */
function CandidateList({
  candidates,
  at,
  onPick,
}: {
  candidates: SplitCandidateView[]
  at: number
  onPick: (candidate: SplitCandidateView) => void
}) {
  if (candidates.length === 0) {
    return <p className="text-[11px] faint">没找到像标题的行。可以在下面按段落序号手动切。</p>
  }
  return (
    <ul className="card-solid max-h-[30vh] space-y-0.5 overflow-y-auto p-1">
      {candidates.map((candidate) => {
        const active = candidate.blockIndex === at
        return (
          <li key={`${candidate.blockIndex}-${candidate.title}`}>
            <button
              type="button"
              onClick={() => onPick(candidate)}
              className={`flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left ${
                active ? 'bg-[rgba(0,113,227,0.10)]' : 'hover:bg-[rgba(120,120,128,0.08)]'
              }`}
            >
              <span
                aria-hidden
                className={`mt-1.5 h-[7px] w-[7px] shrink-0 rounded-full ${active ? 'bg-[#0071e3]' : 'border border-[#c7c7cc]'}`}
              />
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium">{candidate.title}</span>
                <span className="mt-0.5 block truncate text-[11px] faint">
                  第 {candidate.blockIndex + 1} 块起 · {candidate.preview || '（后面没有正文）'}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** 切点序号 + 新章标题 + 确认按钮 */
function SplitForm({
  at,
  total,
  title,
  busy,
  error,
  valid,
  onAt,
  onTitle,
  onSubmit,
  onCancel,
}: {
  at: number
  total: number
  title: string
  busy: boolean
  error: string | null
  valid: boolean
  onAt: (value: number) => void
  onTitle: (value: string) => void
  onSubmit: () => void
  onCancel: () => void
}) {
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <span className="field-label">或者按段落序号切</span>
          <input
            type="number"
            min={1}
            max={Math.max(1, total - 1)}
            value={at}
            onChange={(event) => onAt(Number.parseInt(event.target.value, 10) || 1)}
            className="field w-[120px]"
            style={{ padding: '6px 10px', fontSize: 13 }}
          />
        </div>
        <p className="text-[11px] faint">
          新的一章从第 {at + 1} 块开始，共 {total} 块
        </p>
      </div>

      <div>
        <span className="field-label">新章节的标题</span>
        <input
          value={title}
          onChange={(event) => onTitle(event.target.value)}
          maxLength={120}
          className="field"
          style={{ padding: '6px 10px', fontSize: 13 }}
        />
      </div>

      {error === null ? null : (
        <p className="text-[11px]" style={{ color: '#d70015' }}>
          {error}
        </p>
      )}

      <div className="flex items-center gap-2">
        <button type="button" className="btn btn-primary" disabled={busy || !valid} onClick={onSubmit}>
          {busy ? '拆分中…' : '确定拆分'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          取消
        </button>
      </div>
    </>
  )
}

export interface ChapterSplitSheetProps {
  open: boolean
  bookId: string
  chapterIdx: number
  chapterTitle: string
  onClose: () => void
  /** 确认拆分：抛错就留在抽屉里显示错误 */
  onConfirm: (atBlockIndex: number, title: string) => Promise<void>
}

/**
 * 「拆章」抽屉：导入时分章切坏了（比如好几章被并进一个 4 万字的大文件），
 * 在这里把这一章按段落边界切开。切点上如果是「第五章 …」这种行，会自动把它变成新章名。
 */
export function ChapterSplitSheet(props: ChapterSplitSheetProps) {
  const { open, bookId, chapterIdx, chapterTitle, onClose, onConfirm } = props
  const [total, setTotal] = useState(0)
  const [candidates, setCandidates] = useState<SplitCandidateView[]>([])
  const [at, setAt] = useState(1)
  const [title, setTitle] = useState(`${chapterTitle}（续）`)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    void (async () => {
      try {
        const data = await getSplitCandidates(bookId, chapterIdx)
        if (cancelled) return
        setTotal(data.totalBlocks)
        setCandidates(data.candidates)
        const first = data.candidates[0]
        // 默认切在第一个「像标题」的地方；没有就切中间
        const start = first?.blockIndex ?? Math.max(1, Math.floor(data.totalBlocks / 2))
        setAt(start)
        setTitle(first?.title ?? `${chapterTitle}（续）`)
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '读取章节失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, bookId, chapterIdx, chapterTitle])

  const pick = (candidate: SplitCandidateView): void => {
    setAt(candidate.blockIndex)
    setTitle(candidate.title)
  }

  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await onConfirm(at, title.trim())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '拆分失败')
    } finally {
      setBusy(false)
    }
  }

  const valid = Number.isInteger(at) && at >= 1 && at < total && title.trim() !== ''

  return (
    <Sheet
      open={open}
      title="拆分这一章"
      hint="导入时分章切歪了？把这一章按段落边界切开，后面的章节会自动顺延编号。"
      onClose={onClose}
      widthClass="w-[560px]"
    >
      {loading ? <p className="py-8 text-center text-xs muted">读取章节…</p> : null}

      {!loading ? (
        <div className="space-y-5">
          <div className="rounded-xl px-3 py-2 text-[11px]" style={{ background: 'rgba(255,159,10,0.12)', color: '#8a4f00' }}>
            拆分会让这一章及之后章节的改写结果失效（旧结果会移到 out.stale-* 目录里，不会删掉，但界面上会变回「未改写」）。
            建议先把章节结构调好，再开始改写。
          </div>

          <div>
            <p className="field-label">建议切开的位置（这一章里像标题的行）</p>
            <CandidateList candidates={candidates} at={at} onPick={pick} />
          </div>

          <SplitForm
            at={at}
            total={total}
            title={title}
            busy={busy}
            error={error}
            valid={valid}
            onAt={setAt}
            onTitle={setTitle}
            onSubmit={() => void submit()}
            onCancel={onClose}
          />
        </div>
      ) : null}
    </Sheet>
  )
}
