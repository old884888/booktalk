export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }

export type LogFields = Record<string, unknown>

export interface Logger {
  debug(message: string, fields?: LogFields): void
  info(message: string, fields?: LogFields): void
  warn(message: string, fields?: LogFields): void
  error(message: string, fields?: LogFields): void
  child(bindings: LogFields): Logger
}

export interface LoggerOptions {
  level?: LogLevel
  bindings?: LogFields
  sink?: (line: string) => void
  now?: () => number
}

const SECRET_PREFIX = /sk-[A-Za-z0-9_-]{6,}/g
const SECRET_FIELD = /("(?:api_?key|apiKey|authorization|Authorization)"\s*:\s*")[^"]*"/g

/** 日志脱敏：Key 永远不进日志，哪怕调用方手滑传了 */
export function redactSecrets(line: string): string {
  return line.replace(SECRET_PREFIX, 'sk-****').replace(SECRET_FIELD, '$1****"')
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? 'info'
  const bindings = options.bindings ?? {}
  const sink = options.sink ?? ((line: string): void => void process.stdout.write(`${line}\n`))
  const now = options.now ?? ((): number => Date.now())

  const write = (entryLevel: LogLevel, message: string, fields?: LogFields): void => {
    if (LEVEL_ORDER[entryLevel] < LEVEL_ORDER[level]) return
    const record = {
      ts: new Date(now()).toISOString(),
      level: entryLevel,
      msg: message,
      ...bindings,
      ...fields,
    }
    sink(redactSecrets(JSON.stringify(record)))
  }

  return {
    debug: (message, fields) => write('debug', message, fields),
    info: (message, fields) => write('info', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    error: (message, fields) => write('error', message, fields),
    child: (extra) => createLogger({ level, bindings: { ...bindings, ...extra }, sink, now }),
  }
}
