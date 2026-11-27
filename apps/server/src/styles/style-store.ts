import { randomUUID } from 'node:crypto'

import { AppError, REWRITE_MODES, STYLE_PRESETS } from '@booktalk/core'
import type { RewriteMode, StyleCard } from '@booktalk/core'
import { z } from 'zod'

import type { SqliteDb } from '../db/client'

export const STYLE_SOURCES = ['preset', 'custom', 'imported'] as const
export type StyleSource = (typeof STYLE_SOURCES)[number]

/** 列表用的轻量视图：够画卡片，也有"能不能改" */
export interface StyleSummary {
  id: string
  name: string
  tagline: string
  description: string
  recommendedMode: RewriteMode
  techniques: readonly string[]
  avoid: readonly string[]
  samples: readonly string[]
  source: StyleSource
  /** 内置卡只读；自定义的能改能删 */
  editable: boolean
}

/** 分享文件：一个自包含的小包，别人导入就能用 */
export const STYLE_PACKAGE_FORMAT = 'booktalk.stylecard'
export const STYLE_PACKAGE_VERSION = 1

const CARD_LIMITS = { techniques: 12, avoid: 12, samples: 8 } as const

export const styleCardInputSchema = z.object({
  name: z.string().trim().min(1).max(30),
  tagline: z.string().trim().min(1).max(60),
  description: z.string().trim().min(1).max(400),
  voice: z.string().trim().min(1).max(400),
  diction: z.string().trim().min(1).max(400),
  techniques: z.array(z.string().trim().min(1).max(200)).min(1).max(CARD_LIMITS.techniques),
  avoid: z.array(z.string().trim().min(1).max(200)).max(CARD_LIMITS.avoid).default([]),
  samples: z.array(z.string().trim().min(1).max(400)).min(1).max(CARD_LIMITS.samples),
  recommendedMode: z.enum([...REWRITE_MODES]).default('L2'),
})

export type StyleCardInput = z.infer<typeof styleCardInputSchema>

const packageSchema = z.object({
  format: z.literal(STYLE_PACKAGE_FORMAT),
  version: z.number().int().positive(),
  card: styleCardInputSchema,
})

interface StyleRow {
  id: string
  name: string
  spec: string
  source: string
  builtin: number
}

function presetCards(): StyleCard[] {
  return [...STYLE_PRESETS]
}

function toSummary(card: StyleCard, source: StyleSource): StyleSummary {
  return {
    id: card.id,
    name: card.name,
    tagline: card.tagline,
    description: card.description,
    recommendedMode: card.recommendedMode,
    techniques: card.techniques,
    avoid: card.avoid,
    samples: card.samples,
    source,
    editable: source !== 'preset',
  }
}

/**
 * 风格卡仓库：内置卡在代码里（只读），自定义卡在 SQLite 里。
 * 解析一律先查内置再查库，所以「旧书里引用了内置卡」永远还能跑。
 */
export class StyleStore {
  private readonly db: SqliteDb

  constructor(db: SqliteDb) {
    this.db = db
  }

  list(): StyleSummary[] {
    const presets = presetCards().map((card) => toSummary(card, 'preset'))
    const customs = this.rows().map((row) => toSummary(this.fromRow(row), this.sourceOf(row)))
    return [...presets, ...customs]
  }

  get(id: string): StyleCard | null {
    const preset = presetCards().find((card) => card.id === id)
    if (preset) return preset
    const row = this.row(id)
    return row ? this.fromRow(row) : null
  }

  /** 列表里那一条（带 source/editable），不存在返回 null */
  summary(id: string): StyleSummary | null {
    const preset = presetCards().find((card) => card.id === id)
    if (preset) return toSummary(preset, 'preset')
    const row = this.row(id)
    return row ? toSummary(this.fromRow(row), this.sourceOf(row)) : null
  }

  create(input: unknown, source: StyleSource = 'custom'): StyleSummary {
    const card = styleCardInputSchema.parse(input)
    this.assertNameFree(card.name)
    const id = `c-${randomUUID().slice(0, 8)}`
    this.db
      .prepare('INSERT INTO stylecards (id, name, spec, source, builtin) VALUES (?, ?, ?, ?, 0)')
      .run(id, card.name, JSON.stringify(card), source)
    return toSummary({ id, ...card }, source)
  }

  update(id: string, input: unknown): StyleSummary {
    const row = this.requireEditable(id)
    const card = styleCardInputSchema.parse(input)
    if (card.name.toLowerCase() !== row.name.toLowerCase()) this.assertNameFree(card.name)
    this.db.prepare('UPDATE stylecards SET name = ?, spec = ? WHERE id = ?').run(card.name, JSON.stringify(card), id)
    return toSummary({ id, ...card }, this.sourceOf(row))
  }

  remove(id: string): void {
    this.requireEditable(id)
    this.db.prepare('DELETE FROM stylecards WHERE id = ?').run(id)
  }

  /** 复制任意一张卡（内置也能复制）成自定义卡，改内置卡的姿势就是"复制再改" */
  duplicate(id: string): StyleSummary {
    const source = this.get(id)
    if (!source) throw new AppError('E_NOT_FOUND', '没有这张风格卡')

    const baseName = `${source.name} 副本`
    const card: StyleCardInput = {
      name: this.freeName(baseName),
      tagline: source.tagline,
      description: source.description,
      voice: source.voice,
      diction: source.diction,
      techniques: [...source.techniques],
      avoid: [...source.avoid],
      samples: [...source.samples],
      recommendedMode: source.recommendedMode,
    }
    return this.create(card, 'custom')
  }

  /** 导出成分享文件（只带配方，不带任何书稿） */
  toPackage(id: string): { format: string; version: number; card: StyleCardInput } {
    const card = this.get(id)
    if (!card) throw new AppError('E_NOT_FOUND', '没有这张风格卡')
    return {
      format: STYLE_PACKAGE_FORMAT,
      version: STYLE_PACKAGE_VERSION,
      card: {
        name: card.name,
        tagline: card.tagline,
        description: card.description,
        voice: card.voice,
        diction: card.diction,
        techniques: [...card.techniques],
        avoid: [...card.avoid],
        samples: [...card.samples],
        recommendedMode: card.recommendedMode,
      },
    }
  }

  /** 导入分享文件；重名自动加后缀，不覆盖别人的卡 */
  importPackage(raw: unknown): StyleSummary {
    const parsed = packageSchema.safeParse(raw)
    if (!parsed.success) throw new AppError('E_PARSE_INPUT', '这不是一张有效的风格卡文件（.stylecard.json）')
    const card = { ...parsed.data.card, name: this.freeName(parsed.data.card.name) }
    return this.create(card, 'imported')
  }

  private rows(): StyleRow[] {
    return this.db.prepare('SELECT * FROM stylecards ORDER BY name').all() as StyleRow[]
  }

  private row(id: string): StyleRow | undefined {
    return this.db.prepare('SELECT * FROM stylecards WHERE id = ?').get(id) as StyleRow | undefined
  }

  private fromRow(row: StyleRow): StyleCard {
    const spec = styleCardInputSchema.parse(JSON.parse(row.spec))
    return { id: row.id, ...spec }
  }

  private sourceOf(row: StyleRow): StyleSource {
    return row.source === 'imported' ? 'imported' : 'custom'
  }

  private requireEditable(id: string): StyleRow {
    if (presetCards().some((card) => card.id === id)) {
      throw new AppError('E_PARSE_INPUT', '内置风格卡不能改；先「复制」一份再改')
    }
    const row = this.row(id)
    if (!row) throw new AppError('E_NOT_FOUND', '没有这张风格卡')
    return row
  }

  private assertNameFree(name: string): void {
    const taken = this.list().some((card) => card.name.toLowerCase() === name.trim().toLowerCase())
    if (taken) throw new AppError('E_PARSE_INPUT', `已经有叫「${name}」的风格卡了，换个名字`)
  }

  private freeName(base: string): string {
    const names = new Set(this.list().map((card) => card.name.toLowerCase()))
    if (!names.has(base.toLowerCase())) return base
    for (let index = 2; index < 100; index += 1) {
      const candidate = `${base} ${index}`
      if (!names.has(candidate.toLowerCase())) return candidate
    }
    return `${base} ${Date.now()}`
  }
}
