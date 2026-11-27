#!/usr/bin/env node
/**
 * §1.1 / §1.2 的机器执行版：文件名与行数红线。
 * 约定写在 docs/工程约定.md，这里只负责在 CI 里拦人。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOTS = ['packages', 'apps']
const FORBIDDEN_STEMS = new Set(['utils', 'helpers', 'common', 'misc', 'manager', 'shared'])
const HARD_MAX_LINES = 1000
const SOFT_MAX_LINES = 600

const problems = []
const warnings = []

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full)
    else check(full)
  }
}

function check(file) {
  const rel = relative(process.cwd(), file).replaceAll('\\', '/')
  const name = rel.split('/').pop() ?? ''

  if (/\.(ts|tsx)$/.test(name)) {
    const stem = name.replace(/\.tsx?$/, '').replace(/-(test|spec)$/, '')
    if (FORBIDDEN_STEMS.has(stem)) {
      problems.push(`${rel}  禁用文件名「${stem}」：这类名字说明职责没想清楚，请按概念命名`)
    }
    const codeLines = readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => {
        const t = l.trim()
        return t !== '' && !t.startsWith('//') && !t.startsWith('/*') && !t.startsWith('*')
      }).length
    if (codeLines > HARD_MAX_LINES) problems.push(`${rel}  ${codeLines} 行，超过 ${HARD_MAX_LINES} 行红线`)
    else if (codeLines > SOFT_MAX_LINES) warnings.push(`${rel}  ${codeLines} 行，超过 ${SOFT_MAX_LINES} 行（需在文件头写 WHY-NOT-SPLIT）`)
  }
}

for (const root of ROOTS) {
  try {
    walk(root)
  } catch {
    // 目录可能还没建，忽略
  }
}

for (const w of warnings) console.warn(`[warn] ${w}`)
if (problems.length > 0) {
  for (const p of problems) console.error(`[error] ${p}`)
  process.exit(1)
}
console.log(`[ok] 文件命名与行数检查通过（warn ${warnings.length}）`)
