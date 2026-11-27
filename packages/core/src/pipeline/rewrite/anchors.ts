import { detectHeading } from '../../text/chapterize'
import type { AnchorKind } from './anchors-types'

export type { AnchorFinding, AnchorKind, AnchorReport } from './anchors-types'

/** 一次分析里已经占用的字符区间：日期/百分比/专名里的数字不再重复当普通数字 */
type Span = readonly [number, number]

export interface AnchorDate {
  year?: number
  month?: number
  day?: number
}

export interface Anchor {
  kind: AnchorKind
  /** 原文里的写法，用于界面展示 */
  value: string
  /** 归一化后的比对键，数字/百分比/日期只比语义，专名比内容 */
  normalized: string
  index: number
  length: number
  /** 日期用：按已有精度拆开，允许「1998年」与「1998-03-15」互相覆盖 */
  date?: AnchorDate
  /** 专名用：括号里的内容 */
  content?: string
  /** 弱锚点（单个中文数字+量词）：只用于互相覆盖，不单独报缺失/新增 */
  weak?: boolean
}

const NAME_PATTERNS = [/《([^》\n]{1,40})》/g, /「([^」\n]{1,40})」/g, /『([^』\n]{1,40})』/g]
const CN_DIGIT: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}
const CN_UNIT = '岁|元|块|公里|米|厘米|公斤|千克|吨|年|月|日|天|周|小时|分钟|秒|个|只|条|张|次|遍|人|位|名|家|间|层|页|章|节|倍'
const CN_YEAR = '[〇零一二三四五六七八九]{2,4}'
const CN_MONTH_DAY = '[一二三四五六七八九十]{1,3}'
const NUMERIC = '\\d{1,2}'

/** 全角数字与百分号先转半角，否则同一句话里 ３ 和 3 会被当成两个事实 */
function normalizeWidth(input: string): string {
  return input
    .replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/％/g, '%')
}

export function stripSpaces(input: string): string {
  return input.replace(/\s+/g, '')
}

/** 只认 一九九八 / 二〇二四 这种逐位写法；「二十年」是时长，不是年份 */
function parseCnYear(raw: string): number | null {
  let text = ''
  for (const char of raw) {
    const digit = CN_DIGIT[char]
    if (digit === undefined) return null
    text += String(digit)
  }
  return text === '' ? null : Number(text)
}

/** 四十 → 40，一百零五 → 105，十五 → 15；支持「三十点五」这种小数 */
function parseCnNumber(raw: string): number | null {
  // 一九九八 / 二〇二四 这种逐位写法先按年份式解析，否则会被当成个位数。
  // 至少要三位：两位数的「七八」「八九」不是年份，是「乱七八糟」这类成语的一部分
  if (/^[〇零一二三四五六七八九]{4}$/.test(raw)) {
    let digits = ''
    for (const char of raw) {
      const digit = CN_DIGIT[char]
      if (digit === undefined) return null
      digits += String(digit)
    }
    return Number(digits)
  }
  const [integerPart, decimalPart] = raw.split('点')
  const integer = parseCnInteger(integerPart ?? '')
  if (integer === null) return null
  if (decimalPart === undefined) return integer
  let digits = ''
  for (const char of decimalPart) {
    const digit = CN_DIGIT[char]
    if (digit === undefined) return null
    digits += String(digit)
  }
  return Number(`${integer}.${digits}`)
}

function parseCnInteger(raw: string): number | null {
  if (raw === '') return null
  let total = 0
  let section = 0
  let number = 0
  let previousMultiplier = false
  for (const char of raw) {
    const digit = CN_DIGIT[char]
    if (digit !== undefined) {
      // 两个数字连写（「七八」「三九」）不是合法数字，是成语/口语；
      // 「一百零五」里的零把 number 归零了，不会误伤
      if (number !== 0) return null
      number = digit
      previousMultiplier = false
      continue
    }
    if (char === '十' || char === '百' || char === '千') {
      // 「十十」「百十」这种连写不是合法数字，别硬当成 20
      if (previousMultiplier) return null
      const base = char === '十' ? 10 : char === '百' ? 100 : 1000
      section += (number === 0 ? 1 : number) * base
      number = 0
      previousMultiplier = true
      continue
    }
    if (char === '万' || char === '亿') {
      const base = char === '万' ? 10_000 : 100_000_000
      total = (total + section + number) * base
      section = 0
      number = 0
      previousMultiplier = false
      continue
    }
    return null
  }
  return total + section + number
}

function formatNumber(value: number): string {
  return String(Number(value.toFixed(6))).replace(/\.0$/, '')
}

function normalizeArabicNumber(raw: string): string | null {
  // 电子书里的千位分隔符常常是空格或窄空格（「7 630亿」），和逗号一样按同一个数认
  const cleaned = raw.replace(/[,\s\u00A0\u2009\u202F]/g, '')
  if (!Number.isFinite(Number(cleaned))) return null
  if (cleaned.includes('.')) {
    return cleaned.replace(/0+$/, '').replace(/\.$/, '')
  }
  return cleaned.replace(/^0+(?=\d)/, '')
}

function overlaps(spans: readonly Span[], start: number, end: number): boolean {
  return spans.some(([from, to]) => start < to && end > from)
}

function pushAnchor(anchors: Anchor[], spans: Span[], anchor: Anchor): void {
  anchors.push(anchor)
  spans.push([anchor.index, anchor.index + anchor.length])
}

function dateAnchor(value: string, index: number, date: AnchorDate): Anchor {
  const key = [date.year, date.month, date.day].filter((part) => part !== undefined).join('-')
  return { kind: 'date', value, normalized: `date:${key}`, index, length: value.length, date }
}

/**
 * 日期按精度兼容：只比双方都写了的字段。
 * 1998年 ≡ 1998年3月 ≡ 1998-03-15；1998-03 与 1998-04 不算。
 */
export function datesMatch(source: AnchorDate, rewritten: AnchorDate): boolean {
  if (source.year !== undefined && rewritten.year !== undefined && source.year !== rewritten.year) return false
  if (source.month !== undefined && rewritten.month !== undefined && source.month !== rewritten.month) return false
  if (source.day !== undefined && rewritten.day !== undefined && source.day !== rewritten.day) return false
  return true
}

const DATE_PATTERNS: Array<{ pattern: RegExp; date: (match: RegExpExecArray) => AnchorDate | null }> = [
  {
    pattern: /(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/g,
    date: (match) => {
      const year = Number(match[1])
      const month = Number(match[2])
      const day = Number(match[3])
      return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { year, month, day } : null
    },
  },
  {
    pattern: /(\d{4})\s*[-/.年]\s*(\d{1,2})\s*月/g,
    date: (match) => {
      const year = Number(match[1])
      const month = Number(match[2])
      return month >= 1 && month <= 12 ? { year, month } : null
    },
  },
  {
    pattern: /(\d{4})\s*年/g,
    date: (match) => {
      const year = Number(match[1])
      return year >= 1000 ? { year } : null
    },
  },
  {
    pattern: new RegExp(`(${CN_YEAR})\\s*年(?:\\s*(${CN_MONTH_DAY}|${NUMERIC})\\s*月)?(?:\\s*(${CN_MONTH_DAY}|${NUMERIC})\\s*日)?`, 'g'),
    date: (match) => {
      const year = parseCnYear(match[1] ?? '')
      if (year === null) return null
      const parsed: AnchorDate = { year }
      const month = match[2] === undefined ? null : /^\d+$/.test(match[2]) ? Number(match[2]) : parseCnNumber(match[2])
      if (month !== null) {
        if (month < 1 || month > 12) return null
        parsed.month = month
        const day = match[3] === undefined ? null : /^\d+$/.test(match[3]) ? Number(match[3]) : parseCnNumber(match[3])
        if (day !== null) {
          if (day < 1 || day > 31) return null
          parsed.day = day
        }
      }
      return parsed
    },
  },
  {
    pattern: new RegExp(`(${CN_MONTH_DAY}|${NUMERIC})\\s*月\\s*(${CN_MONTH_DAY}|${NUMERIC})\\s*日`, 'g'),
    date: (match) => {
      const month = /^\d+$/.test(match[1] ?? '') ? Number(match[1]) : parseCnNumber(match[1] ?? '')
      const day = /^\d+$/.test(match[2] ?? '') ? Number(match[2]) : parseCnNumber(match[2] ?? '')
      return month !== null && day !== null && month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { month, day } : null
    },
  },
]

/**
 * 带数字的成语不算事实锚点。
 * 只收常见的这些：宁可漏报一个成语，也不要把「正经八百」报成「原文没有 800」。
 */
const IDIOM = /乱七八糟|七上八下|七嘴八舌|横七竖八|七拼八凑|三心二意|三番五次|三六九等|五颜六色|五花八门|十有八九|八九不离十|一干二净|一五一十|正经八百|半斤八两|万无一失|万一/g

function maskIdioms(text: string, spans: Span[]): void {
  IDIOM.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = IDIOM.exec(text)) !== null) {
    spans.push([match.index, match.index + match[0].length])
  }
}

function extractNames(text: string, spans: Span[], anchors: Anchor[]): void {
  for (const pattern of NAME_PATTERNS) {
    pattern.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = pattern.exec(text)) !== null) {
      const raw = match[0]
      const content = (match[1] ?? '').trim()
      if (content === '') continue
      pushAnchor(anchors, spans, {
        kind: 'name',
        value: raw,
        normalized: `name:${stripSpaces(content)}`,
        index: match.index,
        length: raw.length,
        content,
      })
    }
  }
}

function extractDates(text: string, spans: Span[], anchors: Anchor[]): void {
  for (const { pattern, date } of DATE_PATTERNS) {
    pattern.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = pattern.exec(text)) !== null) {
      const end = match.index + match[0].length
      if (overlaps(spans, match.index, end)) continue
      const parsed = date(match)
      if (parsed === null) continue
      pushAnchor(anchors, spans, dateAnchor(match[0], match.index, parsed))
    }
  }
}

function extractPercents(text: string, spans: Span[], anchors: Anchor[]): void {
  const patterns: Array<{ regex: RegExp; value: (match: RegExpExecArray) => number | null }> = [
    {
      regex: /百分之\s*([零〇一二三四五六七八九十百千万两\d.]+)/g,
      value: (match) => {
        const raw = match[1] ?? ''
        return /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : parseCnNumber(raw)
      },
    },
    { regex: /(\d+(?:\.\d+)?)\s*%/g, value: (match) => Number(match[1]) },
  ]

  for (const { regex, value } of patterns) {
    regex.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = regex.exec(text)) !== null) {
      const end = match.index + match[0].length
      if (overlaps(spans, match.index, end)) continue
      const parsed = value(match)
      if (parsed === null) continue
      pushAnchor(anchors, spans, {
        kind: 'percent',
        value: match[0],
        normalized: `percent:${formatNumber(parsed)}`,
        index: match.index,
        length: match[0].length,
      })
    }
  }
}

/**
 * 「500亿」「3万」这种数后面跟量级词的写法，要按量级算。
 * 中文写法里量级是算进数字的（「五百亿」= 5e10），阿拉伯写法不算就会对不上——
 * 这正是「原文 7 630亿 / 改写七千六百三十亿」被误报成事实变了的原因。
 */
const CN_MAGNITUDE: Record<string, number> = { 万: 1e4, 亿: 1e8 }

function readMagnitude(text: string, end: number): { suffix: string; multiplier: number } {
  let index = end
  let multiplier = 1
  let suffix = ''
  for (;;) {
    // 「3 万件」这种数字和量级词之间带空格的写法也要认
    let probe = index
    while (text[probe] === ' ') probe += 1
    const unit = CN_MAGNITUDE[text[probe] ?? '']
    if (unit === undefined || unit <= multiplier) break
    multiplier *= unit
    suffix += text.slice(index, probe + 1)
    index = probe + 1
  }
  return { suffix, multiplier }
}

function extractArabicNumbers(text: string, spans: Span[], anchors: Anchor[]): void {
  // 千位分隔符可能是逗号，也可能是空格（「7 630亿」「1 000亿美元」）：一个数，别报成两个
  const regex = /\d{1,3}(?:[,\s]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(text)) !== null) {
    const end = match.index + match[0].length
    if (overlaps(spans, match.index, end)) continue
    const normalized = normalizeArabicNumber(match[0])
    if (normalized === null) continue
    const magnitude = readMagnitude(text, end)
    pushAnchor(anchors, spans, {
      kind: 'number',
      value: `${match[0]}${magnitude.suffix}`,
      normalized: `number:${formatNumber(Number(normalized) * magnitude.multiplier)}`,
      index: match.index,
      length: match[0].length + magnitude.suffix.length,
    })
  }
}

function extractChineseNumbers(text: string, spans: Span[], anchors: Anchor[]): void {
  // 多位数无条件认；单数字只在带量词时认，避免「一转眼」「三番五次」这种顺手报错
  const regex = new RegExp(`([零〇一二三四五六七八九十百千万亿两]{2,})|([零〇一二三四五六七八九十百千万两])\\s*(${CN_UNIT})`, 'g')
  let match: RegExpExecArray | null
  while ((match = regex.exec(text)) !== null) {
    const end = match.index + match[0].length
    if (overlaps(spans, match.index, end)) continue
    const value = parseCnNumber(match[1] ?? match[2] ?? '')
    if (value === null) continue
    pushAnchor(anchors, spans, {
      kind: 'number',
      value: match[0],
      normalized: `number:${formatNumber(value)}`,
      index: match.index,
      length: match[0].length,
      // 「一个」「一遍」这类常常只是量词，不进报告，只用来和阿拉伯数字互相覆盖
      ...(match[1] === undefined ? { weak: true } : {}),
    })
  }
}

/**
 * 章标题行整行不参与锚点。
 * 整章重写本来就禁止输出章标题（「不要章标题」写进了提示词），逐段改写也不会把标题块发去改，
 * 所以「第十一章」里的「十一」被报成缺失纯属噪声。
 */
function maskHeadingLines(text: string, spans: Span[]): void {
  let offset = 0
  for (const line of text.split('\n')) {
    if (detectHeading(line) !== null) spans.push([offset, offset + line.length])
    offset += line.length + 1
  }
}

export function extractAnchors(input: string): readonly Anchor[] {
  const text = normalizeWidth(input)
  const spans: Span[] = []
  const anchors: Anchor[] = []

  maskHeadingLines(text, spans)
  maskIdioms(text, spans)
  extractNames(text, spans, anchors)
  extractDates(text, spans, anchors)
  extractPercents(text, spans, anchors)
  extractArabicNumbers(text, spans, anchors)
  extractChineseNumbers(text, spans, anchors)

  return anchors.sort((a, b) => a.index - b.index)
}
