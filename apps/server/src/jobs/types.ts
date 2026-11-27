import type { Logger } from '../log/logger'

export const JOB_STATUSES = ['pending', 'running', 'done', 'failed', 'cancelled'] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

export const JOB_KINDS = ['demo', 'convert-book', 'rewrite-book'] as const
export type JobKind = (typeof JOB_KINDS)[number]

export const TERMINAL_STATUSES: ReadonlySet<JobStatus> = new Set<JobStatus>(['done', 'failed', 'cancelled'])

export interface JobSnapshot {
  id: string
  kind: string
  status: JobStatus
  progress: number
  attempts: number
  maxAttempts: number
  bookId: string | null
  error: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  payload: unknown
}

export interface JobContext {
  jobId: string
  kind: JobKind
  payload: unknown
  signal: AbortSignal
  logger: Logger
  /** 0~100，内部会 clamp，别传小数 */
  report(progress: number, note?: string): void
}

export type JobHandler = (ctx: JobContext) => Promise<void>

/** jobs 表的原始行（snake_case），只在 runner 内部使用 */
export interface JobRow {
  id: string
  kind: string
  book_id: string | null
  status: string
  progress: number
  attempts: number
  max_attempts: number
  payload: string
  error: string | null
  created_at: string
  started_at: string | null
  finished_at: string | null
}

export function isJobStatus(value: string): value is JobStatus {
  return JOB_STATUSES.some((status) => status === value)
}

export function isJobKind(value: string): value is JobKind {
  return JOB_KINDS.some((kind) => kind === value)
}
