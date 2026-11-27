import { EventEmitter } from 'node:events'

import { describe, expect, it } from 'vitest'
import type { FastifyReply } from 'fastify'

import { abortWhenClientGone } from './client-abort'

function fakeReply(writableFinished: boolean): { reply: FastifyReply; raw: EventEmitter } {
  const raw = new EventEmitter() as EventEmitter & { writableFinished: boolean }
  raw.writableFinished = writableFinished
  return { reply: { raw } as unknown as FastifyReply, raw }
}

describe('abortWhenClientGone', () => {
  it('响应还没写完连接就断了：取消在途请求', () => {
    const { reply, raw } = fakeReply(false)
    const controller = new AbortController()
    abortWhenClientGone(reply, controller)

    raw.emit('close')

    expect(controller.signal.aborted).toBe(true)
  })

  it('响应写完之后的 close 是正常结束，不取消', () => {
    const { reply, raw } = fakeReply(true)
    const controller = new AbortController()
    abortWhenClientGone(reply, controller)

    raw.emit('close')

    expect(controller.signal.aborted).toBe(false)
  })
})
