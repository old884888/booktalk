import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import type { RewriteStatus } from '@booktalk/core'

import { writeFileAtomic } from './atomic-write'

/**
 * 改写结果的汇总清单：`out/<风格>/<档位>/manifest.json`。
 *
 * 书页每 3 秒要一次「改到哪了」。以前每次都把这一档下所有结果文件读一遍、解析一遍：
 * 315 章的书约 5 MB JSON，跑整本时等于一直在扫全盘。
 * 这里把汇总要用的几个字段单独存一份，每写完一章顺手更新一条，
 * 汇总于是变成「读一个小文件 + 一次 readdir」。
 *
 * 清单是**缓存**，结果文件才是事实：
 * - 条目数和磁盘上的结果文件数对不上（被外部删了/加进来了），整份重建；
 * - 结构变更（删章/合并/拆分）会把整个 `out/` 改名成 `out.stale-*`，清单跟着走，不会留在原地骗人。
 */
export interface RewriteSummaryEntry {
  status: RewriteStatus
  /** 人工复核过没有（只对 needs_review 有意义） */
  reviewed: boolean
  outputChars: number
  cost: number
  /** 输入 + 输出，汇总只需要总数 */
  tokens: number
  createdAt: string
}

export interface ManifestScan {
  entries: Record<string, RewriteSummaryEntry>
  /** 读不动的结果文件数（坏 JSON、被截断）：当成"没有结果"，调用方记一条日志即可 */
  skipped: number
}

const MANIFEST_VERSION = 1
const RESULT_FILE = /^ch-(\d{4})\.json$/
const STATUSES: readonly RewriteStatus[] = ['ok', 'needs_review', 'failed']

export function manifestFile(modeDir: string): string {
  return join(modeDir, 'manifest.json')
}

/**
 * 读清单。没有、坏了、或者条目数和当前结果文件数对不上，都返回 null——
 * 让调用方重建一次，而不是拿一份过期的数字当真。
 */
export async function readManifest(modeDir: string): Promise<Record<string, RewriteSummaryEntry> | null> {
  let raw: string
  try {
    raw = await readFile(manifestFile(modeDir), 'utf8')
  } catch {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const manifest = parsed as { version?: unknown; files?: unknown; entries?: unknown }
  if (manifest.version !== MANIFEST_VERSION) return null
  if (typeof manifest.entries !== 'object' || manifest.entries === null) return null
  if (manifest.files !== (await countResults(modeDir))) return null
  return manifest.entries as Record<string, RewriteSummaryEntry>
}

/** 现扫一遍，从结果文件重建清单；目录不在就是「一章都没改」 */
export async function buildManifest(modeDir: string): Promise<ManifestScan> {
  let names: string[]
  try {
    names = await readdir(modeDir)
  } catch {
    return { entries: {}, skipped: 0 }
  }

  const entries: Record<string, RewriteSummaryEntry> = {}
  let skipped = 0
  for (const name of names) {
    const matched = RESULT_FILE.exec(name)
    const digits = matched?.[1]
    if (digits === undefined) continue
    const entry = await readEntry(join(modeDir, name))
    if (entry === null) {
      skipped += 1
      continue
    }
    entries[String(Number(digits) - 1)] = entry
  }
  return { entries, skipped }
}

/**
 * 整份写回。`files` 记的是磁盘上现在有几个结果文件——不是 entries 的条数：
 * 坏掉的结果文件会被跳过（不记条目），但文件还在，不能因此每读一次就重建一次。
 */
export async function writeManifest(modeDir: string, entries: Record<string, RewriteSummaryEntry>): Promise<void> {
  const files = await countResults(modeDir)
  const body = JSON.stringify({ version: MANIFEST_VERSION, files, entries }, null, 2)
  await writeFileAtomic(manifestFile(modeDir), body)
}

/**
 * 写完一章结果后更新一条。
 *
 * 并发写：整本改写默认 3 章一起跑，所以更新串行化，
 * 免得两个 read-modify-write 撞在一起丢条目。清单写失败不要紧——
 * 结果文件已经落盘了，下次汇总发现条目数对不上会自己重建。
 */
export async function upsertEntry(modeDir: string, chapterIdx: number, entry: RewriteSummaryEntry): Promise<void> {
  await serialize(async () => {
    const cached = await readManifest(modeDir)
    const entries = cached ?? (await buildManifest(modeDir)).entries
    await writeManifest(modeDir, { ...entries, [String(chapterIdx)]: entry })
  })
}

/** 从一份结果（`RewriteVersion` 或磁盘上的 JSON）里抽出汇总要用的字段；形状不对就返回 null */
export function entryOf(value: unknown): RewriteSummaryEntry | null {
  if (typeof value !== 'object' || value === null) return null
  const version = value as {
    status?: unknown
    outputChars?: unknown
    meta?: {
      usage?: { input?: unknown; output?: unknown }
      cost?: { amount?: unknown } | null
      createdAt?: unknown
      reviewedAt?: unknown
    }
  }
  const meta = version.meta
  if (!isStatus(version.status)) return null
  if (typeof version.outputChars !== 'number') return null
  if (typeof meta !== 'object' || meta === null) return null

  const input = typeof meta.usage?.input === 'number' ? meta.usage.input : 0
  const output = typeof meta.usage?.output === 'number' ? meta.usage.output : 0
  return {
    status: version.status,
    reviewed: meta.reviewedAt !== undefined,
    outputChars: version.outputChars,
    cost: typeof meta.cost?.amount === 'number' ? meta.cost.amount : 0,
    tokens: input + output,
    createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : '',
  }
}

async function readEntry(path: string): Promise<RewriteSummaryEntry | null> {
  try {
    return entryOf(JSON.parse(await readFile(path, 'utf8')))
  } catch {
    return null
  }
}

async function countResults(modeDir: string): Promise<number> {
  try {
    const names = await readdir(modeDir)
    return names.filter((name) => RESULT_FILE.test(name)).length
  } catch {
    return 0
  }
}

function isStatus(value: unknown): value is RewriteStatus {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value)
}

/** 进程内串行队列：清单很小，一次一条足够，别再引锁库 */
let queue: Promise<unknown> = Promise.resolve()

function serialize<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run)
  queue = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}
