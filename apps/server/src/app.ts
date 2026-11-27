import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import { isAppError } from '@booktalk/core'
import Fastify from 'fastify'
import type { FastifyError, FastifyInstance } from 'fastify'

import type { ServerConfig } from './config'
import type { Db } from './db/client'
import type { JobRunner } from './jobs/runner'
import type { Logger } from './log/logger'
import { registerBookRoutes } from './routes/books'
import { registerBookRewriteRoutes } from './routes/book-rewrite'
import { registerExportRoutes } from './routes/export'
import { registerHealthRoutes } from './routes/health'
import { registerJobRoutes } from './routes/jobs'
import { registerProviderRoutes } from './routes/providers'
import { registerRewriteRoutes } from './routes/rewrite'
import { registerStyleDraftRoutes } from './routes/style-draft'
import { registerStyleRoutes } from './routes/styles'
import { registerTryOnRoutes } from './routes/tryon'
import type { ProviderStore } from './settings/provider-store'
import type { StyleStore } from './styles/style-store'

const MAX_UPLOAD_BYTES = 300 * 1024 * 1024

export interface AppDeps {
  config: ServerConfig
  db: Db
  runner: JobRunner
  logger: Logger
  version: string
  providers: ProviderStore
  styles: StyleStore
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    bodyLimit: 8 * 1024 * 1024,
  })

  app.addHook('onResponse', (request, reply, done) => {
    deps.logger.info('http', {
      method: request.method,
      url: request.url,
      status: reply.statusCode,
      ms: Math.round(reply.elapsedTime),
    })
    done()
  })

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = resolveStatus(error)
    deps.logger.error('请求失败', {
      method: request.method,
      url: request.url,
      status,
      message: error.message,
    })
    reply.code(status).send({
      error: error.message,
      code: isAppError(error) ? error.code : undefined,
    })
  })

  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES } })

  registerHealthRoutes(app, { db: deps.db, startedAt: Date.now(), version: deps.version })
  registerBookRoutes(app, { dataDir: deps.config.dataDir, db: deps.db.raw, logger: deps.logger })
  registerJobRoutes(app, { runner: deps.runner })
  registerProviderRoutes(app, { providers: deps.providers, logger: deps.logger })
  registerStyleRoutes(app, { styles: deps.styles })
  registerStyleDraftRoutes(app, {
    dataDir: deps.config.dataDir,
    providers: deps.providers,
    logger: deps.logger,
  })
  registerTryOnRoutes(app, {
    dataDir: deps.config.dataDir,
    providers: deps.providers,
    logger: deps.logger,
    styles: deps.styles,
  })
  registerRewriteRoutes(app, {
    dataDir: deps.config.dataDir,
    providers: deps.providers,
    logger: deps.logger,
    styles: deps.styles,
  })
  registerBookRewriteRoutes(app, {
    dataDir: deps.config.dataDir,
    providers: deps.providers,
    logger: deps.logger,
    styles: deps.styles,
    runner: deps.runner,
  })
  registerExportRoutes(app, { dataDir: deps.config.dataDir, logger: deps.logger, styles: deps.styles })

  // 生产形态：server 顺带托管 web 产物；开发时前端跑在 Vite 上，这里不生效
  const hasWebDist = existsSync(join(deps.config.webDist, 'index.html'))
  if (hasWebDist) {
    await app.register(fastifyStatic, { root: deps.config.webDist })
    const indexHtml = readFileSync(join(deps.config.webDist, 'index.html'), 'utf8')
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) return reply.code(404).send({ error: '接口不存在' })
      return reply.type('text/html; charset=utf-8').send(indexHtml)
    })
  } else {
    app.setNotFoundHandler((_request, reply) =>
      reply.code(404).send({ error: '接口不存在', hint: '前端产物未构建，开发时请访问 Vite 端口' }),
    )
  }

  return app
}

/** AppError 一律 400/404；上传超限、Fastify 自带错误保留原状态码 */
function resolveStatus(error: FastifyError): number {
  if (isAppError(error)) return error.code === 'E_NOT_FOUND' ? 404 : 400
  if (error.name === 'ZodError') return 400
  const status = error.statusCode
  return typeof status === 'number' && status >= 400 && status < 600 ? status : 500
}
