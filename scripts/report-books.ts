#!/usr/bin/env node
/**
 * 真实书体检：把一批 TXT / EPUB 逐个过一遍解析器，输出一张表。
 * 用法：pnpm report [目录] [--detail]（默认 samples/inbox）
 * 只读文件，不写数据库、不改动原文件。
 */
import { readdir, stat } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'

import { importEpub, importTxt } from '../packages/adapters/src/index'

const SUPPORTED = new Set(['.txt', '.epub'])

type Verdict = '正常' | '可疑' | '失败'

interface Row {
  name: string
  chapters: number
  chars: number
  avg: number
  ms: number
  title: string
  verdict: Verdict
  /** 结构性问题的原因（判定为可疑/失败时） */
  note: string
  /** 解析器的提示信息，仅供人工参考，不参与判定 */
  hint: string
  /** 前 3 章与后 2 章的标题，用于肉眼判断切得对不对 */
  sample: string[]
}

function pad(value: string, width: number): string {
  const visual = [...value].length
  return value + ' '.repeat(Math.max(0, width - visual))
}

/**
 * 判定只看结构性信号，不看 warning：
 * "跳过 4 个空白页" 是正常且正确的结果，不该让一本书变成可疑。
 */
function judge(chapters: number, chars: number, avg: number, emptyBodies: number): { verdict: Verdict; note: string } {
  if (chapters === 0 || chars === 0) return { verdict: '失败', note: '没解析出正文' }
  if (emptyBodies > 0) return { verdict: '可疑', note: `${emptyBodies} 章正文为空` }
  if (avg < 120) return { verdict: '可疑', note: '平均章长过短，可能切碎了' }
  if (chapters > 1500) return { verdict: '可疑', note: '章节数异常多，可能有假标题' }
  return { verdict: '正常', note: '' }
}

async function inspect(path: string): Promise<Row> {
  const name = path.split(/[\\/]/).pop() ?? path
  const ext = extname(path).toLowerCase()
  const start = Date.now()
  try {
    const book = ext === '.epub' ? await importEpub(path) : await importTxt(path)
    const ms = Date.now() - start
    const chars = book.chapters.reduce((sum, chapter) => sum + chapter.body.length, 0)
    const emptyBodies = book.chapters.filter((chapter) => chapter.body.trim() === '').length
    const avg = Math.round(chars / Math.max(1, book.chapters.length))
    return {
      name,
      chapters: book.chapters.length,
      chars,
      avg,
      ms,
      title: book.title,
      hint: book.warnings[0] ?? '',
      sample: [...book.chapters.slice(0, 3), ...book.chapters.slice(-2)].map((chapter) => chapter.title),
      ...judge(book.chapters.length, chars, avg, emptyBodies),
    }
  } catch (error) {
    return {
      name,
      chapters: 0,
      chars: 0,
      avg: 0,
      ms: Date.now() - start,
      title: '',
      verdict: '失败',
      note: error instanceof Error ? error.message : String(error),
      hint: '',
      sample: [],
    }
  }
}

const dir = resolve(process.argv[2] ?? 'samples/inbox')
let files: string[] = []
try {
  const entries = await readdir(dir)
  files = entries.filter((entry) => SUPPORTED.has(extname(entry).toLowerCase())).map((entry) => join(dir, entry))
} catch {
  console.error(`目录不存在：${dir}`)
  process.exit(1)
}

if (files.length === 0) {
  console.log(`目录里没有 TXT / EPUB：${dir}`)
  console.log('把书放进去再跑一次。')
  process.exit(0)
}

console.log(`体检目录：${dir}\n`)
const rows: Row[] = []
for (const file of files) {
  const info = await stat(file)
  process.stdout.write(`  解析 ${(info.size / 1024 / 1024).toFixed(1)}MB  ${file.split(/[\\/]/).pop()}\n`)
  rows.push(await inspect(file))
}

console.log('')
console.log(
  pad('文件', 34) + pad('章', 6) + pad('字数', 10) + pad('均章', 7) + pad('耗时', 8) + pad('判定', 6) + '说明',
)
console.log('-'.repeat(110))
for (const row of rows) {
  console.log(
    pad(row.name.slice(0, 32), 34) +
      pad(String(row.chapters), 6) +
      pad(String(row.chars), 10) +
      pad(String(row.avg), 7) +
      pad(`${row.ms}ms`, 8) +
      pad(row.verdict, 6) +
      (row.note || row.hint),
  )
}

const failed = rows.filter((row) => row.verdict === '失败').length
const suspicious = rows.filter((row) => row.verdict === '可疑').length
console.log('')
console.log(`共 ${rows.length} 本：正常 ${rows.length - failed - suspicious} · 可疑 ${suspicious} · 失败 ${failed}`)

if (process.argv.includes('--detail')) {
  for (const row of rows) {
    console.log(`\n[${row.verdict}] ${row.name}`)
    console.log(`  书名：${row.title || '（未解析出）'}`)
    if (row.hint) console.log(`  提示：${row.hint}`)
    for (const title of row.sample) console.log(`  · ${title}`)
  }
}
