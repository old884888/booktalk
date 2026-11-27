import { describe, expect, it } from 'vitest'

import { openDb } from './client'
import { migrate, resolveMigrationsDir } from './migrate'

describe('migrate', () => {
  it('首次建表，二次执行幂等跳过', () => {
    const db = openDb(':memory:')
    const dir = resolveMigrationsDir()
    const first = migrate(db.raw, dir)
    expect(first.applied.length).toBeGreaterThan(0)
    expect(first.skipped).toHaveLength(0)

    const second = migrate(db.raw, dir)
    expect(second.applied).toHaveLength(0)
    expect(second.skipped).toEqual(first.applied)
    db.raw.close()
  })

  it('八张业务表都在', () => {
    const db = openDb(':memory:')
    migrate(db.raw, resolveMigrationsDir())
    const rows = db.raw
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
      .all() as Array<{ name: string }>
    const tables = rows.map((row) => row.name)
    for (const expected of ['books', 'chapters', 'jobs', 'chapter_runs', 'entities', 'glossary', 'stylecards', 'providers']) {
      expect(tables).toContain(expected)
    }
    db.raw.close()
  })

  it('找不到迁移目录时明确报错', () => {
    const db = openDb(':memory:')
    expect(() => migrate(db.raw, '不存在的目录')).toThrowError(/找不到迁移目录/)
    db.raw.close()
  })
})
