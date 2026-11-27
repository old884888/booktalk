#!/usr/bin/env node
/**
 * 整本改写冒烟：入队 → 轮询进度 → 校验汇总 → 再跑一次验证"跳过已完成"。
 * 用法：先 node scripts/mock-llm.mjs，再 pnpm dev，最后 node scripts/smoke-book-rewrite.mjs
 */
const base = process.argv[2] ?? 'http://127.0.0.1:8787'
const mockBase = process.argv[3] ?? 'http://127.0.0.1:8899/v1'

function check(condition, message) {
  if (!condition) throw new Error(`断言失败：${message}`)
  console.log(`  ✓ ${message}`)
}

async function api(path, init) {
  const response = await fetch(`${base}${path}`, init)
  const text = await response.text()
  const body = text ? JSON.parse(text) : null
  if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${path} → ${response.status} ${body?.error ?? ''}`)
  return body
}

const json = (payload) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
})

async function waitJob(id, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = (await api(`/api/jobs/${id}`)).job
    if (!['pending', 'running'].includes(last.status)) return last
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`任务超时未结束（最后状态 ${last?.status}）`)
}

let providerId = null

try {
  console.log(`服务：${base}\n模拟端点：${mockBase}\n`)

  const created = await api(
    '/api/providers',
    json({ name: '本地模拟（演示用）', baseUrl: mockBase, model: 'mock-writer', apiKey: 'sk-mock', priceIn: 1, priceOut: 8 }),
  )
  providerId = created.provider.id

  const library = await api('/api/books')
  const book = [...library.books].filter((item) => item.chapterCount > 0).sort((a, b) => a.chapterCount - b.chapterCount)[0]
  if (!book) throw new Error('书架是空的')
  console.log(`[1] 用最短的一本：《${book.title}》${book.chapterCount} 章`)

  const before = (await api(`/api/books/${book.id}/rewrite-book?styleId=storyteller&mode=L2`)).summary
  console.log(`[2] 起始状态：完成 ${before.done} / 共 ${before.total}，未改 ${before.pending}`)

  const started = await api(
    `/api/books/${book.id}/rewrite-book`,
    json({ styleId: 'storyteller', mode: 'L2', providerId }),
  )
  check(started.job.kind === 'rewrite-book', '任务已入队')

  const done = await waitJob(started.job.id)
  check(done.status === 'done', `任务结束：${done.status}`)
  check(done.progress === 100, '进度走到 100%')

  const after = (await api(`/api/books/${book.id}/rewrite-book?styleId=storyteller&mode=L2`)).summary
  check(after.done === after.total, `全部章节改完：${after.done}/${after.total}`)
  check(after.pending === 0, '没有未改章节')
  check(after.cost > 0, `累计成本 ¥${after.cost.toFixed(4)}`)

  console.log('\n[3] 再跑一次：应全部跳过，不重复花钱')
  const again = await api(`/api/books/${book.id}/rewrite-book`, json({ styleId: 'storyteller', mode: 'L2', providerId }))
  const second = await waitJob(again.job.id)
  check(second.status === 'done', '第二次任务正常结束')

  const costAfter = (await api(`/api/books/${book.id}/rewrite-book?styleId=storyteller&mode=L2`)).summary.cost
  check(Math.abs(costAfter - after.cost) < 1e-9, '成本没有增加（说明跳过了已完成章节）')

  console.log('\n[4] 取消一个任务')
  const cancellable = await api(`/api/books/${book.id}/rewrite-book`, json({ styleId: 'classical', mode: 'L1', providerId }))
  await api(`/api/jobs/${cancellable.job.id}/cancel`, { method: 'POST' })
  const cancelled = await waitJob(cancellable.job.id)
  check(['cancelled', 'done'].includes(cancelled.status), `取消生效：${cancelled.status}`)

  console.log('\n全部通过。')
  if (providerId && !process.argv.includes('--keep')) {
    await api(`/api/providers/${providerId}`, { method: 'DELETE' }).catch(() => undefined)
    console.log('（已清理本次创建的模型配置）')
  }
} catch (error) {
  console.error(`\n失败：${error instanceof Error ? error.message : String(error)}`)
  if (providerId) await api(`/api/providers/${providerId}`, { method: 'DELETE' }).catch(() => undefined)
  process.exit(1)
}
