import { beforeEach, vi } from 'vitest'

/**
 * §11 约定：测试永不联网。
 * 任何测试里出现真实 fetch 都说明 mock 没做，直接失败比悄悄调 API 好。
 */
beforeEach(() => {
  vi.stubGlobal('fetch', () => {
    throw new Error('[测试禁令] 测试中禁止联网。请在 providers 层注入 mock 客户端，而不是真的发请求。')
  })
})
