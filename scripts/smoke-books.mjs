#!/usr/bin/env node
/**
 * 端到端冒烟：对着一个已启动的服务，走完"导入 → 读章 → 改名 → 合并 → 删除 → 删书"。
 * 用法：先 pnpm dev，再 node scripts/smoke-books.mjs [baseUrl]
 * 它会在结束时删掉自己建的书，保持书架干净。
 */
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const base = process.argv[2] ?? 'http://127.0.0.1:8787'
const created = []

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

async function upload(filePath, filename) {
  const bytes = await readFile(filePath)
  const form = new FormData()
  form.append('file', new Blob([bytes]), filename)
  const result = await api('/api/books/import', { method: 'POST', body: form })
  created.push(result.book.id)
  return result
}

try {
  console.log(`目标服务：${base}`)
  const health = await api('/api/health')
  check(health.ok === true, `服务在线（${health.db.tables.length} 张表）`)

  console.log('\n[1] 导入 TXT')
  const txt = await upload(join(root, 'samples', 'sample-chapters.txt'), 'sample-chapters.txt')
  check(txt.book.chapters.length === 3, 'TXT 切出 3 章')
  check(txt.book.meta.title === 'sample-chapters', '书名取自文件名')
  const txtId = txt.book.id

  console.log('\n[2] 读第一章')
  const first = await api(`/api/books/${txtId}/chapters/0`)
  check(first.chapter.title === '第一章 渡口风雪', '章标题正确')
  check(first.chapter.blocks[0].kind === 'heading', '首块是标题块')
  check(first.chapter.blocks.length >= 4, `正文 ${first.chapter.blocks.length} 段`)

  console.log('\n[3] 改名')
  const renamed = await api(`/api/books/${txtId}/chapters/0`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '第一章 渡口（改名后）' }),
  })
  check(renamed.book.chapters[0].title === '第一章 渡口（改名后）', '索引已更新')
  const afterRename = await api(`/api/books/${txtId}/chapters/0`)
  check(afterRename.chapter.blocks[0].text === '第一章 渡口（改名后）', '正文首块同步更新')

  console.log('\n[4] 合并下一章')
  const merged = await api(`/api/books/${txtId}/chapters/0/merge-next`, { method: 'POST' })
  check(merged.book.chapters.length === 2, '章节数 3 → 2')
  const mergedChapter = await api(`/api/books/${txtId}/chapters/0`)
  check(mergedChapter.chapter.blocks.length > first.chapter.blocks.length, '合并后段落变多')

  console.log('\n[5] 删除一章')
  const afterDelete = await api(`/api/books/${txtId}/chapters/0`, { method: 'DELETE' })
  check(afterDelete.book.chapters.length === 1, '章节数 2 → 1')
  check(afterDelete.book.chapters[0].idx === 0, 'idx 已重排为 0')

  console.log('\n[6] 导入 EPUB')
  const epub = await upload(join(root, 'samples', 'sample-book.epub'), 'sample-book.epub')
  check(epub.book.meta.title === '渡口（示例书）', '书名来自 OPF 元数据')
  check(epub.book.meta.author === '示例作者', '作者来自 OPF 元数据')
  check(epub.book.chapters.length === 3, 'EPUB 解出 3 章')
  check(epub.book.chapters[0].title === '第一章 渡口风雪', '章节标题来自 nav 目录')

  console.log('\n[7] 列表')
  const list = await api('/api/books')
  check(list.books.length >= 2, `书架里有 ${list.books.length} 本`)
  check(
    list.books.every((book) => book.chapterCount > 0 && book.charCount > 0),
    '每本都有章节数与字数',
  )

  console.log('\n[8] 清理')
  for (const id of created) await api(`/api/books/${id}`, { method: 'DELETE' })
  const after = await api('/api/books')
  check(after.books.every((book) => !created.includes(book.id)), '测试书已删除')

  console.log('\n全部通过。')
} catch (error) {
  console.error(`\n失败：${error instanceof Error ? error.message : String(error)}`)
  for (const id of created) {
    await api(`/api/books/${id}`, { method: 'DELETE' }).catch(() => undefined)
  }
  process.exit(1)
}
