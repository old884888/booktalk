import { createLlmClient } from '@booktalk/providers'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

import { AppError } from '@booktalk/core'

import type { Logger } from '../log/logger'
import type { ProviderStore } from '../settings/provider-store'

const httpUrl = z
  .string()
  .min(1)
  .max(300)
  .refine((value) => /^https?:\/\//.test(value), '接口地址必须以 http:// 或 https:// 开头')

const providerBody = z.object({
  name: z.string().min(1).max(60),
  baseUrl: httpUrl,
  model: z.string().min(1).max(120),
  apiKey: z.string().max(500).optional(),
  priceIn: z.number().min(0).max(10_000).nullable().optional(),
  priceOut: z.number().min(0).max(10_000).nullable().optional(),
  thinking: z.enum(['auto', 'off', 'low', 'medium', 'high']).optional(),
})

const modelsBody = z.object({
  baseUrl: httpUrl,
  apiKey: z.string().max(500).optional(),
  /** 编辑已有配置时不必重填 Key，从库里解密复用 */
  providerId: z.string().min(1).max(64).optional(),
})

const MODELS_TIMEOUT_MS = 15_000

export interface ProviderDeps {
  providers: ProviderStore
  logger: Logger
}

export function registerProviderRoutes(app: FastifyInstance, deps: ProviderDeps): void {
  app.get('/api/providers', async () => ({ providers: deps.providers.list() }))

  app.post('/api/providers', async (request, reply) => {
    const body = providerBody.parse(request.body ?? {})
    return reply.code(201).send({ provider: deps.providers.create(body) })
  })

  app.patch('/api/providers/:id', async (request) => {
    const { id } = request.params as { id: string }
    const body = providerBody.parse(request.body ?? {})
    return { provider: deps.providers.update(id, body) }
  })

  app.delete('/api/providers/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    if (!deps.providers.remove(id)) return reply.code(404).send({ error: '这个模型配置不存在' })
    return { ok: true }
  })

  /** 拉可用模型：模型名三天两头改，让用户猜不如直接问端点 */
  app.post('/api/providers/models', async (request) => {
    const body = modelsBody.parse(request.body ?? {})
    let apiKey = body.apiKey?.trim() ?? ''
    if (apiKey === '' && body.providerId) {
      apiKey = deps.providers.getFull(body.providerId)?.apiKey ?? ''
    }

    const url = `${body.baseUrl.replace(/\/+$/, '')}/models`
    let response: Response
    try {
      response = await fetch(url, {
        headers: apiKey === '' ? {} : { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(MODELS_TIMEOUT_MS),
      })
    } catch (error) {
      throw new AppError('E_LLM_REQUEST', `连不上 ${url}：${error instanceof Error ? error.message : String(error)}`, {
        retriable: true,
      })
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new AppError('E_LLM_REQUEST', `拉取模型列表失败（HTTP ${response.status}）${detail ? `：${detail.slice(0, 200)}` : ''}`, {
        retriable: false,
      })
    }

    const payload = (await response.json().catch(() => null)) as { data?: Array<{ id?: string }> } | null
    const models = (payload?.data ?? []).map((item) => item.id).filter((id): id is string => typeof id === 'string' && id !== '')
    deps.logger.info('拉取模型列表', { models: models.length })
    return { models }
  })

  /** 连一下真实接口。不做假成功——失败就把厂商的原话回给用户 */
  app.post('/api/providers/:id/test', async (request) => {
    const { id } = request.params as { id: string }
    const provider = deps.providers.getFull(id)
    if (!provider) throw new AppError('E_NOT_FOUND', '这个模型配置不存在', { context: { id } })

    const client = createLlmClient(provider, { timeoutMs: 30_000 })
    const started = Date.now()
    const result = await client.chat({
      model: provider.model,
      messages: [{ role: 'user', content: '只回复两个字：可用' }],
      temperature: 0,
      maxTokens: 16,
      jsonMode: false,
    })
    deps.logger.info('模型连通性测试', { providerId: id, model: provider.model, ms: Date.now() - started })
    return { ok: true, ms: Date.now() - started, sample: result.text.slice(0, 80), usage: result.usage }
  })
}
