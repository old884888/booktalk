import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError, REWRITE_MODES } from '@booktalk/core'
import type { AnchorReport, RewriteIssue, RewriteMode, RewriteStatus, RewriteTuning } from '@booktalk/core'
import type { CostEstimate } from '@booktalk/providers'

import { writeFileAtomic } from './atomic-write'
import { bookDir, chapterFileName } from './paths'
import { entryOf, upsertEntry } from './rewrite-manifest'

export interface RewriteBlock {
  id: string
  /** 原文段落，用于对照视图 */
  original: string
  rewritten: string
}

export interface RewriteVersion {
  bookId: string
  chapterIdx: number
  styleId: string
  mode: RewriteMode
  status: RewriteStatus
  issues: RewriteIssue[]
  /** 事实锚点报告：只提示，不参与 status；老结果没有这个字段 */
  anchors?: AnchorReport
  ratio: number
  inputChars: number
  outputChars: number
  blocks: RewriteBlock[]
  /** 整章重写（R1/R2）的正文；逐段对齐的结果没有这个字段 */
  text?: string | null
  /** 生成这一版时的章节内容指纹；老文件没有，读取时退回逐块比对 */
  sourceHash?: string
  meta: {
    providerId: string
    providerName: string
    model: string
    usage: { input: number; output: number }
    cost: CostEstimate | null
    ms: number
    attempts: number
    createdAt: string
    /** 人工复核时间：只有 needs_review 的版本被用户确认后才有 */
    reviewedAt?: string
    /** 单段微调过几次；老文件没有这个字段 */
    touchups?: number
    /** 最后一次微调时间 */
    touchedAt?: string
    /** 这一版用的高级设置；老文件没有这个字段 */
    tuning?: RewriteTuning
  }
  /** 校验失败时保留模型原始输出，便于排查协议问题 */
  raw: string | null
  /**
   * false = 这次重写没通过校验，为了不弄丢上一版好结果，没落盘。
   * 只在接口返回值里出现，磁盘上的文件不会有这个字段。
   */
  saved?: boolean
}

const SAFE_ID = /^[a-z0-9-]{1,40}$/

function assertKey(styleId: string, mode: RewriteMode): void {
  if (!SAFE_ID.test(styleId)) throw new AppError('E_PARSE_INPUT', `风格 id 不合法：${styleId}`)
  if (!REWRITE_MODES.includes(mode)) throw new AppError('E_PARSE_INPUT', `档位不合法：${mode}`)
}

export function rewriteDir(dataDir: string, bookId: string, styleId: string, mode: RewriteMode): string {
  assertKey(styleId, mode)
  return join(bookDir(dataDir, bookId), 'out', styleId, mode)
}

export function rewritePath(dataDir: string, bookId: string, styleId: string, mode: RewriteMode, chapterIdx: number): string {
  return join(rewriteDir(dataDir, bookId, styleId, mode), chapterFileName(chapterIdx))
}

/** 结果落盘后顺手更新汇总清单（见 rewrite-manifest.ts），书页的进度条就不用每次扫全盘 */
export async function saveRewrite(dataDir: string, version: RewriteVersion): Promise<void> {
  const modeDir = rewriteDir(dataDir, version.bookId, version.styleId, version.mode)
  await mkdir(modeDir, { recursive: true })
  await writeFileAtomic(join(modeDir, chapterFileName(version.chapterIdx)), JSON.stringify(version, null, 2))

  const entry = entryOf(version)
  if (entry === null) return
  try {
    await upsertEntry(modeDir, version.chapterIdx, entry)
  } catch {
    // 清单只是缓存：这次写不进去，下次汇总发现条目数对不上会按结果文件重建
  }
}

export async function readRewrite(
  dataDir: string,
  bookId: string,
  chapterIdx: number,
  styleId: string,
  mode: RewriteMode,
): Promise<RewriteVersion | null> {
  const path = rewritePath(dataDir, bookId, styleId, mode, chapterIdx)
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new AppError('E_PARSE_INPUT', '改写结果文件读不了，可能磁盘出问题了', { cause: error, context: { bookId, chapterIdx } })
  }
  try {
    return JSON.parse(raw) as RewriteVersion
  } catch (error) {
    throw new AppError('E_PARSE_INPUT', '改写结果文件损坏（可能是上次写入中断），重跑这一章即可', {
      cause: error,
      context: { bookId, chapterIdx, styleId, mode },
    })
  }
}
