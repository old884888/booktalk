import type { FastifyReply } from 'fastify'

/**
 * 客户端断开时停掉在途请求。
 *
 * **别监听 `request.raw` 的 `'close'`**：从 Node 16 起它表示「这个请求已经收完了」，
 * 带 body 的 POST 一进 handler 就已经触发过——等于一开始就 abort，所有模型调用秒失败
 * （错误码 `E_LLM_TIMEOUT`，重试几次后报「模型请求超时或被取消」）。
 * 要听的是响应这一侧：`reply.raw` 的 `'close'` 才是「连接真的关了」。
 */
export function abortWhenClientGone(reply: FastifyReply, controller: AbortController): void {
  reply.raw.on('close', () => {
    // 正常写完响应也会触发 close，那种情况不算取消
    if (!reply.raw.writableFinished) controller.abort()
  })
}
