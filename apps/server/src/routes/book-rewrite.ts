import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { AppError, REWRITE_MODES, rewriteTuningSchema } from '@booktalk/core'

import type { JobRunner } from '../jobs/runner'
import type { ProviderStore } from '../settings/provider-store'
import type { BookRewriteDeps } from '../services/book-rewrite'
import { summariseRewrite } from '../services/book-rewrite'
import { resolveStyle } from '../styles/resolve-style'

const startBody = z.object({
  styleId: z.string().min(1).max(40),
  mode: z.enum([...REWRITE_MODES]),
  providerId: z.string().min(1).max(64).optional(),
  force: z.boolean().optional(),
  /** 只改这些章；不传 = 全书 */
  chapters: z.array(z.number().int().nonnegative()).max(5000).optional(),
  tuning: rewriteTuningSchema.optional(),
})

const summaryQuery = z.object({
  styleId: z.string().min(1).max(40),
  mode: z.enum([...REWRITE_MODES]),
})

export interface BookRewriteRoutesDeps extends BookRewriteDeps {
  runner: JobRunner
  providers: ProviderStore
}

export function registerBookRewriteRoutes(app: FastifyInstance, deps: BookRewriteRoutesDeps): void {
  app.post('/api/books/:id/rewrite-book', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = startBody.parse(request.body ?? {})
    if (!resolveStyle(deps.styles, body.styleId)) throw new AppError('E_NOT_FOUND', `没有这个风格：${body.styleId}`)
    if (!body.providerId && !deps.providers.first()) {
      throw new AppError('E_LLM_NOT_CONFIGURED', '还没有配置模型接口')
    }

    // 防重复花钱：同一本、同一风格、同一档位、而且章节有重叠，才拦
    const wanted = body.chapters !== undefined && body.chapters.length > 0 ? body.chapters : null
    const running = deps.runner
      .list(50)
      .find(
        (job) =>
          job.kind === 'rewrite-book' &&
          (job.status === 'pending' || job.status === 'running') &&
          conflictsWith(job.payload, id, body.styleId, body.mode, wanted),
      )
    if (running) {
      throw new AppError('E_JOB_CONFLICT', `这本书的这一批已经在跑了（任务 ${running.id.slice(0, 8)}），别重复排队`)
    }

    const job = deps.runner.enqueue('rewrite-book', {
      bookId: id,
      styleId: body.styleId,
      mode: body.mode,
      ...(body.providerId ? { providerId: body.providerId } : {}),
      ...(body.force === true ? { force: true } : {}),
      ...(body.chapters !== undefined && body.chapters.length > 0 ? { chapters: [...new Set(body.chapters)] } : {}),
      ...(body.tuning ? { tuning: body.tuning } : {}),
    })
    return reply.code(202).send({ job })
  })

  app.get('/api/books/:id/rewrite-book', async (request) => {
    const { id } = request.params as { id: string }
    const query = summaryQuery.parse(request.query ?? {})
    const summary = await summariseRewrite(deps, { bookId: id, styleId: query.styleId, mode: query.mode })
    return { summary }
  })
}

/**
 * 两个任务会不会撞车：书 + 风格 + 档位都相同，而且章节范围有交集（不传章节 = 全书，和谁都撞）。
 * 改的是不同的章就没必要拦，两批可以同时跑。
 */
function conflictsWith(payload: unknown, bookId: string, styleId: string, mode: string, wanted: readonly number[] | null): boolean {
  if (typeof payload !== 'object' || payload === null) return false
  const target = payload as { bookId?: unknown; styleId?: unknown; mode?: unknown; chapters?: unknown }
  if (target.bookId !== bookId || target.styleId !== styleId || target.mode !== mode) return false

  const runningChapters = Array.isArray(target.chapters) ? (target.chapters as number[]) : null
  if (wanted === null || runningChapters === null) return true
  const set = new Set(runningChapters)
  return wanted.some((idx) => set.has(idx))
}
