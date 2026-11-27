import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { LogLevel } from './log/logger'

export interface ServerConfig {
  host: string
  port: number
  dataDir: string
  dbPath: string
  webDist: string
  concurrency: number
  /** 整本改写时同时跑几章（章级并发，和上面的任务级并发不是一回事） */
  chapterConcurrency: number
  pollMs: number
  logLevel: LogLevel
}

const LOG_LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error']

function toInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isFinite(parsed) ? parsed : fallback
}

function toLogLevel(value: string | undefined): LogLevel {
  return LOG_LEVELS.find((level) => level === value) ?? 'info'
}

/**
 * 仓库根必须与 cwd 无关：pnpm --filter 会把 cwd 设成 apps/server，
 * 若按 cwd 解析数据目录，`pnpm dev` 和 `pnpm start` 会各用一个数据库。
 * 这里从模块位置向上找 pnpm-workspace.yaml，源码运行和 dist 运行都成立。
 */
export function findRepoRoot(startDir: string): string {
  let current = startDir
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(resolve(current, 'pnpm-workspace.yaml'))) return current
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return process.cwd()
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const root = env.BOOKTALK_ROOT ?? findRepoRoot(dirname(fileURLToPath(import.meta.url)))
  const dataDir = resolve(root, env.BOOKTALK_DATA_DIR ?? 'data')
  return {
    host: env.BOOKTALK_HOST ?? '127.0.0.1',
    port: toInt(env.BOOKTALK_PORT, 8787),
    dataDir,
    dbPath: resolve(dataDir, 'booktalk.db'),
    webDist: resolve(root, 'apps', 'web', 'dist'),
    concurrency: toInt(env.BOOKTALK_CONCURRENCY, 3),
    chapterConcurrency: Math.max(1, Math.min(8, toInt(env.BOOKTALK_CHAPTER_CONCURRENCY, 3))),
    pollMs: toInt(env.BOOKTALK_POLL_MS, 400),
    logLevel: toLogLevel(env.BOOKTALK_LOG_LEVEL),
  }
}
