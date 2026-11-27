#!/usr/bin/env node
/**
 * §2 分层铁律的机器执行版：
 *   1) 依赖方向单向：web → server → {core, adapters, providers} → core
 *   2) 全仓库无循环依赖
 * 用自研 60 行替代 import/no-cycle + dependency-cruiser，少两个依赖，行为可预测。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const LAYERS = {
  'packages/core': [],
  'packages/adapters': ['packages/core'],
  'packages/providers': ['packages/core'],
  'apps/server': ['packages/core', 'packages/adapters', 'packages/providers'],
  'apps/web': ['packages/core'],
}

const files = []
function walk(dir) {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full)
    else if (/\.(ts|tsx)$/.test(full)) files.push(full)
  }
}
for (const layer of Object.keys(LAYERS)) walk(join(layer, 'src'))

const layerOf = (file) => {
  const rel = relative(process.cwd(), file).replaceAll('\\', '/')
  return Object.keys(LAYERS).find((l) => rel.startsWith(`${l}/`)) ?? null
}

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)[\s\S]*?from\s+['"]([^'"]+)['"]/g

function resolveSpecifier(fromFile, spec) {
  let base
  if (spec.startsWith('@booktalk/')) {
    base = join('packages', spec.slice('@booktalk/'.length), 'src', 'index.ts')
  } else if (spec.startsWith('.')) {
    base = resolve(dirname(fromFile), spec)
  } else {
    return null
  }
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

const graph = new Map()
const crossLayer = []
const unresolved = []

for (const file of files) {
  const source = readFileSync(file, 'utf8')
  const deps = new Set()
  for (const match of source.matchAll(IMPORT_RE)) {
    const spec = match[1]
    const target = resolveSpecifier(file, spec)
    if (target) {
      deps.add(target)
      const from = layerOf(file)
      const to = layerOf(target)
      if (from && to && from !== to && !LAYERS[from].includes(to)) {
        crossLayer.push(`${relative(process.cwd(), file)} → ${relative(process.cwd(), target)}（${from} 不允许依赖 ${to}）`)
      }
    } else if (spec.startsWith('@booktalk/') || spec.startsWith('.')) {
      unresolved.push(`${relative(process.cwd(), file)} → ${spec}`)
    }
  }
  graph.set(file, [...deps])
}

const cycles = []
const state = new Map()
function dfs(node, stack) {
  state.set(node, 'visiting')
  for (const dep of graph.get(node) ?? []) {
    if (state.get(dep) === 'visiting') {
      const cycle = [...stack.slice(stack.indexOf(dep)), dep].map((f) => relative(process.cwd(), f))
      cycles.push(cycle.join(' → '))
    } else if (!state.has(dep)) {
      dfs(dep, [...stack, dep])
    }
  }
  state.set(node, 'done')
}
for (const node of graph.keys()) if (!state.has(node)) dfs(node, [node])

const problems = [...crossLayer.map((m) => `[分层] ${m}`), ...cycles.map((c) => `[循环] ${c}`)]
const notes = unresolved.map((u) => `[未解析] ${u}（若是 npm 包可忽略）`)

for (const n of notes) console.warn(`[warn] ${n}`)
if (problems.length > 0) {
  for (const p of problems) console.error(`[error] ${p}`)
  process.exit(1)
}
console.log(`[ok] 分层与循环依赖检查通过（${files.length} 个文件）`)
