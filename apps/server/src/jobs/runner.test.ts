import { AppError } from '@booktalk/core'
import { describe, expect, it } from 'vitest'

import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createLogger } from '../log/logger'
import { JobRunner } from './runner'
import type { JobHandler } from './types'

function setup(handlers: Record<string, JobHandler>, concurrency = 2) {
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const logs: string[] = []
  const runner = new JobRunner({
    db: db.raw,
    logger: createLogger({ level: 'debug', sink: (line) => logs.push(line) }),
    handlers,
    concurrency,
    pollMs: 10,
  })
  return { db, runner, logs }
}

describe('JobRunner 正常路径', () => {
  it('跑完一个任务：done、进度 100、attempts 1', async () => {
    const { db, runner } = setup({ demo: async (ctx) => ctx.report(40) })
    const job = runner.enqueue('demo', { a: 1 })
    expect(job.status).toBe('pending')

    runner.tick()
    await runner.whenIdle()

    const done = runner.get(job.id)
    expect(done?.status).toBe('done')
    expect(done?.progress).toBe(100)
    expect(done?.attempts).toBe(1)
    expect(done?.finishedAt).not.toBeNull()
    db.raw.close()
  })

  it('并发上限生效：concurrency=1 时一次只领一条', async () => {
    const { db, runner } = setup({ demo: async () => {} }, 1)
    runner.enqueue('demo')
    runner.enqueue('demo')

    expect(runner.tick()).toBe(1)
    await runner.whenIdle()
    expect(runner.tick()).toBe(1)
    await runner.whenIdle()

    const jobs = runner.list()
    expect(jobs.every((job) => job.status === 'done')).toBe(true)
    db.raw.close()
  })

  it('进度会被 clamp 到 0~100', async () => {
    const { db, runner } = setup({ demo: async (ctx) => ctx.report(9999) })
    const job = runner.enqueue('demo')
    runner.tick()
    await runner.whenIdle()
    expect(runner.get(job.id)?.progress).toBe(100)
    db.raw.close()
  })
})

describe('JobRunner 恢复与失败', () => {
  it('recoverOrphans 把卡在 running 的任务放回队列', () => {
    const { db, runner } = setup({ demo: async () => {} })
    const job = runner.enqueue('demo')
    db.raw.prepare(`UPDATE jobs SET status = 'running' WHERE id = ?`).run(job.id)

    expect(runner.recoverOrphans()).toBe(1)
    expect(runner.get(job.id)?.status).toBe('pending')
    db.raw.close()
  })

  it('不可重试的错误直接失败，不浪费重试次数', async () => {
    const { db, runner } = setup({
      demo: async () => {
        throw new AppError('E_JOB_HANDLER', '参数错了', { retriable: false })
      },
    })
    const job = runner.enqueue('demo')
    runner.tick()
    await runner.whenIdle()

    const failed = runner.get(job.id)
    expect(failed?.status).toBe('failed')
    expect(failed?.attempts).toBe(1)
    expect(failed?.error).toContain('参数错了')
    db.raw.close()
  })

  it('可重试的错误会重试到上限', async () => {
    let calls = 0
    const { db, runner } = setup({
      demo: async () => {
        calls += 1
        throw new AppError('E_JOB_HANDLER', '网络抖动', { retriable: true })
      },
    })
    const job = runner.enqueue('demo', {}, 2)

    runner.tick()
    await runner.whenIdle()
    expect(runner.get(job.id)?.status).toBe('pending')

    runner.tick()
    await runner.whenIdle()

    expect(calls).toBe(2)
    expect(runner.get(job.id)?.status).toBe('failed')
    expect(runner.get(job.id)?.attempts).toBe(2)
    db.raw.close()
  })

  it('没有注册处理器的任务类型会失败并写清原因', async () => {
    const { db, runner } = setup({})
    const job = runner.enqueue('convert-book')
    runner.tick()
    await runner.whenIdle()

    const failed = runner.get(job.id)
    expect(failed?.status).toBe('failed')
    expect(failed?.error).toContain('没有注册处理器')
    db.raw.close()
  })

  it('pending 任务可以取消，running 的不行', () => {
    const { db, runner } = setup({ demo: async () => {} })
    const job = runner.enqueue('demo')
    expect(runner.cancel(job.id)).toBe(true)
    expect(runner.get(job.id)?.status).toBe('cancelled')
    expect(runner.cancel(job.id)).toBe(false)
    db.raw.close()
  })

  it('取消运行中的任务：abort 掉请求，标 cancelled，不再排回队列', async () => {
    const { db, runner } = setup({
      demo: async (ctx) => {
        await new Promise<void>((resolve) => {
          if (ctx.signal.aborted) return resolve()
          ctx.signal.addEventListener('abort', () => resolve(), { once: true })
        })
        throw new AppError('E_LLM_TIMEOUT', '请求被中止', { retriable: true })
      },
    })
    const job = runner.enqueue('demo')
    runner.tick()
    expect(runner.cancel(job.id)).toBe(true)
    await runner.whenIdle()

    const cancelled = runner.get(job.id)
    expect(cancelled?.status).toBe('cancelled')
    expect(cancelled?.attempts).toBe(1)
    db.raw.close()
  })

  it('stop() 会先 abort 在跑的任务，不会卡到请求超时', async () => {
    const { db, runner } = setup({
      demo: async (ctx) => {
        await new Promise<void>((resolve) => {
          if (ctx.signal.aborted) return resolve()
          ctx.signal.addEventListener('abort', () => resolve(), { once: true })
        })
      },
    })
    const job = runner.enqueue('demo')
    runner.tick()
    await runner.stop()

    expect(runner.get(job.id)?.status).toBe('cancelled')
    db.raw.close()
  })
})
