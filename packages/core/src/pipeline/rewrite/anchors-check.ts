import { ANCHOR_REPORT_VERSION } from './anchors-types'
import type { AnchorFinding, AnchorReport } from './anchors-types'
import type { Anchor } from './anchors'
import { datesMatch, extractAnchors, stripSpaces } from './anchors'

const MAX_FINDINGS = 50

export const EMPTY_ANCHOR_REPORT: AnchorReport = { version: ANCHOR_REPORT_VERSION, checked: 0, findings: [], omitted: 0 }

function snippetAt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 18)
  const end = Math.min(text.length, index + length + 22)
  const head = start > 0 ? '…' : ''
  const tail = end < text.length ? '…' : ''
  return `${head}${text.slice(start, end).replace(/\s+/g, ' ')}${tail}`
}

/** 只写年份的日期，如 2000年；用来和裸数字 2000 互相覆盖 */
function dateYear(anchor: Anchor): number | null {
  if (anchor.kind !== 'date' || anchor.date?.year === undefined) return null
  return anchor.date.month === undefined && anchor.date.day === undefined ? anchor.date.year : null
}

function integerValue(anchor: Anchor): number | null {
  if (anchor.kind !== 'number') return null
  const value = Number(anchor.normalized.slice('number:'.length))
  return Number.isInteger(value) ? value : null
}

function coveredByOutput(anchor: Anchor, output: readonly Anchor[], outputText: string): boolean {
  if (anchor.kind === 'name') {
    return stripSpaces(outputText).includes(stripSpaces(anchor.content ?? ''))
  }
  if (anchor.kind === 'date') {
    if (output.some((item) => item.kind === 'date' && item.date !== undefined && datesMatch(anchor.date ?? {}, item.date))) {
      return true
    }
    const year = dateYear(anchor)
    return year !== null && output.some((item) => integerValue(item) === year)
  }
  if (output.some((item) => item.kind === anchor.kind && item.normalized === anchor.normalized)) return true
  // 2000 与 2000年 只是写法差异，不算改事实
  const value = integerValue(anchor)
  return value !== null && output.some((item) => dateYear(item) === value)
}

function coveredBySource(anchor: Anchor, source: readonly Anchor[], sourceText: string): boolean {
  if (anchor.kind === 'name') {
    return stripSpaces(sourceText).includes(stripSpaces(anchor.content ?? ''))
  }
  if (anchor.kind === 'date') {
    if (source.some((item) => item.kind === 'date' && item.date !== undefined && datesMatch(anchor.date ?? {}, item.date))) {
      return true
    }
    const year = dateYear(anchor)
    return year !== null && source.some((item) => integerValue(item) === year)
  }
  if (source.some((item) => item.kind === anchor.kind && item.normalized === anchor.normalized)) return true
  const value = integerValue(anchor)
  return value !== null && source.some((item) => dateYear(item) === value)
}

function compareAnchors(
  sourceText: string,
  source: readonly Anchor[],
  rewrittenText: string,
  rewritten: readonly Anchor[],
): AnchorFinding[] {
  const findings: AnchorFinding[] = []
  const seen = new Set<string>()

  const add = (finding: AnchorFinding): void => {
    const key = `${finding.side}|${finding.kind}|${finding.normalized}`
    if (seen.has(key)) return
    seen.add(key)
    findings.push(finding)
  }

  for (const anchor of source) {
    if (anchor.weak === true) continue
    if (coveredByOutput(anchor, rewritten, rewrittenText)) continue
    add({
      kind: anchor.kind,
      side: 'missing',
      value: anchor.value,
      normalized: anchor.normalized,
      snippet: snippetAt(sourceText, anchor.index, anchor.length),
    })
  }

  for (const anchor of rewritten) {
    if (anchor.weak === true) continue
    if (coveredBySource(anchor, source, sourceText)) continue
    add({
      kind: anchor.kind,
      side: 'extra',
      value: anchor.value,
      normalized: anchor.normalized,
      snippet: snippetAt(rewrittenText, anchor.index, anchor.length),
    })
  }

  return findings
}

function countUnique(anchors: readonly Anchor[]): number {
  return new Set(anchors.filter((anchor) => anchor.weak !== true).map((anchor) => `${anchor.kind}|${anchor.normalized}`)).size
}

/** 单段比对：原文有、改写没有 → missing；改写多出来 → extra */
export function checkAnchors(sourceText: string, rewrittenText: string): AnchorFinding[] {
  return compareAnchors(sourceText, extractAnchors(sourceText), rewrittenText, extractAnchors(rewrittenText))
}

export interface AnchorBlock {
  id: string
  source: string
  rewritten: string
}

/** 逐段比对，带块 id；整章模式传一个 block 即可 */
export function checkAnchorBlocks(blocks: readonly AnchorBlock[]): AnchorReport {
  const findings: AnchorFinding[] = []
  let checked = 0

  for (const block of blocks) {
    const source = extractAnchors(block.source)
    checked += countUnique(source)
    const rewritten = extractAnchors(block.rewritten)
    for (const finding of compareAnchors(block.source, source, block.rewritten, rewritten)) {
      findings.push({ ...finding, blockId: block.id })
    }
  }

  return {
    version: ANCHOR_REPORT_VERSION,
    checked,
    findings: findings.slice(0, MAX_FINDINGS),
    omitted: Math.max(0, findings.length - MAX_FINDINGS),
  }
}

/** 分块改写时把各块报告拼起来；blockId 已经唯一，不需要再去重 */
export function mergeAnchorReports(reports: readonly AnchorReport[]): AnchorReport {
  const findings = reports.flatMap((report) => report.findings)
  const checked = reports.reduce((sum, report) => sum + report.checked, 0)
  const omitted = reports.reduce((sum, report) => sum + report.omitted, 0) + Math.max(0, findings.length - MAX_FINDINGS)
  return { version: ANCHOR_REPORT_VERSION, checked, findings: findings.slice(0, MAX_FINDINGS), omitted }
}
