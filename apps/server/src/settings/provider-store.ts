import { randomUUID } from 'node:crypto'

import { AppError } from '@booktalk/core'
import { THINKING_MODES } from '@booktalk/providers'
import type { ProviderConfig, ThinkingMode } from '@booktalk/providers'

import type { SqliteDb } from '../db/client'
import type { KeyCipher } from './crypto'

export interface ProviderView {
  id: string
  name: string
  baseUrl: string
  model: string
  hasKey: boolean
  keyHint: string
  /** 每百万 token 单价（元） */
  priceIn: number | null
  priceOut: number | null
  thinking: ThinkingMode
}

/** 服务端专用：带明文 Key，绝不通过接口返回 */
export interface ProviderFull extends ProviderConfig {
  priceIn: number | null
  priceOut: number | null
}

export interface ProviderInput {
  name: string
  baseUrl: string
  model: string
  /** 显式允许 undefined：exactOptionalPropertyTypes 下 zod 的输出是 T | undefined */
  apiKey?: string | undefined
  priceIn?: number | null | undefined
  priceOut?: number | null | undefined
  thinking?: ThinkingMode | undefined
}

interface Row {
  id: string
  name: string
  base_url: string
  model: string
  key_cipher: string | null
  price_in: number | null
  price_out: number | null
  thinking: string | null
}

/** 价格列是 INTEGER，存"分/百万 token"（¥1.00 = 100），避免浮点误差 */
const PRICE_SCALE = 100

export class ProviderStore {
  constructor(
    private readonly db: SqliteDb,
    private readonly cipher: KeyCipher,
  ) {}

  list(): ProviderView[] {
    const rows = this.db.prepare('SELECT * FROM providers ORDER BY name').all() as Row[]
    return rows.map((row) => this.toView(row))
  }

  getFull(id: string): ProviderFull | null {
    const row = this.db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as Row | undefined
    return row ? this.toFull(row) : null
  }

  /** 没指定就用第一个，让"只有一个端点"这种最常见的情况零配置 */
  first(): ProviderFull | null {
    const row = this.db.prepare('SELECT * FROM providers ORDER BY name LIMIT 1').get() as Row | undefined
    return row ? this.toFull(row) : null
  }

  create(input: ProviderInput): ProviderView {
    this.assertValid(input)
    const id = randomUUID()
    this.db
      .prepare(
        `INSERT INTO providers (id, name, base_url, model, key_cipher, price_in, price_out, thinking)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name.trim(),
        input.baseUrl.trim(),
        input.model.trim(),
        this.sealKey(input.apiKey),
        toPrice(input.priceIn),
        toPrice(input.priceOut),
        input.thinking ?? 'auto',
      )
    const row = this.db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new AppError('E_UNKNOWN', '写入 Provider 后读不回来')
    return this.toView(row)
  }

  update(id: string, input: ProviderInput): ProviderView {
    const existing = this.db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as Row | undefined
    if (!existing) throw new AppError('E_NOT_FOUND', '这个模型配置不存在', { context: { id } })
    this.assertValid(input)

    const keyCipher = input.apiKey === undefined ? existing.key_cipher : this.sealKey(input.apiKey)
    this.db
      .prepare(
        `UPDATE providers SET name = ?, base_url = ?, model = ?, key_cipher = ?, price_in = ?, price_out = ?, thinking = ? WHERE id = ?`,
      )
      .run(
        input.name.trim(),
        input.baseUrl.trim(),
        input.model.trim(),
        keyCipher,
        toPrice(input.priceIn),
        toPrice(input.priceOut),
        input.thinking ?? (existing.thinking ?? 'auto'),
        id,
      )
    const updated = this.db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as Row
    return this.toView(updated)
  }

  remove(id: string): boolean {
    return this.db.prepare('DELETE FROM providers WHERE id = ?').run(id).changes > 0
  }

  private assertValid(input: ProviderInput): void {
    if (input.name.trim() === '') throw new AppError('E_PARSE_INPUT', '名称不能为空')
    if (!/^https?:\/\//.test(input.baseUrl.trim())) {
      throw new AppError('E_PARSE_INPUT', '接口地址必须以 http:// 或 https:// 开头')
    }
    if (input.model.trim() === '') throw new AppError('E_PARSE_INPUT', '模型名不能为空')
  }

  private sealKey(apiKey: string | undefined): string | null {
    const trimmed = apiKey?.trim() ?? ''
    return trimmed === '' ? null : this.cipher.seal(trimmed)
  }

  private toFull(row: Row): ProviderFull {
    const apiKey = row.key_cipher ? this.cipher.open(row.key_cipher) : ''
    return {
      id: row.id,
      name: row.name,
      baseUrl: row.base_url,
      model: row.model,
      apiKey,
      thinking: toThinking(row.thinking),
      priceIn: fromPrice(row.price_in),
      priceOut: fromPrice(row.price_out),
    }
  }

  private toView(row: Row): ProviderView {
    const apiKey = row.key_cipher ? this.cipher.open(row.key_cipher) : ''
    return {
      id: row.id,
      name: row.name,
      baseUrl: row.base_url,
      model: row.model,
      hasKey: apiKey !== '',
      keyHint: apiKey === '' ? '' : `••••${apiKey.slice(-4)}`,
      priceIn: fromPrice(row.price_in),
      priceOut: fromPrice(row.price_out),
      thinking: toThinking(row.thinking),
    }
  }
}

function toThinking(value: string | null): ThinkingMode {
  return THINKING_MODES.find((mode) => mode === value) ?? 'auto'
}

function toPrice(value: number | null | undefined): number | null {
  if (value === undefined || value === null || !Number.isFinite(value) || value < 0) return null
  return Math.round(value * PRICE_SCALE)
}

function fromPrice(value: number | null): number | null {
  return value === null ? null : value / PRICE_SCALE
}
