#!/usr/bin/env node
/**
 * 导出冒烟：导出 EPUB → 下载 → 解包检查 → 再用本项目自己的导入器读回来。
 * 用法：先 pnpm dev，再 node scripts/smoke-export.mjs [bookId] [styleId] [mode]
 */
import { unzipSync } from 'fflate'

const base = process.env.BOOKTALK_BASE ?? 'http://127.0.0.1:8787'
const styleId = process.argv[3] ?? 'storyteller'
const mode = process.argv[4] ?? 'L2'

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

let bookId = process.argv[2]

try {
  if (!bookId) {
    const library = await api('/api/books')
    const book = [...library.books].sort((a, b) => a.chapterCount - b.chapterCount)[0]
    if (!book) throw new Error('书架是空的')
    bookId = book.id
    console.log(`[1] 用最短的一本：《${book.title}》${book.chapterCount} 章\n`)
  }

  console.log(`[2] 导出 ${styleId} / ${mode}`)
  const { export: result } = await api(`/api/books/${bookId}/export`, json({ styleId, mode }))
  console.log(`     ${result.chapters} 章 · 图 ${result.images} 张 · ${(result.sizeBytes / 1024).toFixed(1)} KB`)
  console.log(`     标题：${result.title}`)
  check(result.chapters > 0, '导出报告里有章节')
  check(result.id.includes(styleId) && result.id.includes(mode), '目录名包含风格与档位')

  console.log('\n[3] 下载并解包')
  const response = await fetch(`${base}/api/books/${bookId}/exports/${result.id}/book.epub`)
  check(response.ok, `下载成功（${response.status}）`)
  check(response.headers.get('content-type') === 'application/epub+zip', 'Content-Type 是 application/epub+zip')
  const bytes = new Uint8Array(await response.arrayBuffer())
  const files = unzipSync(bytes)
  const names = Object.keys(files)
  const decode = (name) => new TextDecoder().decode(files[name] ?? new Uint8Array())

  check(names[0] === 'mimetype', 'mimetype 是压缩包第一个条目')
  check(decode('mimetype') === 'application/epub+zip', 'mimetype 内容正确')
  for (const required of ['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/toc.ncx', 'OEBPS/notice.xhtml']) {
    check(names.includes(required), `包含 ${required}`)
  }

  const chapterFiles = names.filter((name) => /^OEBPS\/text\/ch-\d+\.xhtml$/.test(name))
  check(chapterFiles.length === result.chapters, `章节页数一致（${chapterFiles.length}）`)

  const first = decode(chapterFiles[0])
  check(first.length > 200, '首页正文非空')
  check(/<h[1-3] class="chapter-title">/.test(first), '首页有章标题')
  check(decode('OEBPS/notice.xhtml').includes('AI'), '声明页写明 AI 改写')

  const opf = decode('OEBPS/content.opf')
  for (const image of names.filter((name) => name.startsWith('OEBPS/assets/'))) {
    const href = image.replace('OEBPS/', '')
    check(opf.includes(`href="${href}"`), `图片 ${href} 登记在 manifest 里`)
  }

  console.log('\n[4] 用自己的导入器读回来（结构自洽性）')
  const form = new FormData()
  form.append('file', new Blob([bytes], { type: 'application/epub+zip' }), 'roundtrip.epub')
  const imported = await api('/api/books/import', { method: 'POST', body: form })
  check(imported.book.chapters.length > 0, `重新解析出 ${imported.book.chapters.length} 章`)
  await api(`/api/books/${imported.book.id}`, { method: 'DELETE' })
  console.log('     （已删除回读用的临时书）')

  console.log('\n[5] 拆册：只导前两章，另起一本')
  const partial = await api(
    `/api/books/${bookId}/export`,
    json({ styleId, mode, chapters: [0, 1], title: '卷一 冒烟测试' }),
  )
  check(partial.export.chapters === 2, `这一本只有 2 章（实际 ${partial.export.chapters}）`)
  check(partial.export.title === '卷一 冒烟测试', '自定义书名生效')
  check(partial.export.scope.includes('1'), `范围描述：${partial.export.scope}`)

  const list = await api(`/api/books/${bookId}/exports`)
  check(list.exports.length >= 2, `导出记录累计 ${list.exports.length} 本`)
  check(list.exports[0].title === '卷一 冒烟测试', `最新一本排在最前：${list.exports[0].title}`)

  console.log('\n全部通过。')
} catch (error) {
  console.error(`\n失败：${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
