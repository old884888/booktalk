import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { REWRITE_MODES, rewriteTuningSchema } from '@booktalk/core'

import { runTryOn } from '../services/tryon-service'
import type { TryOnDeps } from '../services/tryon-service'
import { abortWhenClientGone } from './client-abort'

const tryOnBody = z.object({
  chapterIdx: z.number().int().min(0),
  styleIds: z.array(z.string().min(1).max(60)).min(1).max(4),
  mode: z.enum([...REWRITE_MODES]).optional(),
  maxChars: z.number().int().min(200).max(2_000).optional(),
  providerId: z.string().min(1).max(64).optional(),
  tuning: rewriteTuningSchema.optional(),
})

export function registerTryOnRoutes(app: FastifyInstance, deps: TryOnDeps): void {
  app.post('/api/books/:id/try-on', async (request, reply) => {
    const { id } = request.params as { id: string }
    const body = tryOnBody.parse(request.body ?? {})
    const controller = new AbortController()
    abortWhenClientGone(reply, controller)
    const tryOn = await runTryOn(deps, { bookId: id, ...body, signal: controller.signal })
    return { tryOn }
  })
}
