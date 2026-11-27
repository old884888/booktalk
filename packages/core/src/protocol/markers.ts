/**
 * 标记协议：正文用 `@@p<id>@@ 段落文本` 传递，而不是 JSON。
 * 理由见 docs/技术选型与上下文架构-v0.1.md §B5：
 *   - 长中文塞 JSON 会转义、会截断、解析失败就整章报废
 *   - 标记可流式增量解析，进度条能按字走
 *   - 段落 id 天然存在，漏段检测退化成"数 id"
 * 只有元信息才走 JSON。
 */

export interface MarkedBlock {
  id: string
  text: string
}

export type ParseFailure =
  | { kind: 'empty-input' }
  | { kind: 'no-marker' }
  | { kind: 'duplicate-id'; id: string }
  | { kind: 'empty-body'; id: string }

export type ParseResult =
  | { ok: true; blocks: MarkedBlock[]; warnings: string[] }
  | { ok: false; failures: ParseFailure[] }

/** 标记必须独占行首；正文里出现的 `@@` 只要不在行首就不会被误判 */
const MARKER_LINE = /^@@p([A-Za-z0-9_-]{1,64})@@[ \t]?(.*)$/

export function serializeBlocks(blocks: readonly MarkedBlock[]): string {
  return `${blocks.map((block) => `@@p${block.id}@@ ${block.text}`).join('\n\n')}\n`
}

interface Draft {
  id: string
  lines: string[]
}

export function parseMarked(input: string): ParseResult {
  const normalized = input.replace(/\r\n?/g, '\n')
  if (normalized.trim() === '') return { ok: false, failures: [{ kind: 'empty-input' }] }

  const blocks: MarkedBlock[] = []
  const failures: ParseFailure[] = []
  const warnings: string[] = []
  const seen = new Set<string>()
  let draft: Draft | null = null
  let ignoringDuplicate = false
  let preambleLines = 0

  const flush = (): void => {
    if (!draft) return
    const text = draft.lines.join('\n').replace(/\s+$/, '')
    if (text.trim() === '') failures.push({ kind: 'empty-body', id: draft.id })
    else blocks.push({ id: draft.id, text })
    draft = null
  }

  for (const line of normalized.split('\n')) {
    const matched = MARKER_LINE.exec(line)
    if (matched) {
      flush()
      const id = matched[1] ?? ''
      const rest = matched[2] ?? ''
      // 重复 id 保留第一次出现的内容，后面那块整体忽略：这比重发整章便宜，也不会丢段
      if (seen.has(id)) {
        warnings.push(`段落 id 重复：${id}，已保留第一次出现的内容`)
        draft = null
        ignoringDuplicate = true
        continue
      }
      seen.add(id)
      ignoringDuplicate = false
      draft = { id, lines: rest === '' ? [] : [rest] }
      continue
    }
    if (draft) draft.lines.push(line)
    else if (!ignoringDuplicate && line.trim() !== '') preambleLines += 1
  }
  flush()

  if (preambleLines > 0) warnings.push(`首个标记之前有 ${preambleLines} 行文本，已忽略`)
  if (blocks.length === 0 && failures.length === 0) return { ok: false, failures: [{ kind: 'no-marker' }] }
  if (failures.length > 0) return { ok: false, failures }
  return { ok: true, blocks, warnings }
}

export interface CoverageReport {
  missing: string[]
  extra: string[]
  duplicated: string[]
  outOfOrder: boolean
  complete: boolean
}

/**
 * 漏段 / 加戏检测：原文 id 集合与输出 id 集合做机械比对。
 * 这是四道防幻觉闸里的第一道，靠代码判断，不靠模型自觉。
 */
export function checkCoverage(expectedIds: readonly string[], blocks: readonly MarkedBlock[]): CoverageReport {
  const gotIds = blocks.map((block) => block.id)
  const expectedSet = new Set(expectedIds)
  const gotSet = new Set(gotIds)

  const missing = expectedIds.filter((id) => !gotSet.has(id))
  const extra = gotIds.filter((id) => !expectedSet.has(id))
  const duplicated = gotIds.filter((id, index) => gotIds.indexOf(id) !== index)

  const shared = gotIds.filter((id) => expectedSet.has(id))
  const expectedOrder = expectedIds.filter((id) => gotSet.has(id))
  const outOfOrder = shared.join('|') !== expectedOrder.join('|')

  return { missing, extra, duplicated, outOfOrder, complete: missing.length === 0 && extra.length === 0 && duplicated.length === 0 }
}
