import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { AppError } from '@booktalk/core'

import type { SqliteDb } from './client'

export interface MigrationResult {
  applied: string[]
  skipped: string[]
}

/**
 * 幂等迁移：按文件名排序执行 migrations/*.sql，执行过的记在 schema_migrations 里。
 * 每个文件一个事务，失败即整体回滚，不会留下半张表。
 */
export function migrate(db: SqliteDb, migrationsDir: string): MigrationResult {
  if (!existsSync(migrationsDir)) {
    throw new AppError('E_PARSE_INPUT', `找不到迁移目录：${migrationsDir}`)
  }
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)')
  const applied: string[] = []
  const skipped: string[] = []
  const seen = db.prepare('SELECT 1 AS hit FROM schema_migrations WHERE name = ?')
  const record = db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)')

  for (const file of readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort()) {
    if (seen.get(file)) {
      skipped.push(file)
      continue
    }
    const sql = readFileSync(join(migrationsDir, file), 'utf8')
    const run = db.transaction(() => {
      db.exec(sql)
      record.run(file, new Date().toISOString())
    })
    run()
    applied.push(file)
  }
  return { applied, skipped }
}

/**
 * 迁移目录在源码运行、tsx、tsup 打包三种形态下位置不同，按优先级探测。
 * 探测不到就明确报错，不要静默跳过迁移——那会导致运行到一半才发现缺表。
 */
export function resolveMigrationsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    resolve(here, '../../migrations'),
    resolve(here, '../migrations'),
    resolve(process.cwd(), 'apps/server/migrations'),
    resolve(process.cwd(), 'migrations'),
  ]
  const found = candidates.find((candidate) => existsSync(candidate))
  if (!found) {
    throw new AppError('E_PARSE_INPUT', `找不到 migrations 目录，已尝试：${candidates.join(' | ')}`)
  }
  return found
}
