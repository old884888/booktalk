import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { AppError } from '@booktalk/core'
import type { RewriteMode, RewriteTuning } from '@booktalk/core'

import { buildApp } from './app'
import { loadConfig } from './config'
import { openDb } from './db/client'
import { migrate, resolveMigrationsDir } from './db/migrate'
import { jobHandlers } from './jobs/handlers'
import { JobRunner } from './jobs/runner'
import type { JobHandler, JobKind } from './jobs/types'
import { createLogger } from './log/logger'
import { rewriteWholeBook } from './services/book-rewrite'
import { createKeyCipher, loadOrCreateSecret } from './settings/crypto'
import { ProviderStore } from './settings/provider-store'
import { StyleStore } from './styles/style-store'

const VERSION = '0.9.4'

const config = loadConfig()
const logger = createLogger({ level: config.logLevel, bindings: { scope: 'server' } })

mkdirSync(dirname(config.dbPath), { recursive: true })
const db = openDb(config.dbPath)
const migration = migrate(db.raw, resolveMigrationsDir())
logger.info('数据库就绪', { db: config.dbPath, applied: migration.applied.length, skipped: migration.skipped.length })

const secret = await loadOrCreateSecret(config.dataDir)
const providers = new ProviderStore(db.raw, createKeyCipher(secret))
const styles = new StyleStore(db.raw)

interface RewriteBookPayload {
  bookId?: string
  styleId?: string
  mode?: RewriteMode
  providerId?: string
  force?: boolean
  chapters?: number[]
  tuning?: RewriteTuning
}

const rewriteBookHandler: JobHandler = async (ctx) => {
  const payload = ctx.payload as RewriteBookPayload
  if (!payload.bookId || !payload.styleId || !payload.mode) {
    throw new AppError('E_JOB_HANDLER', '整本改写任务缺少 bookId / styleId / mode')
  }
  const result = await rewriteWholeBook(
    {
      dataDir: config.dataDir,
      providers,
      logger: logger.child({ scope: 'book-rewrite' }),
      chapterConcurrency: config.chapterConcurrency,
      styles,
    },
    {
      bookId: payload.bookId,
      styleId: payload.styleId,
      mode: payload.mode,
      ...(payload.providerId ? { providerId: payload.providerId } : {}),
      ...(payload.force === true ? { force: true } : {}),
      ...(Array.isArray(payload.chapters) ? { chapterIdxs: payload.chapters } : {}),
      ...(payload.tuning ? { tuning: payload.tuning } : {}),
    },
    { onProgress: ctx.report, signal: ctx.signal },
  )
  ctx.logger.info('整本改写收尾', { ...result, concurrency: config.chapterConcurrency })
  if (result.aborted) return
  // 一章都没成功不能报“跑完了”：用户会以为书已经改好，实际全是原文
  if (result.completed === 0 && result.failed > 0) {
    throw new AppError('E_JOB_HANDLER', `整本改写失败：${result.failed} 章都没有通过，先检查模型和 Key，再重跑`, {
      retriable: false,
    })
  }
}

const handlers: Partial<Record<JobKind, JobHandler>> = { ...jobHandlers, 'rewrite-book': rewriteBookHandler }

const runner = new JobRunner({
  db: db.raw,
  logger: logger.child({ scope: 'runner' }),
  handlers,
  concurrency: config.concurrency,
  pollMs: config.pollMs,
})

const recovered = runner.recoverOrphans()
if (recovered > 0) logger.warn('发现上次未跑完的任务，已重新入队', { recovered })
runner.start()

const app = await buildApp({
  config,
  db,
  runner,
  logger: logger.child({ scope: 'http' }),
  version: VERSION,
  providers,
  styles,
})

/**
 * 开发时 tsx watch 重启会和上一个进程抢端口。
 * 这里退避重试几次，避免"改一行代码服务就没了"。
 */
async function listenWithRetry(attempts = 5): Promise<void> {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await app.listen({ host: config.host, port: config.port })
      return
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code !== 'EADDRINUSE' || attempt === attempts) throw error
      logger.warn('端口被占用，稍后重试', { port: config.port, attempt })
      await new Promise<void>((resolve) => setTimeout(resolve, 400 * attempt))
    }
  }
}

await listenWithRetry()
logger.info('服务已启动', { url: `http://${config.host}:${config.port}` })

let shuttingDown = false
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true
  logger.warn('收到退出信号，正在收敛', { signal })
  try {
    await app.close()
    await runner.stop()
  } finally {
    db.raw.close()
  }
  process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
