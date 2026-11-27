/**
 * 行内格式标记：只支持 `**粗体**` 与 `*斜体*`（`***x***` 视为两者叠加）。
 * 这是唯一一套在正文里传递格式的协议——不引 HTML，模型乱写时最坏就是退化成普通文字。
 */
export interface InlineRun {
  text: string
  bold: boolean
  italic: boolean
}

const TOKEN = /(\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g
const HAS_TOKEN = /(\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/

export function parseInline(text: string): InlineRun[] {
  const runs: InlineRun[] = []
  let cursor = 0

  for (const match of text.matchAll(TOKEN)) {
    const raw = match[0]
    const index = match.index ?? 0
    if (index > cursor) runs.push({ text: text.slice(cursor, index), bold: false, italic: false })

    if (raw.startsWith('***')) {
      runs.push({ text: raw.slice(3, -3), bold: true, italic: true })
    } else if (raw.startsWith('**')) {
      runs.push({ text: raw.slice(2, -2), bold: true, italic: false })
    } else {
      runs.push({ text: raw.slice(1, -1), bold: false, italic: true })
    }
    cursor = index + raw.length
  }

  if (cursor < text.length) runs.push({ text: text.slice(cursor), bold: false, italic: false })
  return runs
}

export function hasInlineMarkup(text: string): boolean {
  return HAS_TOKEN.test(text)
}

/** 去掉标记、保留文字；标题这种不该带格式的地方用 */
export function stripInlineMarkup(text: string): string {
  return parseInline(text)
    .map((run) => run.text)
    .join('')
}
