import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { AppError, REWRITE_MODES } from '@booktalk/core'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { bookDir } from '../books/paths'
import { contentDisposition, exportFileName } from '../export/export-name'
import type { ExportDeps } from '../export/export-service'
import { exportBook, listExports } from '../export/export-service'

const exportBody = z.object({
  styleId: z.string().min(1).max(40),
  mode: z.enum([...REWRITE_MODES]),
  /** 只导出这些章；不传 = 全书 */
  chapters: z.array(z.number().int().nonnegative()).max(5000).optional(),
  /** 没改写的章节：true 用原文补（默认），false 跳过 */
  includeUnrewritten: z.boolean().optional(),
  /** 整章重写的章节：是否把原文插图按近似位置插回去（默认不插） */
  looseImages: z.boolean().optional(),
  /** 自定义书名，拆卷时用 */
  title: z.string().min(1).max(120).optional(),
})

/** 导出批次目录名：只认我们自己的形状（数字、字母、连字符），挡住路径穿越 */
const EXPORT_ID = /^[A-Za-z0-9-]{6,80}$/

export function registerExportRoutes(app: FastifyInstance, deps: ExportDeps): void {
  app.post('/api/books/:id/export', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = exportBody.parse(request.body ?? {})
    const result = await exportBook(deps, {
      bookId: id,
      styleId: body.styleId,
      mode: body.mode,
      ...(body.chapters !== undefined && body.chapters.length > 0 ? { chapterIdxs: [...new Set(body.chapters)] } : {}),
      ...(body.includeUnrewritten !== undefined ? { includeUnrewritten: body.includeUnrewritten } : {}),
      ...(body.looseImages !== undefined ? { looseImages: body.looseImages } : {}),
      ...(body.title !== undefined ? { title: body.title } : {}),
    })
    return reply.code(201).send({ export: result })
  })

  app.get('/api/books/:id/exports', async (request) => {
    const { id } = request.params as { id: string }
    return { exports: await listExports(deps, id) }
  })

  app.get('/api/books/:id/exports/:exportId/book.epub', async (request, reply) => {
    const { id, exportId } = request.params as { id: string; exportId: string }
    if (!EXPORT_ID.test(exportId)) throw new AppError('E_NOT_FOUND', '导出文件不存在')
    const dir = join(bookDir(deps.dataDir, id), 'exports', exportId)
    try {
      const bytes = await readFile(join(dir, 'book.epub'))
      let filename = `${exportId}.epub`
      try {
        const meta = JSON.parse(await readFile(join(dir, 'meta.json'), 'utf8')) as {
          fileName?: string
          title?: string
        }
        filename = meta.fileName ?? exportFileName(meta.title ?? 'book')
      } catch {
        // 老导出没有 meta/没有 fileName，退回批次 id
      }
      return reply
        .type('application/epub+zip')
        .header('Content-Disposition', contentDisposition(filename, `${exportId}.epub`))
        .send(bytes)
    } catch {
      throw new AppError('E_NOT_FOUND', '导出文件不存在')
    }
  })
}
