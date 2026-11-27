import type { FastifyInstance } from 'fastify'

import type { Db } from '../db/client'

export interface HealthDeps {
  db: Db
  startedAt: number
  version: string
}

export function registerHealthRoutes(app: FastifyInstance, deps: HealthDeps): void {
  app.get('/api/health', async () => {
    const rows = deps.db.raw
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
      .all() as Array<{ name: string }>
    const books = deps.db.raw.prepare('SELECT COUNT(*) AS count FROM books').get() as { count: number }
    return {
      ok: true,
      version: deps.version,
      uptimeSec: Math.round((Date.now() - deps.startedAt) / 1000),
      db: { ok: true, tables: rows.map((row) => row.name), books: books.count },
    }
  })
}
