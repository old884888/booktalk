import { setTimeout as delay } from 'node:timers/promises'

import type { JobHandler } from './types'

/**
 * M0 用来验证队列、进度、SSE 的假任务。
 * M2 接入真实改写流水线后，这个 handler 会被 convert-book 取代。
 */
export const demoHandler: JobHandler = async (ctx) => {
  const steps = 10
  for (let step = 1; step <= steps; step += 1) {
    await delay(220)
    if (ctx.signal.aborted) return
    ctx.report((step / steps) * 100, `第 ${step}/${steps} 步`)
  }
  ctx.logger.info('演示任务跑完', { payload: ctx.payload })
}

export const jobHandlers = {
  demo: demoHandler,
} as const
