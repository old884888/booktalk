import type { FastifyInstance } from 'fastify'

import type { JobRunner } from '../jobs/runner'
import { isTerminal } from '../jobs/runner'

export interface JobDeps {
  runner: JobRunner
}

const STREAM_INTERVAL_MS = 300
const HEARTBEAT_EVERY = 20

export function registerJobRoutes(app: FastifyInstance, deps: JobDeps): void {
  app.post('/api/jobs/demo', async () => {
    const job = deps.runner.enqueue('demo', { note: '来自界面的演示任务' })
    return { job }
  })

  app.get('/api/jobs', async () => ({ jobs: deps.runner.list(20) }))

  app.post('/api/jobs/:id/cancel', async (request, reply) => {
    const { id } = request.params as { id: string }
    if (!deps.runner.cancel(id)) return reply.code(404).send({ error: '这个任务已经结束或不存在' })
    return { ok: true, job: deps.runner.get(id) }
  })

  app.get('/api/jobs/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const job = deps.runner.get(id)
    if (!job) return reply.code(404).send({ error: '任务不存在' })
    return { job }
  })

  /**
   * SSE 进度流。刻意用"轮询数据库 + 变化才推"而不是内存事件：
   * 进程重启后前端重连仍能拿到正确状态，不依赖任何进程内状态。
   */
  app.get('/api/jobs/:id/stream', (request, reply) => {
    const { id } = request.params as { id: string }
    if (!deps.runner.get(id)) {
      void reply.code(404).send({ error: '任务不存在' })
      return
    }

    reply.hijack()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })

    let timer: NodeJS.Timeout | null = null
    let ticks = 0
    let lastPayload = ''
    let closed = false

    const stop = (): void => {
      if (closed) return
      closed = true
      if (timer) clearInterval(timer)
      timer = null
      reply.raw.end()
    }

    const push = (): void => {
      const job = deps.runner.get(id)
      if (!job) {
        stop()
        return
      }
      const payload = JSON.stringify(job)
      if (payload !== lastPayload) {
        lastPayload = payload
        reply.raw.write(`data: ${payload}\n\n`)
      }
      ticks += 1
      if (ticks % HEARTBEAT_EVERY === 0) reply.raw.write(': ping\n\n')
      if (isTerminal(job)) {
        reply.raw.write(`event: done\ndata: ${payload}\n\n`)
        stop()
      }
    }

    timer = setInterval(push, STREAM_INTERVAL_MS)
    // 听响应那一侧：`request.raw` 的 close 在进 handler 时就触发过了，会立刻把流关掉
    reply.raw.on('close', stop)
    push()
  })
}
