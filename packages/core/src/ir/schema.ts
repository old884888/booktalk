import { z } from 'zod'

import { asBlockId, asBookId, asChapterId } from './ids'
import type { BookIr } from './types'
import { BLOCK_KINDS, BOOK_FORMATS } from './types'

const blockSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(BLOCK_KINDS),
  text: z.string(),
  srcRef: z.string().nullable(),
  asset: z.string().max(400).nullish(),
})

const chapterSchema = z.object({
  id: z.string().min(1).max(64),
  idx: z.number().int().nonnegative(),
  title: z.string(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  blocks: z.array(blockSchema),
  charCount: z.number().int().nonnegative(),
})

const metaSchema = z.object({
  title: z.string().min(1),
  author: z.string(),
  lang: z.string().min(2),
  format: z.enum(BOOK_FORMATS),
  coverPath: z.string().nullable(),
  importedAt: z.string().min(10),
})

export const bookIrSchema = z.object({
  id: z.string().min(1).max(64),
  meta: metaSchema,
  chapters: z.array(chapterSchema).min(1),
})

/**
 * 外部数据（解析结果、磁盘缓存）进入系统的唯一入口。
 * zod 只保证结构，领域 ID 的品牌化在这里一次性完成，别处不许再 cast。
 */
export function parseBookIr(input: unknown): BookIr {
  const data = bookIrSchema.parse(input)
  return {
    id: asBookId(data.id),
    meta: data.meta,
    chapters: data.chapters.map((chapter) => ({
      ...chapter,
      id: asChapterId(chapter.id),
      blocks: chapter.blocks.map(({ asset, ...block }) => ({
        ...block,
        id: asBlockId(block.id),
        ...(typeof asset === 'string' ? { asset } : {}),
      })),
    })),
  }
}

/** 全书字数：各章 charCount 之和（单段字数用 text/stats 的 countChars） */
export function sumChapterChars(chapters: BookIr['chapters']): number {
  return chapters.reduce((sum, chapter) => sum + chapter.charCount, 0)
}
