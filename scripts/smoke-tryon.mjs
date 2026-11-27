#!/usr/bin/env node
/**
 * 试穿链路冒烟：对着 mock-llm + 已启动的服务，走完
 *   建 Provider → 测连通 → 挑一本书 → 三种风格试穿 → 校验结果结构。
 * 用法：先 node scripts/mock-llm.mjs，再 pnpm dev，最后 node scripts/smoke-tryon.mjs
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

let providerId = null

try {
  console.log(`服务：${base}\n模拟端点：${mockBase}\n`)

  console.log('[1] 配置模型（指向本地模拟端点）')
  const created = await api(
    '/api/providers',
    json({ name: '本地模拟（演示用）', baseUrl: mockBase, model: 'mock-writer', apiKey: 'sk-mock', priceIn: 1, priceOut: 8 }),
  )
  providerId = created.provider.id
  check(created.provider.hasKey, 'Key 已保存')
  check(created.provider.keyHint.includes('mock'), `只回显尾号：${created.provider.keyHint}`)

  console.log('\n[2] 连通性测试')
  const tested = await api(`/api/providers/${providerId}/test`, { method: 'POST' })
  check(tested.ok === true, `连通成功（${tested.ms}ms）`)

  console.log('\n[3] 找一本有正文的书')
  const library = await api('/api/books')
  const book = library.books.find((item) => item.chapterCount > 0)
  if (!book) throw new Error('书架是空的，先导入一本书')
  check(Boolean(book.id), `用《${book.title}》第 1 章`)

  console.log('\n[4] 三种风格试穿')
  const started = Date.now()
  const { tryOn } = await api(
    `/api/books/${book.id}/try-on`,
    json({
      chapterIdx: 0,
      styleIds: ['storyteller', 'wry-history', 'academic'],
      mode: 'L2',
      maxChars: 600,
      providerId,
    }),
  )
  const ms = Date.now() - started

  check(tryOn.results.length === 3, '返回 3 个风格')
  check(
    tryOn.results.every((result) => result.ok),
    '三个都成功',
  )
  check(
    tryOn.results.every((result) => result.text.length > 20),
    '每篇都有正文',
  )
  check(
    tryOn.results.every((result) => result.usage.input > 0 && result.usage.output > 0),
    '用量已回填',
  )
  check(
    tryOn.results.every((result) => result.cost !== null),
    '成本已估算',
  )

  console.log(`\n  总耗时 ${ms}ms`)
  for (const result of tryOn.results) {
    console.log(`\n  【${result.styleName}】${result.usage.input + result.usage.output} tok · ¥${result.cost.amount.toFixed(4)}`)
    console.log(`  ${result.text.slice(0, 70)}…`)
  }

  console.log('\n[5] 参数校验')
  try {
    await api(`/api/books/${book.id}/try-on`, json({ chapterIdx: 0, styleIds: [] }))
    throw new Error('应当被拒绝')
  } catch (error) {
    check(String(error.message).includes('400'), '空风格列表被拒绝')
  }

  console.log('\n全部通过。')
  // 自己建的配置自己收走，别把用户的书架弄脏；想留着演示就加 --keep
  if (providerId && !process.argv.includes('--keep')) {
    await api(`/api/providers/${providerId}`, { method: 'DELETE' }).catch(() => undefined)
    console.log('（已清理本次创建的模型配置，加 --keep 可保留）')
  }
} catch (error) {
  console.error(`\n失败：${error instanceof Error ? error.message : String(error)}`)
  if (providerId) await api(`/api/providers/${providerId}`, { method: 'DELETE' }).catch(() => undefined)
  process.exit(1)
}
