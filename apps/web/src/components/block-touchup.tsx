import { useState } from 'react'

import type { RewriteBlockView, RewriteModeId, RewriteVersionView } from '../lib/api'
import { touchupBlock, writeBlockText } from '../lib/touchup-api'

export interface BlockTouchupProps {
  bookId: string
  chapterIdx: number
  styleId: string
  mode: RewriteModeId
  block: RewriteBlockView
  /** 改完把新版本交回上层：这一页不要自己去重新拉一遍 */
  onPatched: (version: RewriteVersionView) => void
}

const QUICK = ['更口语一点', '再短一些', '意思不变，换个说法']

function ErrorLine({ error }: { error: string | null }) {
  if (error === null) return null
  return (
    <p className="mt-2 text-[11px]" style={{ color: '#d70015' }}>
      {error}
    </p>
  )
}

/** 一句话交给模型：快捷说法 + 输入框 + 三个按钮 */
function InstructionForm({
  empty,
  instruction,
  busy,
  error,
  onInstruction,
  onRun,
  onManual,
  onCancel,
}: {
  empty: boolean
  instruction: string
  busy: boolean
  error: string | null
  onInstruction: (value: string) => void
  onRun: () => void
  onManual: () => void
  onCancel: () => void
}) {
  return (
    <>
      <p className="text-[11px] faint">
        {empty
          ? '这一段漏了：让模型按原文补写，前后文会一起给它看，但不会动别的段落。'
          : '只改这一段，前后段落不动。'}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {QUICK.map((item) => (
          <button key={item} type="button" className="pill" onClick={() => onInstruction(item)}>
            {item}
          </button>
        ))}
      </div>
      <textarea
        className="field mt-2"
        rows={2}
        maxLength={500}
        value={instruction}
        placeholder="想怎么改？例如：更口语、压到一半、把人名统一成老周"
        onChange={(event) => onInstruction(event.target.value)}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || instruction.trim() === ''} onClick={onRun}>
          {busy ? '改写中…' : '让 AI 改'}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={onManual}>
          自己改
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          取消
        </button>
      </div>
      <ErrorLine error={error} />
    </>
  )
}

/** 自己动手写：直接落盘，不花 token */
function ManualForm({
  draft,
  busy,
  error,
  onDraft,
  onSave,
  onBack,
}: {
  draft: string
  busy: boolean
  error: string | null
  onDraft: (value: string) => void
  onSave: () => void
  onBack: () => void
}) {
  return (
    <>
      <p className="text-[11px] faint">直接写这一段，保存后立刻生效。</p>
      <textarea className="field mt-2" rows={5} maxLength={20_000} value={draft} onChange={(event) => onDraft(event.target.value)} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || draft.trim() === ''} onClick={onSave}>
          {busy ? '保存中…' : '保存'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          返回
        </button>
      </div>
      <ErrorLine error={error} />
    </>
  )
}

/**
 * 「只改这一段」：一句话交给模型，或者自己动手写。
 * 别段一个字都不动——所以它挂在段落上，而不是整章上。
 */
export function BlockTouchup({ bookId, chapterIdx, styleId, mode, block, onPatched }: BlockTouchupProps) {
  const empty = block.rewritten.trim() === ''
  const [open, setOpen] = useState(false)
  const [instruction, setInstruction] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** 手改模式下的草稿；null = 不在手改 */
  const [draft, setDraft] = useState<string | null>(null)
  /** 上一次改之前的正文：撤销就是把它写回去 */
  const [undo, setUndo] = useState<string | null>(null)

  const patch = async (run: () => Promise<RewriteVersionView>, previous: string, keepUndo = true): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onPatched(await run())
      // 撤销完就别再留着「撤销」：那一下已经回到原样了
      setUndo(keepUndo ? previous : null)
      setOpen(false)
      setDraft(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '这一段没改成，再试一次')
    } finally {
      setBusy(false)
    }
  }

  const target = { styleId, mode, blockId: block.id }

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        {empty ? <span className="text-[11px]" style={{ color: '#b25e00' }}>这一段还空着</span> : null}
        {undo === null ? null : (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() =>
              void patch(() => writeBlockText(bookId, chapterIdx, { ...target, text: undo }), block.rewritten, false)
            }
          >
            撤销刚才的改动
          </button>
        )}
        <button
          type="button"
          aria-expanded={open}
          className="btn btn-ghost btn-sm ml-auto"
          onClick={() => {
            setOpen((value) => !value)
            setError(null)
          }}
        >
          {empty ? '补写这段' : '改这段'}
        </button>
      </div>

      {open ? (
        <div className="mt-2 w-full rounded-xl border border-[var(--line)] px-3 py-3">
          {draft === null ? (
            <InstructionForm
              empty={empty}
              instruction={instruction}
              busy={busy}
              error={error}
              onInstruction={setInstruction}
              onRun={() =>
                void patch(
                  () => touchupBlock(bookId, chapterIdx, { ...target, instruction: instruction.trim() }),
                  block.rewritten,
                )
              }
              onManual={() => setDraft(block.rewritten)}
              onCancel={() => setOpen(false)}
            />
          ) : (
            <ManualForm
              draft={draft}
              busy={busy}
              error={error}
              onDraft={setDraft}
              onSave={() => void patch(() => writeBlockText(bookId, chapterIdx, { ...target, text: draft.trim() }), block.rewritten)}
              onBack={() => setDraft(null)}
            />
          )}
        </div>
      ) : null}
    </div>
  )
}
