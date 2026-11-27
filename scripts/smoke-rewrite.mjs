#!/usr/bin/env node
/**
 * 整章改写链路冒烟：配模型 → 挑一章 → 逐段改写 → 校验 → 读回落盘结果。
 * 用法：先 node scripts/mock-llm.mjs，再 pnpm dev，最后 node scripts/smoke-rewrite.mjs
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

  const created = await api(
    '/api/providers',
    json({ name: '本地模拟（演示用）', baseUrl: mockBase, model: 'mock-writer', apiKey: 'sk-mock', priceIn: 1, priceOut: 8 }),
  )
  providerId = created.provider.id
  console.log('[1] 模型配置就绪')

  const library = await api('/api/books')
  const book = library.books.find((item) => item.chapterCount > 0)
  if (!book) throw new Error('书架是空的，先导入一本书')
  const chapter = await api(`/api/books/${book.id}/chapters/0`)
  const paragraphs = chapter.chapter.blocks.filter((block) => block.kind === 'para' && block.text.trim() !== '')
  console.log(`\n[2] 用《${book.title}》第 1 章：${chapter.chapter.blocks.length} 块，其中 ${paragraphs.length} 段正文`)

  console.log('\n[3] 逐段改写（说书人 / L2）')
  const { version } = await api(
    `/api/books/${book.id}/chapters/0/rewrite`,
    json({ styleId: 'storyteller', mode: 'L2', providerId }),
  )

  check(version.status === 'ok', `校验通过（${version.status}）`)
  check(version.blocks.length === paragraphs.length, `段落一一对齐：${version.blocks.length} 段`)
  check(version.blocks.every((block) => block.rewritten.trim() !== ''), '每段都有改写结果')
  check(version.ratio >= 0.85 && version.ratio <= 1.3, `长度比合理：${version.ratio}`)
  check(version.meta.usage.input > 0 && version.meta.usage.output > 0, 'token 用量已回填')
  check(version.meta.cost !== null, `成本已估算：¥${version.meta.cost.amount.toFixed(4)}`)

  console.log('\n  原文 → 改写（第一段）')
  console.log(`  ${version.blocks[0].original.slice(0, 60)}…`)
  console.log(`  ${version.blocks[0].rewritten.slice(0, 60)}…`)

  console.log('\n[4] 重新读回落盘结果')
  const saved = await api(`/api/books/${book.id}/chapters/0/rewrite?styleId=storyteller&mode=L2`)
  check(saved.version !== null, '历史版本可读回')
  check(saved.version.status === 'ok', '落盘状态一致')
  check(saved.version.blocks.length === version.blocks.length, '落盘段落数一致')

  console.log('\n[5] 换一个不存在的风格应被拒绝')
  try {
    await api(`/api/books/${book.id}/chapters/0/rewrite`, json({ styleId: 'nope', mode: 'L2', providerId }))
    throw new Error('应当被拒绝')
  } catch (error) {
    check(String(error.message).includes('404'), '未知风格返回 404')
  }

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
