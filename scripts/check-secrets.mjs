#!/usr/bin/env node
/**
 * 提交前的最后一道闸：别把 Key、书稿、本机路径带进仓库。
 *
 * 用法：node scripts/check-secrets.mjs
 *   - 仓库里（有 .git）只扫 `git ls-files` 列出的文件，也就是真正会推上去的那些；
 *   - 没有 git 时扫全目录，跳过 node_modules / data / dist。
 * 命中任何一条就退出码 1，CI 会红。
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const ROOT = process.cwd()
const SKIP_DIRS = new Set(['node_modules', 'data', 'dist', 'coverage', '.git', '.turbo'])
const MAX_TEXT_BYTES = 2 * 1024 * 1024
const MAX_FILE_BYTES = 5 * 1024 * 1024
const TEXT_FILE = /\.(ts|tsx|js|mjs|cjs|json|md|txt|ya?ml|css|html|ps1|bat|cmd|sh|sql|toml|ini|example)$/i

/** 命中即失败：这些字符串一旦推上去，撤回也没用（历史里还在） */
const RULES = [
  { name: 'OpenAI / DeepSeek 形 API Key', pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'GitHub token', pattern: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
  { name: 'AWS access key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Slack token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: '私钥文件内容', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: '长串直接赋给 key / secret / token', pattern: /(?:api[_-]?key|secret|access[_-]?token)\s*[:=]\s*['"][A-Za-z0-9_+-]{24,}['"]/i },
  { name: 'Windows 本机路径', pattern: /[A-Za-z]:\\Users\\[^\\\s'"]+/ },
  { name: 'macOS 本机路径', pattern: /\/Users\/[a-z0-9._-]+\/(?:Documents|Desktop|Downloads)\//i },
]

/** 这些路径根本不该进仓库：书稿、数据库、密钥 */
const FORBIDDEN_PATH = [
  { name: '书稿数据目录', pattern: /(^|\/)data\// },
  { name: '密钥文件', pattern: /\.key$/ },
  { name: 'SQLite 数据库', pattern: /\.db(-journal|-wal)?$/ },
  { name: '打包产物', pattern: /\.zip$/ },
]

function trackedFiles() {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
      .split('\0')
      .filter(Boolean)
  } catch {
    return walk(ROOT)
  }
}

function walk(dir) {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.github') continue
    if (SKIP_DIRS.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...walk(full))
    else files.push(relative(ROOT, full).split(sep).join('/'))
  }
  return files
}

const problems = []
const files = trackedFiles()

for (const file of files) {
  for (const rule of FORBIDDEN_PATH) {
    if (rule.pattern.test(file)) problems.push(`[${rule.name}] ${file}`)
  }

  let size = 0
  try {
    size = statSync(join(ROOT, file)).size
  } catch {
    continue
  }
  if (size > MAX_FILE_BYTES) {
    problems.push(`[文件过大 ${(size / 1024 / 1024).toFixed(1)}MB] ${file}`)
    continue
  }
  if (size > MAX_TEXT_BYTES || !TEXT_FILE.test(file)) continue

  let text = ''
  try {
    text = readFileSync(join(ROOT, file), 'utf8')
  } catch {
    continue
  }
  const lines = text.split('\n')
  for (const rule of RULES) {
    lines.forEach((line, index) => {
      if (!rule.pattern.test(line)) return
      problems.push(`[${rule.name}] ${file}:${index + 1}  ${clip(line)}`)
    })
  }
}

function clip(line) {
  const trimmed = line.trim()
  return trimmed.length <= 100 ? trimmed : `${trimmed.slice(0, 100)}…`
}

if (problems.length > 0) {
  console.error(`发现 ${problems.length} 处不该提交的内容：\n`)
  for (const problem of problems) console.error(`  ${problem}`)
  console.error('\n先把它们挪出仓库或加进 .gitignore；已经提交过的话，光删文件不够，要清历史。')
  process.exit(1)
}

console.log(`[ok] 没发现 Key / 书稿 / 本机路径（扫了 ${files.length} 个文件）`)
