import { joinLines } from './clean'

/** 超过这个长度、且中间没有空行的段，按句末切一刀，避免单段几千字 */
const MAX_PARAGRAPH_CHARS = 1_200
const TERMINAL_PUNCT = /[。！？…」』”》）)]$/
/** 硬换行文本的特征：大量行长度接近同一个值 */
const WRAP_SAMPLE_MIN = 30
const WRAP_RATIO = 0.55

/** 判断是不是"每行按固定宽度硬折行"的排版（老 TXT 常见） */
export function looksHardWrapped(body: string): boolean {
  const lengths = body
    .split('\n')
    .map((line) => line.trim().length)
    .filter((length) => length > 0)

  if (lengths.length < WRAP_SAMPLE_MIN) return false

  const buckets = new Map<number, number>()
  for (const length of lengths) {
    const bucket = Math.round(length / 4) * 4
    buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1)
  }
  let mode = 0
  let modeCount = 0
  for (const [bucket, count] of buckets) {
    if (count > modeCount) {
      mode = bucket
      modeCount = count
    }
  }
  if (mode < 20 || mode > 80) return false
  return modeCount / lengths.length >= WRAP_RATIO
}

export function splitParagraphs(body: string): string[] {
  const text = body.replace(/\r\n?/g, '\n').trim()
  if (text === '') return []

  const raw = looksHardWrapped(text) ? splitHardWrapped(text) : splitBlankLineSeparated(text)
  return raw.flatMap(splitOversized).filter((paragraph) => paragraph.trim() !== '')
}

/** 硬折行：行尾出现句末标点就收一段 */
function splitHardWrapped(text: string): string[] {
  const paragraphs: string[] = []
  let buffer: string[] = []

  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') {
      if (buffer.length > 0) {
        paragraphs.push(joinLines(buffer))
        buffer = []
      }
      continue
    }
    buffer.push(trimmed)
    if (TERMINAL_PUNCT.test(trimmed) && buffer.join('').length >= 20) {
      paragraphs.push(joinLines(buffer))
      buffer = []
    }
  }
  if (buffer.length > 0) paragraphs.push(joinLines(buffer))
  return paragraphs
}

/** 空行分段：段落内部的单换行是折行残留，直接粘回去 */
function splitBlankLineSeparated(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((chunk) => joinLines(chunk.split('\n')))
    .filter((chunk) => chunk !== '')
}

/** 单段过长时按句末切分，避免后续切块时把一句话劈开 */
function splitOversized(paragraph: string): string[] {
  if (paragraph.length <= MAX_PARAGRAPH_CHARS) return [paragraph]

  const sentences = paragraph.split(/(?<=[。！？…])/u)
  const out: string[] = []
  let buffer = ''
  for (const sentence of sentences) {
    if (buffer.length + sentence.length > MAX_PARAGRAPH_CHARS && buffer !== '') {
      out.push(buffer)
      buffer = ''
    }
    buffer += sentence
  }
  if (buffer !== '') out.push(buffer)
  return out
}
