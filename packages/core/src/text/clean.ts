/**
 * 文本清洗：只做"显然不是正文"的清理，不做任何改写。
 * 报错比悄悄改坏好——所以只删能明确识别的页眉页脚与纯标点行。
 */

const PAGE_NUMBER_LINE = /^[\s\-—–_=·]*\d{1,4}[\s\-—–_=·]*$/
const PAGE_LABEL_LINE = /^(第\s*\d+\s*页(\s*[/／]?\s*共?\s*\d+\s*页)?|page\s+\d+(\s+of\s+\d+)?|[-—]\s*\d+\s*[-—])$/i
const PUNCT_ONLY_LINE = /^[\s\p{P}\p{S}]+$/u
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g

export interface CleanResult {
  text: string
  removedLines: number
}

export function cleanText(raw: string): CleanResult {
  const normalized = raw.replace(/\r\n?/g, '\n').replace(ZERO_WIDTH, '')
  const kept: string[] = []
  let removedLines = 0

  for (const line of normalized.split('\n')) {
    const trimmedEnd = line.replace(/[ \t]+$/, '')
    const probe = trimmedEnd.trim()

    if (probe === '') {
      kept.push('')
      continue
    }
    if (PAGE_NUMBER_LINE.test(probe) || PAGE_LABEL_LINE.test(probe)) {
      removedLines += 1
      continue
    }
    // 纯符号行（分隔线、装饰符）保留一个空行占位，避免把段落粘在一起
    if (PUNCT_ONLY_LINE.test(probe) && probe.length <= 12) {
      removedLines += 1
      kept.push('')
      continue
    }
    kept.push(trimmedEnd.replace(/^[ \t]+/, ''))
  }

  const text = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return { text, removedLines }
}

/** 去掉段落内部的换行（中文排版不需要行内换行；英文补一个空格） */
export function joinLines(lines: readonly string[]): string {
  let out = ''
  for (const line of lines) {
    const part = line.trim()
    if (part === '') continue
    if (out === '') {
      out = part
      continue
    }
    const needsSpace = /[A-Za-z0-9,.;:'"]$/.test(out) && /^[A-Za-z0-9("']/.test(part)
    out = needsSpace ? `${out} ${part}` : `${out}${part}`
  }
  return out
}
