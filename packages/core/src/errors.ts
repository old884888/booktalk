export const ERROR_CODES = [
  'E_PARSE_INPUT',
  'E_PARSE_EPUB',
  'E_READ_ENCODING',
  'E_CTX_BUDGET',
  'E_LLM_NOT_CONFIGURED',
  'E_LLM_REQUEST',
  'E_LLM_TIMEOUT',
  'E_LLM_PARSE',
  'E_LLM_RETRY_EXHAUSTED',
  'E_JOB_HANDLER',
  'E_JOB_CONFLICT',
  'E_NOT_FOUND',
  'E_UNKNOWN',
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

export interface AppErrorOptions {
  /** 是否值得重试：网络抖动 true，格式错误 false */
  retriable?: boolean
  cause?: unknown
  context?: Record<string, unknown>
}

/** 统一错误。禁止用裸字符串 throw，否则日志里没法聚合、没法判断该不该重试 */
export class AppError extends Error {
  readonly code: ErrorCode
  readonly retriable: boolean
  readonly context: Record<string, unknown>

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.retriable = options.retriable ?? false
    this.context = options.context ?? {}
    if (options.cause !== undefined) this.cause = options.cause
  }

  toJSON(): Record<string, unknown> {
    return { name: this.name, code: this.code, message: this.message, retriable: this.retriable, context: this.context }
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError
}

/** 只有明确标记 retriable 的 AppError 才重试；未知异常默认不重试（避免把 bug 重试成事故） */
export function isRetriable(value: unknown): boolean {
  return isAppError(value) && value.retriable
}

export function toAppError(value: unknown, fallbackCode: ErrorCode = 'E_UNKNOWN'): AppError {
  if (isAppError(value)) return value
  if (value instanceof Error) {
    return new AppError(fallbackCode, value.message, { cause: value })
  }
  return new AppError(fallbackCode, String(value))
}
