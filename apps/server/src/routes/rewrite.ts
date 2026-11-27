import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { AppError, rewriteTuningSchema, REWRITE_MODES } from '@booktalk/core'

import { isRewriteCurrent } from '../books/chapter-source'
import { withAnchorReport } from '../books/rewrite-anchors'
import { readChapterModeUsage } from '../books/rewrite-modes'
import { readRewrite, saveRewrite } from '../books/rewrite-storage'
import { readChapterFile } from '../books/storage'
import type { RewriteDeps } from '../services/rewrite-service'
import { rewriteChapter } from '../services/rewrite-service'
import { touchupBlock, writeBlockText } from '../services/touchup-service'
import { abortWhenClientGone } from './client-abort'

const rewriteBody = z.object({
  styleId: z.string().min(1).max(40),
  mode: z.enum([...REWRITE_MODES]),
  providerId: z.string().min(1).max(64).optional(),
  tuning: rewriteTuningSchema.optional(),
})

const reviewBody = z.object({
  styleId: z.string().min(1).max(40),
  mode: z.enum([...REWRITE_MODES]),
  reviewed: z.boolean(),
})

/** 单段微调：给一句要求，让模型只重写这一段 */
const blockLlmBody = z.object({
  styleId: z.string().min(1).max(40),
  mode: z.enum([...REWRITE_MODES]),
  blockId: z.string().min(1).max(64),
  instruction: z.string().trim().min(1).max(500),
  providerId: z.string().min(1).max(64).optional(),
})

/** 直接写正文：手改，或撤销刚才那次模型改动 */
const blockTextBody = z.object({
  styleId: z.string().min(1).max(40),
  mode: z.enum([...REWRITE_MODES]),
  blockId: z.string().min(1).max(64),
  text: z.string().trim().min(1).max(20_000),
})

function parseIdx(raw: string): number {
  const idx = Number.parseInt(raw, 10)
  if (!Number.isInteger(idx) || idx < 0) throw Object.assign(new Error('章节序号不合法'), { statusCode: 400 })
  return idx
}

export function registerRewriteRoutes(app: FastifyInstance, deps: RewriteDeps): void {
  app.post('/api/books/:id/chapters/:idx/rewrite', async (request, reply) => {
    const { id, idx } = request.params as { id: string; idx: string }
    const body = rewriteBody.parse(request.body ?? {})
    const chapterIdx = parseIdx(idx)
    // 先确认章节存在，避免模型跑完才发现书号错
    await readChapterFile(deps.dataDir, id, chapterIdx)
    // 浏览器断开/刷新时把请求也停掉，别让模型在后台白跑
    const controller = new AbortController()
    abortWhenClientGone(reply, controller)
    const version = await rewriteChapter(deps, { bookId: id, chapterIdx, ...body, signal: controller.signal })
    return { version }
  })

  /** 人工复核：只给“待复核”的版本盖章，不改正文 */
  app.post('/api/books/:id/chapters/:idx/rewrite/review', async (request) => {
    const { id, idx } = request.params as { id: string; idx: string }
    const body = reviewBody.parse(request.body ?? {})
    const chapterIdx = parseIdx(idx)
    const chapter = await readChapterFile(deps.dataDir, id, chapterIdx)
    const version = await readRewrite(deps.dataDir, id, chapterIdx, body.styleId, body.mode)
    if (version === null || !isRewriteCurrent(version, chapter)) {
      throw new AppError('E_NOT_FOUND', '这一章还没有可复核的改写结果')
    }
    if (version.status !== 'needs_review') {
      throw new AppError('E_PARSE_INPUT', '这一版不是“待复核”状态，不需要盖章')
    }

    const meta = { ...version.meta }
    if (body.reviewed) meta.reviewedAt = new Date().toISOString()
    else delete meta.reviewedAt
    const next = withAnchorReport({ ...version, meta }, chapter)
    await saveRewrite(deps.dataDir, next)
    deps.logger.info('章节复核状态已更新', {
      bookId: id,
      chapterIdx,
      style: body.styleId,
      mode: body.mode,
      reviewed: body.reviewed,
    })
    return { version: next }
  })

  /** 单段微调：只重写选中的那一段，别段不动 */
  app.post('/api/books/:id/chapters/:idx/rewrite/block', async (request, reply) => {
    const { id, idx } = request.params as { id: string; idx: string }
    const body = blockLlmBody.parse(request.body ?? {})
    const chapterIdx = parseIdx(idx)
    // 断线就别让模型继续烧；这一段已经被读出来了，取消不会留下半截结果
    const controller = new AbortController()
    abortWhenClientGone(reply, controller)
    const version = await touchupBlock(deps, { bookId: id, chapterIdx, ...body, signal: controller.signal })
    return { version }
  })

  /** 直接写这一段：手改 / 撤销。不花 token，所以不需要取消信号 */
  app.put('/api/books/:id/chapters/:idx/rewrite/block', async (request) => {
    const { id, idx } = request.params as { id: string; idx: string }
    const body = blockTextBody.parse(request.body ?? {})
    const chapterIdx = parseIdx(idx)
    const version = await writeBlockText(deps, { bookId: id, chapterIdx, ...body })
    return { version }
  })

  app.get('/api/books/:id/chapters/:idx/rewrite-modes', async (request) => {
    const { id, idx } = request.params as { id: string; idx: string }
    const query = z.object({ styleId: z.string().min(1).max(40) }).safeParse(request.query ?? {})
    if (!query.success) {
      throw Object.assign(new Error('需要 styleId 参数'), { statusCode: 400 })
    }
    const chapterIdx = parseIdx(idx)
    const chapter = await readChapterFile(deps.dataDir, id, chapterIdx)
    return { modes: await readChapterModeUsage(deps.dataDir, id, chapterIdx, query.data.styleId, chapter) }
  })

  app.get('/api/books/:id/chapters/:idx/rewrite', async (request) => {
    const { id, idx } = request.params as { id: string; idx: string }
    const query = request.query as { styleId?: string; mode?: string }
    const mode = z.enum([...REWRITE_MODES]).safeParse(query.mode)
    if (!query.styleId || !mode.success) {
      throw Object.assign(new Error('需要 styleId 与 mode 参数'), { statusCode: 400 })
    }
    const chapterIdx = parseIdx(idx)
    const chapter = await readChapterFile(deps.dataDir, id, chapterIdx)
    const version = await readRewrite(deps.dataDir, id, chapterIdx, query.styleId, mode.data)
    // 结构变过的旧结果不再冒充“这一章已改写”；老结果顺手补一份锚点报告
    return { version: version !== null && isRewriteCurrent(version, chapter) ? withAnchorReport(version, chapter) : null }
  })
}
