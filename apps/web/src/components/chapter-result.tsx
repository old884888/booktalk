import { useEffect, useRef, useState } from 'react'

import type { ChapterFile, RewriteModeId, RewriteVersionView } from '../lib/api'
import { getRewrite, reviewRewrite } from '../lib/api'
import { RewriteResult } from './rewrite-result'

export interface ChapterResultProps {
  bookId: string
  chapterIdx: number
  /** 原章（含图片块），用来在「通读」里把插图放回原位 */
  chapter: ChapterFile | null
  styleId: string
  mode: RewriteModeId
  /** 外部改动后自增，用来重新拉一次 */
  revision: number
  /** 这一章有没有改写结果，用来给上层显示提示 */
  onLoaded?: (hasResult: boolean) => void
  /** 空态里的「改这一章」；不传就只提示 */
  onRewrite?: (() => void) | undefined
  /** 复核盖章后通知外面刷新章节树与汇总 */
  onChanged?: (() => void) | undefined
  busy?: boolean | undefined
}

/** 空态：这一章还没改，给个直接开改的按钮 */
function NoResultYet({ busy, onRewrite }: { busy: boolean; onRewrite: (() => void) | undefined }) {
  return (
    <div className="rounded-xl px-3 py-10 text-center" style={{ background: 'rgba(120,120,128,0.06)' }}>
      <p className="text-[13px] muted">这一章还没改写。</p>
      <p className="mt-1 text-[11px] faint">改完原文还在，随时能切回「原文」对照。</p>
      {onRewrite === undefined ? null : (
        <button type="button" className="btn btn-primary btn-sm mt-4" disabled={busy} onClick={onRewrite}>
          {busy ? '改写中…' : '改这一章'}
        </button>
      )}
    </div>
  )
}

/** 当前章的改写结果：有就展示通读/对照，没有就给个直接开改的按钮 */
export function ChapterResult({
  bookId,
  chapterIdx,
  chapter,
  styleId,
  mode,
  revision,
  onLoaded,
  onRewrite,
  onChanged,
  busy,
}: ChapterResultProps) {
  const [version, setVersion] = useState<RewriteVersionView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)
  // 回调不该触发重新拉取，用 ref 兜住，别让 effect 依赖它
  const notify = useRef(onLoaded)
  notify.current = onLoaded

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    void (async () => {
      try {
        const saved = await getRewrite(bookId, chapterIdx, styleId, mode)
        if (cancelled) return
        setVersion(saved)
        notify.current?.(saved !== null)
      } catch (cause) {
        if (cancelled) return
        setVersion(null)
        setError(cause instanceof Error ? cause.message : '读取改写结果失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [bookId, chapterIdx, styleId, mode, revision])

  const toggleReview = async (reviewed: boolean): Promise<void> => {
    if (version === null) return
    setReviewing(true)
    setReviewError(null)
    try {
      const next = await reviewRewrite(bookId, chapterIdx, { styleId, mode, reviewed })
      setVersion(next)
      onChanged?.()
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : '复核状态保存失败')
    } finally {
      setReviewing(false)
    }
  }

  if (loading) return <p className="py-8 text-center text-xs muted">读取这一章的改写结果…</p>
  if (error !== null) {
    return (
      <div className="rounded-xl px-3 py-10 text-center" style={{ background: 'rgba(255,59,48,0.06)' }}>
        <p className="text-[13px]" style={{ color: '#d70015' }}>
          这一章的改写结果读不出来
        </p>
        <p className="mt-1 text-[11px] faint">{error}</p>
        <p className="mt-2 text-[11px] faint">可以重跑这一章，或者切到别的档位看看。</p>
      </div>
    )
  }
  if (!version) return <NoResultYet busy={busy === true} onRewrite={onRewrite} />
  return (
    <RewriteResult
      version={version}
      sourceBlocks={chapter?.blocks ?? null}
      reviewing={reviewing}
      reviewError={reviewError}
      onReview={onChanged !== undefined ? (reviewed) => void toggleReview(reviewed) : undefined}
      onPatched={setVersion}
    />
  )
}
