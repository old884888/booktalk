import { AppError } from '@booktalk/core'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { draftStyleCard } from '../services/style-draft-service'
import type { StyleDraftDeps } from '../services/style-draft-service'

const draftBody = z.object({
  brief: z.string().trim().min(4).max(600).optional(),
  bookId: z.string().min(1).max(80).optional(),
  providerId: z.string().min(1).max(64).optional(),
})

export function registerStyleDraftRoutes(app: FastifyInstance, deps: StyleDraftDeps): void {
  // AI 起草：只返回草稿，不落库；用户确认后才走 POST /api/styles
  app.post('/api/styles/draft', async (request, reply) => {
    const body = draftBody.parse(request.body ?? {})
    if (!body.brief && !body.bookId) {
      throw new AppError('E_PARSE_INPUT', '先写一句你想要的风格，或者选一本书')
    }
    const result = await draftStyleCard(deps, body)
    return reply.code(201).send({
      draft: result.card,
      meta: {
        provider: result.provider,
        usage: result.usage,
        cost: result.cost,
        ms: result.ms,
        source: result.source,
        warnings: result.warnings,
      },
    })
  })
}
