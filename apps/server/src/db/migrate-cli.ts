import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

import { loadConfig } from '../config'
import { createLogger } from '../log/logger'
import { openDb } from './client'
import { migrate, resolveMigrationsDir } from './migrate'

const config = loadConfig()
const logger = createLogger({ level: config.logLevel, bindings: { scope: 'migrate' } })

mkdirSync(dirname(config.dbPath), { recursive: true })
const db = openDb(config.dbPath)
try {
  const result = migrate(db.raw, resolveMigrationsDir())
  logger.info('数据库迁移完成', {
    db: config.dbPath,
    applied: result.applied,
    skipped: result.skipped.length,
  })
} finally {
  db.raw.close()
}
