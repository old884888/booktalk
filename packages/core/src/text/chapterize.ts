import type { BlockKind } from '../ir/types'

/**
 * EPUB 这类结构化输入的块：顺序和图片位置都要原样带过去。
 * 图片块只记资源路径，正文一个字都不给模型看。
 */
export interface ChapterBlockDraft {
  kind: BlockKind
  text: string
  /** 图片块：本书目录下的资源路径（assets/0001-fig.jpg） */
  asset?: string
  /** 图片在压缩包里的原始路径，只用于排查 */
  srcRef?: string
}

export interface ChapterDraft {
  title: string
  level: 1 | 2 | 3
  body: string
  /** 有结构化块时优先用它；body 只用于字数统计与前置页判断 */
  blocks?: ChapterBlockDraft[]
  /** 在原文件中的起始行（1-based），用于 UI 定位 */
  startLine: number
}

export interface ChapterizeOptions {
  /** 低于这个长度的章节会被认为切分过碎 */
  minChapterChars?: number
  /** 没有标题时按多少字自动分节 */
  fallbackChunkChars?: number
}

export interface ChapterizeResult {
  chapters: ChapterDraft[]
  strategy: 'headings' | 'fallback'
  warnings: string[]
}

const VOLUME = /^第\s*[零〇一二三四五六七八九十百千万两0-9]+\s*[卷部]/
const CHAPTER = /^第\s*[零〇一二三四五六七八九十百千万两0-9]+\s*[章回节话]/
const CHAPTER_EN = /^chapter\s+[0-9ivxlcdm]+\b/i
const NUMERIC = /^(\d{1,4})\s*([.、．:：]\s*)?$/
const SPECIAL = /^(序|序言|自序|代序|序章|前言|引子|楔子|开篇|尾声|后记|跋|结语|终章|附录|番外)/

const MAX_TITLE_CHARS = 40
const ENDS_WITH_BODY_PUNCT = /[。！？；，、]$/

interface Heading {
  line: number
  title: string
  level: 1 | 2 | 3
}

function isBlank(line: string | undefined): boolean {
  return line === undefined || line.trim() === ''
}

/** 单行能不能当标题（不看上下文） */
export function detectHeading(line: string): { title: string; level: 1 | 2 | 3 } | null {
  const text = line.trim()
  if (text.length === 0 || text.length > MAX_TITLE_CHARS) return null
  // 标题不会以句读收尾——这条挡掉了"第二章里，他说……"这类正文
  if (ENDS_WITH_BODY_PUNCT.test(text)) return null

  if (VOLUME.test(text)) return { title: text, level: 1 }
  if (CHAPTER.test(text)) return { title: text, level: 2 }
  if (CHAPTER_EN.test(text)) return { title: text, level: 2 }
  if (SPECIAL.test(text) && text.length <= 12) return { title: text, level: 2 }
  if (NUMERIC.test(text) && text.length <= 8) return { title: text, level: 2 }
  return null
}

/**
 * 多策略打分：单看正则必然误判，必须结合"顶格、前后空行、长度"这些排版线索。
 * 阈值故意偏高——宁可回退到自动分节，也不要切出 200 个假章节。
 */
function findHeadings(lines: readonly string[]): Heading[] {
  const headings: Heading[] = []

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    const detected = detectHeading(line)
    if (!detected) continue

    let score = 2
    if (isBlank(lines[index - 1])) score += 1
    if (isBlank(lines[index + 1])) score += 1
    if (line === line.trimStart()) score += 1
    if (detected.title.length <= 20) score += 1

    const threshold = NUMERIC.test(detected.title) ? 6 : 4
    if (score >= threshold) headings.push({ line: index, title: detected.title, level: detected.level })
  }
  return headings
}

export function chapterize(text: string, options: ChapterizeOptions = {}): ChapterizeResult {
  const minChapterChars = options.minChapterChars ?? 80
  const fallbackChunkChars = options.fallbackChunkChars ?? 3_000
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const warnings: string[] = []

  const headings = findHeadings(lines)
  const usable = headings.length >= 3 && averageChapterLengthBelow(lines, headings) >= minChapterChars

  if (!usable) {
    if (headings.length > 0) warnings.push(`只识别到 ${headings.length} 个标题，已改为按约 ${fallbackChunkChars} 字自动分节`)
    else warnings.push(`没有识别到章节标题，已按约 ${fallbackChunkChars} 字自动分节`)
    const chapters = fallbackChunk(text, fallbackChunkChars)
    return { chapters, strategy: 'fallback', warnings }
  }

  const chapters: ChapterDraft[] = []
  const preambleEnd = headings[0]?.line ?? 0
  const preamble = lines.slice(0, preambleEnd).join('\n').trim()
  if (preamble !== '') {
    if (preamble.length >= 200) {
      chapters.push({ title: '前言', level: 2, body: preamble, startLine: 1 })
      warnings.push(`首个标题之前有 ${preamble.length} 字内容，已作为「前言」保留`)
    } else {
      warnings.push(`首个标题之前有 ${preamble.length} 字内容，过短已忽略`)
    }
  }

  for (let index = 0; index < headings.length; index += 1) {
    const current = headings[index]
    if (!current) continue
    const next = headings[index + 1]
    const end = next ? next.line : lines.length
    const body = lines.slice(current.line + 1, end).join('\n').trim()
    chapters.push({ title: current.title, level: current.level, body, startLine: current.line + 1 })
  }

  const deduped = dedupeAdjacentHeadings(chapters)
  if (deduped.removed > 0) warnings.push(`合并了 ${deduped.removed} 处重复/断开的标题（同一章标题连续出现两次）`)

  const withBody = deduped.chapters.filter((chapter) => chapter.body.trim() !== '')
  const droppedEmpty = deduped.chapters.length - withBody.length
  if (droppedEmpty > 0) warnings.push(`丢弃了 ${droppedEmpty} 个只有标题、没有正文的条目（如"番外完"这类标记）`)

  return { chapters: withBody, strategy: 'headings', warnings }
}

function normalizeHeading(title: string): string {
  return title.replace(/\s/g, '')
}

/**
 * 下载站导出的 TXT 常把章标题连写两遍，而且长短不一：
 *   "第14章 信口雌黄"（无正文） / "第14章"（正文跟在后面）
 * 所以除了完全同名的，还要处理"一个是另一个前缀"的情况，否则会切出一堆空章。
 */
function dedupeAdjacentHeadings(chapters: readonly ChapterDraft[]): { chapters: ChapterDraft[]; removed: number } {
  const out: ChapterDraft[] = []
  let removed = 0
  for (const chapter of chapters) {
    const previous = out[out.length - 1]
    if (previous && previous.body.trim() === '') {
      const before = normalizeHeading(previous.title)
      const current = normalizeHeading(chapter.title)
      if (before === current || before.startsWith(current) || current.startsWith(before)) {
        const title = previous.title.length >= chapter.title.length ? previous.title : chapter.title
        out[out.length - 1] = { ...chapter, title }
        removed += 1
        continue
      }
    }
    out.push(chapter)
  }
  return { chapters: out, removed }
}

function averageChapterLengthBelow(lines: readonly string[], headings: readonly Heading[]): number {
  let total = 0
  for (let index = 0; index < headings.length; index += 1) {
    const current = headings[index]
    if (!current) continue
    const end = headings[index + 1]?.line ?? lines.length
    total += lines.slice(current.line + 1, end).join('').length
  }
  return total / Math.max(1, headings.length)
}

/** 无标题文本：按段落边界凑到目标字数，不硬切句子 */
function fallbackChunk(text: string, chunkChars: number): ChapterDraft[] {
  const blocks = text.split(/\n\s*\n/)
  const chapters: ChapterDraft[] = []
  let buffer: string[] = []
  let size = 0
  let startLine = 1
  let cursor = 1

  const flush = (): void => {
    if (buffer.length === 0) return
    chapters.push({
      title: `第 ${chapters.length + 1} 节`,
      level: 2,
      body: buffer.join('\n\n').trim(),
      startLine,
    })
    buffer = []
    size = 0
    startLine = cursor
  }

  for (const block of blocks) {
    const trimmed = block.trim()
    const lineCount = block.split('\n').length + 1
    if (trimmed === '') {
      cursor += lineCount
      continue
    }
    buffer.push(trimmed)
    size += trimmed.length
    cursor += lineCount
    if (size >= chunkChars) flush()
  }
  flush()
  return chapters
}
