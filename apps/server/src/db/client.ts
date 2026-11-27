import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'

import * as schema from './schema'

export type SqliteDb = Database.Database

export interface Db {
  raw: SqliteDb
  orm: BetterSQLite3Database<typeof schema>
}

export function openDb(path: string): Db {
  const raw = new Database(path)
  // WAL：读写不互斥，长任务跑着也能查进度
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')
  raw.pragma('busy_timeout = 5000')
  const orm = drizzle(raw, { schema })
  return { raw, orm }
}

export function closeDb(db: Db): void {
  db.raw.close()
}
