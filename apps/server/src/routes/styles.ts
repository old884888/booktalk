import { AppError, MODE_HINTS, MODE_LABELS, MODE_SHORT, REWRITE_MODES, previewSystemPrompt } from '@booktalk/core'
import type { RewriteMode } from '@booktalk/core'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import type { StyleStore } from '../styles/style-store'

const detailQuery = z.object({
  mode: z.enum([...REWRITE_MODES]).optional(),
})

function toMode(raw: string | undefined, fallback: RewriteMode): RewriteMode {
  return REWRITE_MODES.find((mode) => mode === raw) ?? fallback
}

export interface StyleRoutesDeps {
  styles: StyleStore
}

export function registerStyleRoutes(app: FastifyInstance, deps: StyleRoutesDeps): void {
  app.get('/api/styles', async () => ({
    styles: deps.styles.list(),
    modes: REWRITE_MODES.map((mode) => ({ id: mode, label: MODE_LABELS[mode], short: MODE_SHORT[mode], hint: MODE_HINTS[mode] })),
  }))

  // 风格卡详情：描述 + 实际会发给模型的系统提示词（正文用占位符）
  app.get('/api/styles/:id', async (request) => {
    const { id } = request.params as { id: string }
    const style = deps.styles.get(id)
    if (!style) throw new AppError('E_NOT_FOUND', `没有这个风格：${id}`)
    const query = detailQuery.parse(request.query ?? {})
    const mode = toMode(query.mode, style.recommendedMode)
    const summary = deps.styles.summary(id)
    return {
      style: {
        id: style.id,
        name: style.name,
        tagline: style.tagline,
        description: style.description,
        voice: style.voice,
        diction: style.diction,
        techniques: style.techniques,
        avoid: style.avoid,
        samples: style.samples,
        recommendedMode: style.recommendedMode,
        source: summary?.source ?? 'preset',
        editable: summary?.editable ?? false,
      },
      mode,
      systemPrompt: previewSystemPrompt(style, mode),
    }
  })

  app.post('/api/styles', async (request, reply) => {
    const style = deps.styles.create(request.body ?? {})
    return reply.code(201).send({ style })
  })

  app.patch('/api/styles/:id', async (request) => {
    const { id } = request.params as { id: string }
    return { style: deps.styles.update(id, request.body ?? {}) }
  })

  app.delete('/api/styles/:id', async (request) => {
    const { id } = request.params as { id: string }
    deps.styles.remove(id)
    return { ok: true }
  })

  // 内置卡不能改，但可以"复制一份再改"
  app.post('/api/styles/:id/duplicate', async (request, reply) => {
    const { id } = request.params as { id: string }
    return reply.code(201).send({ style: deps.styles.duplicate(id) })
  })

  // 分享：导出只带配方，不带任何书稿
  app.get('/api/styles/:id/package', async (request, reply) => {
    const { id } = request.params as { id: string }
    const pkg = deps.styles.toPackage(id)
    const filename = `${pkg.card.name.replace(/[\\/:*?"<>|\s]+/g, '-')}.stylecard.json`
    return reply
      .type('application/json; charset=utf-8')
      .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`)
      .send(JSON.stringify(pkg, null, 2))
  })

  app.post('/api/styles/import', async (request, reply) => {
    const style = deps.styles.importPackage(request.body ?? {})
    return reply.code(201).send({ style })
  })
}
