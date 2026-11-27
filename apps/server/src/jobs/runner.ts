import { randomUUID } from 'node:crypto'

import { AppError, isRetriable, toAppError } from '@booktalk/core'

import type { SqliteDb } from '../db/client'
import type { Logger } from '../log/logger'
import type { JobContext, JobHandler, JobKind, JobRow, JobSnapshot } from './types'
import { isJobKind, isJobStatus, TERMINAL_STATUSES } from './types'

export interface JobRunnerOptions {
  db: SqliteDb
  logger: Logger
  handlers: Partial<Record<JobKind, JobHandler>>
  concurrency?: number
  pollMs?: number
  now?: () => number
}

const DEFAULT_CONCURRENCY = 3
const DEFAULT_POLL_MS = 400
const DEFAULT_MAX_ATTEMPTS = 3

/**
 * 任务队列：SQLite 当状态机 + 内存并发计数。
 * 不引 Redis/BullMQ，因为断点续传的关键是"状态在盘上"，不是"队列在中间件里"。
 * 原子领取用 UPDATE ... RETURNING 一条语句完成，多进程也不会重复领。
 */
export class JobRunner {
  private readonly db: SqliteDb
  private readonly logger: Logger
  private readonly handlers: Partial<Record<JobKind, JobHandler>>
  private readonly concurrency: number
  private readonly pollMs: number
  private readonly now: () => number

  private timer: NodeJS.Timeout | null = null
  private active = 0
  private idleWaiters: Array<() => void> = []
  /** 正在跑的任务 → 中止器，用于"取消"能真正停下来 */
  private readonly running = new Map<string, AbortController>()

  constructor(options: JobRunnerOptions) {
    this.db = options.db
    this.logger = options.logger
    this.handlers = options.handlers
    this.concurrency = Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY)
    this.pollMs = Math.max(20, options.pollMs ?? DEFAULT_POLL_MS)
    this.now = options.now ?? ((): number => Date.now())
  }

  private iso(): string {
    return new Date(this.now()).toISOString()
  }

  enqueue(kind: JobKind, payload: unknown = {}, maxAttempts: number = DEFAULT_MAX_ATTEMPTS): JobSnapshot {
    const id = randomUUID()
    this.db
      .prepare(
        `INSERT INTO jobs (id, kind, status, progress, attempts, max_attempts, payload, created_at)
         VALUES (?, ?, 'pending', 0, 0, ?, ?, ?)`,
      )
      .run(id, kind, maxAttempts, JSON.stringify(payload), this.iso())
    const created = this.get(id)
    if (!created) throw new AppError('E_JOB_HANDLER', '任务写入后读不出来，数据库异常')
    this.logger.info('任务入队', { jobId: id, kind })
    return created
  }

  get(id: string): JobSnapshot | null {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined
    return row ? toSnapshot(row) : null
  }

  list(limit = 20): JobSnapshot[] {
    const rows = this.db.prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?').all(limit) as JobRow[]
    return rows.map(toSnapshot)
  }

  /** 进程重启后，把卡在 running 的任务放回队列；返回被恢复的条数 */
  recoverOrphans(): number {
    const result = this.db
      .prepare(`UPDATE jobs SET status = 'pending', started_at = NULL, error = ? WHERE status = 'running'`)
      .run('进程重启，任务已自动重新入队')
    return result.changes
  }

  cancel(id: string): boolean {
    const pending = this.db
      .prepare(`UPDATE jobs SET status = 'cancelled', finished_at = ? WHERE id = ? AND status = 'pending'`)
      .run(this.iso(), id)
    if (pending.changes > 0) return true

    // 正在跑的：发中止信号，由 execute 收尾时落成 cancelled
    const controller = this.running.get(id)
    if (controller) {
      controller.abort()
      return true
    }
    return false
  }

  /** 领取并启动任务，返回本次启动的条数。测试里直接调它，不需要等定时器 */
  tick(): number {
    let started = 0
    while (this.active < this.concurrency) {
      const row = this.claim()
      if (!row) break
      started += 1
      this.launch(row)
    }
    return started
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      try {
        this.tick()
      } catch (error) {
        this.logger.error('任务轮询失败', { message: toAppError(error).message })
      }
    }, this.pollMs)
    this.timer.unref()
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    // 先 abort 再等：否则 Ctrl-C 要等当前模型请求自己跑完（可能好几分钟）
    for (const controller of this.running.values()) controller.abort()
    await this.whenIdle()
  }

  whenIdle(): Promise<void> {
    if (this.active === 0) return Promise.resolve()
    return new Promise<void>((resolve) => {
      this.idleWaiters.push(resolve)
    })
  }

  private claim(): JobRow | null {
    const row = this.db
      .prepare(
        `UPDATE jobs SET status = 'running', started_at = ?, attempts = attempts + 1
         WHERE id = (SELECT id FROM jobs WHERE status = 'pending' ORDER BY created_at LIMIT 1)
         RETURNING *`,
      )
      .get(this.iso()) as JobRow | undefined
    return row ?? null
  }

  private launch(row: JobRow): void {
    this.active += 1
    void this.execute(row).finally(() => {
      this.active -= 1
      this.settle()
    })
  }

  private settle(): void {
    if (this.active > 0) return
    const waiters = this.idleWaiters
    this.idleWaiters = []
    for (const resolve of waiters) resolve()
  }

  private async execute(row: JobRow): Promise<void> {
    const controller = new AbortController()
    this.running.set(row.id, controller)
    const kind = isJobKind(row.kind) ? row.kind : null
    const handler = kind ? this.handlers[kind] : undefined
    const jobLogger = this.logger.child({ jobId: row.id, kind: row.kind })

    const context: JobContext = {
      jobId: row.id,
      kind: kind ?? 'demo',
      payload: safeParse(row.payload),
      signal: controller.signal,
      logger: jobLogger,
      report: (progress, note) => this.report(row.id, progress, note),
    }

    try {
      if (!kind) throw new AppError('E_JOB_HANDLER', `未知任务类型：${row.kind}`)
      if (!handler) throw new AppError('E_JOB_HANDLER', `任务类型 ${kind} 没有注册处理器`)
      await handler(context)
      if (controller.signal.aborted) this.markCancelled(row.id)
      else this.finish(row.id)
      jobLogger.info('任务完成', { attempts: row.attempts })
    } catch (error) {
      // 用户取消导致的报错（请求被 abort、超时）不能当成可重试错误再排回队列
      if (controller.signal.aborted) {
        this.markCancelled(row.id)
        jobLogger.info('任务已取消')
        return
      }
      const appError = toAppError(error, 'E_JOB_HANDLER')
      const canRetry = isRetriable(appError) && row.attempts < row.max_attempts
      if (canRetry) this.requeue(row.id, appError.message)
      else this.fail(row.id, appError)
      jobLogger.error('任务失败', {
        code: appError.code,
        message: appError.message,
        attempts: row.attempts,
        retried: canRetry,
      })
    } finally {
      this.running.delete(row.id)
    }
  }

  private markCancelled(id: string): void {
    this.db.prepare(`UPDATE jobs SET status = 'cancelled', finished_at = ?, error = '用户取消' WHERE id = ?`).run(this.iso(), id)
  }

  private report(id: string, progress: number, note?: string): void {
    const clamped = Math.max(0, Math.min(100, Math.round(progress)))
    this.db.prepare('UPDATE jobs SET progress = ? WHERE id = ?').run(clamped, id)
    if (note) this.logger.debug('任务进度', { jobId: id, progress: clamped, note })
  }

  private finish(id: string): void {
    this.db.prepare(`UPDATE jobs SET status = 'done', progress = 100, finished_at = ?, error = NULL WHERE id = ?`).run(this.iso(), id)
  }

  private requeue(id: string, message: string): void {
    this.db.prepare(`UPDATE jobs SET status = 'pending', started_at = NULL, error = ? WHERE id = ?`).run(message, id)
  }

  private fail(id: string, error: AppError): void {
    this.db.prepare(`UPDATE jobs SET status = 'failed', finished_at = ?, error = ? WHERE id = ?`).run(this.iso(), `${error.code}: ${error.message}`, id)
  }
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

function toSnapshot(row: JobRow): JobSnapshot {
  return {
    id: row.id,
    kind: row.kind,
    status: isJobStatus(row.status) ? row.status : 'failed',
    progress: row.progress,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    bookId: row.book_id,
    error: row.error,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    payload: safeParse(row.payload),
  }
}

export function isTerminal(snapshot: JobSnapshot): boolean {
  return TERMINAL_STATUSES.has(snapshot.status)
}
