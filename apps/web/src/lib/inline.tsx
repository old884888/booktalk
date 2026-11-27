import { Fragment } from 'react'

interface InlineRun {
  text: string
  bold: boolean
  italic: boolean
}

// 与 packages/core/src/text/inline.ts 保持同一套标记；这里只负责渲染，不参与导出
const TOKEN = /(\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g

function parseInline(text: string): InlineRun[] {
  const runs: InlineRun[] = []
  let cursor = 0

  for (const match of text.matchAll(TOKEN)) {
    const raw = match[0]
    const index = match.index ?? 0
    if (index > cursor) runs.push({ text: text.slice(cursor, index), bold: false, italic: false })

    if (raw.startsWith('***')) runs.push({ text: raw.slice(3, -3), bold: true, italic: true })
    else if (raw.startsWith('**')) runs.push({ text: raw.slice(2, -2), bold: true, italic: false })
    else runs.push({ text: raw.slice(1, -1), bold: false, italic: true })
    cursor = index + raw.length
  }

  if (cursor < text.length) runs.push({ text: text.slice(cursor), bold: false, italic: false })
  return runs
}

/** 复制到剪贴板时去掉标记，只留文字 */
export function plainInline(text: string): string {
  return parseInline(text)
    .map((run) => run.text)
    .join('')
}

/** 正文里的 `**粗体**` / `*斜体*`；没闭合的标记原样显示 */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((run, index) => {
        const key = `${index}-${run.text.length}`
        if (run.bold && run.italic) {
          return (
            <strong key={key}>
              <em>{run.text}</em>
            </strong>
          )
        }
        if (run.bold) return <strong key={key}>{run.text}</strong>
        if (run.italic) return <em key={key}>{run.text}</em>
        return <Fragment key={key}>{run.text}</Fragment>
      })}
    </>
  )
}
