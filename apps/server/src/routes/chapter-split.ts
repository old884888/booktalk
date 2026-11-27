import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { findSplitCandidates } from '@booktalk/core'

import type { ChapterFile } from '../books/storage'
import { readChapterFile } from '../books/storage'
import type { EditDeps } from '../books/edit-service'
import { splitChapter } from '../books/edit-service'

const splitSchema = z.object({
  /** 新的一章从第几块开始（0 基），必须是正文中间 */
  atBlockIndex: z.number().int().min(1),
  title: z.string().trim().min(1).max(120).optional(),
})

export interface ChapterSplitRouteDeps {
  dataDir: string
  edit: EditDeps
}

function parseChapterIdx(raw: string): number {
  const idx = Number.parseInt(raw, 10)
  if (!Number.isInteger(idx) || idx < 0) {
    throw Object.assign(new Error('章节序号不合法'), { statusCode: 400 })
  }
  return idx
}

/** 切点后面那段文字的头 40 个字：让人一眼认出切在哪 */
function previewAfter(blocks: ChapterFile['blocks'], blockIndex: number): string {
  for (let index = blockIndex + 1; index < blocks.length; index += 1) {
    const text = (blocks[index]?.text ?? '').trim()
    if (text === '') continue
    return text.length > 40 ? `${text.slice(0, 40)}…` : text
  }
  return ''
}

/**
 * 拆章：把导入时被并在一起的一章切回原书的样子。
 * 放在单独文件里是因为 books.ts 的路由注册函数已经贴着 90 行上限。
 */
export function registerChapterSplitRoutes(app: FastifyInstance, deps: ChapterSplitRouteDeps): void {
  /** 章内可能的切点（被并进来的章标题、子标题），前端拿去当快捷选项 */
  app.get('/api/books/:id/chapters/:idx/split-candidates', async (request) => {
    const { id, idx } = request.params as { id: string; idx: string }
    const chapter = await readChapterFile(deps.dataDir, id, parseChapterIdx(idx))
    return {
      totalBlocks: chapter.blocks.length,
      candidates: findSplitCandidates(chapter).map((candidate) => ({
        ...candidate,
        preview: previewAfter(chapter.blocks, candidate.blockIndex),
      })),
    }
  })

  app.post('/api/books/:id/chapters/:idx/split', async (request) => {
    const { id, idx } = request.params as { id: string; idx: string }
    const body = splitSchema.parse(request.body ?? {})
    const chapterIdx = parseChapterIdx(idx)
    const book = await splitChapter(deps.edit, id, chapterIdx, body.atBlockIndex, body.title)
    // 拆完把用户带到新拆出来的那一章，省得自己去找
    return { book, splitIdx: chapterIdx + 1 }
  })
}
