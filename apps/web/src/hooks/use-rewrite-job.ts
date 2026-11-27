import { useCallback, useEffect, useRef, useState } from 'react'

import type { BookRewriteSummaryView, JobSnapshot, RewriteModeId } from '../lib/api'
import { cancelJob, getBookRewriteSummary, getJob, startBookRewrite } from '../lib/api'
import type { RewriteTuning } from '../lib/tuning'

const ACTIVE = new Set(['pending', 'running'])

/**
 * 跑批过程中多久刷一次章节汇总。
 * 进度条走的是 job 快照，而「完成 N / 未改 M」来自汇总接口——
 * 只在开跑和结束时拉，就会出现「进度 71%、完成 0」这种自相矛盾的画面。
 */
const SUMMARY_REFRESH_MS = 3_000

export interface RewriteJobInput {
  bookId: string
  styleId: string
  mode: RewriteModeId
  providerId: string
  /** 高级设置，整批共用 */
  tuning: RewriteTuning
  /** 有任务结束时通知外面（刷新标记、章节结果） */
  onFinished: () => void
}

export interface RewriteJobState {
  job: JobSnapshot | null
  summary: BookRewriteSummaryView | null
  running: boolean
  error: string | null
  /** 每跑完一批就自增，用来让"当前章结果"重新拉一次 */
  finishedTick: number
  start: (options: { chapters?: number[]; force: boolean }) => Promise<void>
  cancel: () => void
}

/**
 * 一批改写任务的「提交 → 轮询 → 收尾」。
 * 和界面解耦：换成单章、整本、还是选中的几章，都只是 chapters 传不传的区别。
 */
export function useRewriteJob(input: RewriteJobInput): RewriteJobState {
  const { bookId, styleId, mode, providerId, tuning, onFinished } = input
  const [job, setJob] = useState<JobSnapshot | null>(null)
  const [summary, setSummary] = useState<BookRewriteSummaryView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [finishedTick, setFinishedTick] = useState(0)
  const running = job !== null && ACTIVE.has(job.status)
  // 回调每次渲染都是新函数，用 ref 兜住，免得把轮询定时器反复重建
  const notify = useRef(onFinished)
  notify.current = onFinished

  const refreshSummary = useCallback(async (): Promise<void> => {
    try {
      setSummary(await getBookRewriteSummary(bookId, styleId, mode))
    } catch {
      // 读不到就算了，别打断改写
    }
  }, [bookId, styleId, mode])

  /** 上次刷汇总的时刻。放 ref 里：轮询每 1.5s 重建一次 effect，局部变量会被重置 */
  const lastSummaryAt = useRef(0)

  useEffect(() => {
    setSummary(null)
    void refreshSummary()
  }, [refreshSummary])

  useEffect(() => {
    if (!job || !ACTIVE.has(job.status)) return
    const timer = setInterval(() => {
      void (async () => {
        try {
          const next = await getJob(job.id)
          setJob(next)
          if (!ACTIVE.has(next.status)) {
            await refreshSummary()
            setFinishedTick((value) => value + 1)
            notify.current()
            return
          }
          // 还在跑：隔几秒把「完成 N」跟上，别让它停在开跑前那个数
          if (Date.now() - lastSummaryAt.current >= SUMMARY_REFRESH_MS) {
            lastSummaryAt.current = Date.now()
            await refreshSummary()
          }
        } catch {
          // 轮询失败等下一次
        }
      })()
    }, 1_500)
    return () => clearInterval(timer)
  }, [job, refreshSummary])

  const start = useCallback(
    async (options: { chapters?: number[]; force: boolean }): Promise<void> => {
      setError(null)
      try {
        setJob(
          await startBookRewrite(bookId, {
            styleId,
            mode,
            tuning,
            ...(providerId === '' ? {} : { providerId }),
            ...(options.force ? { force: true } : {}),
            ...(options.chapters !== undefined && options.chapters.length > 0 ? { chapters: options.chapters } : {}),
          }),
        )
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '启动失败')
      }
    },
    [bookId, styleId, mode, providerId, tuning],
  )

  const cancel = useCallback(() => {
    if (job) void cancelJob(job.id)
  }, [job])

  return { job, summary, running, error, finishedTick, start, cancel }
}
