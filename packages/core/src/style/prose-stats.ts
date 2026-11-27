/**
 * 文本的"写法体检"。
 *
 * 让模型从一本书里学文风，最大的问题是它只会写形容词：
 * "简洁有力""画面感强""节奏明快"——这些话对改写毫无用处，改的时候没人知道怎么执行。
 * 所以先把能算的都算出来（句长、对话占比、逗号密度、段落长度），
 * 让模型基于数字下判断；卡里的「用词」也就有了可核对的依据，而不是凭感觉。
 */
export interface ProseStats {
  /** 去掉空白后的字数 */
  chars: number
  sentences: number
  /** 平均句长（含标点外的所有字符） */
  avgSentenceChars: number
  /** 短句（≤10 字）占全部句子的比例 */
  shortShare: number
  /** 长句（≥40 字）占比 */
  longShare: number
  /** 段落平均字数 */
  avgParagraphChars: number
  /** 引号里的字占全文比例（对话量） */
  dialogueShare: number
  /** 问句占比 */
  questionShare: number
  /** 感叹句占比 */
  exclaimShare: number
  /** 平均每句几个逗号（口语化程度） */
  commasPerSentence: number
}

const SENTENCE_END = /[。！？!?…]+/g
const WHITESPACE = /\s/g
const DIALOGUE = /[“”"「」『』]/g
const OPEN_QUOTES = ['“', '「', '『', '"']
const CLOSE_QUOTES = ['”', '」', '』', '"']

export function analyzeProse(text: string): ProseStats {
  const chars = text.replace(WHITESPACE, '').length
  const units = splitSentences(text)
  const sentences = units.length
  const lengths = units.map((unit) => unit.text.length)
  const sum = lengths.reduce((total, value) => total + value, 0)

  return {
    chars,
    sentences,
    avgSentenceChars: sentences === 0 ? 0 : round(sum / sentences),
    shortShare: share(lengths.filter((value) => value <= 10).length, sentences),
    longShare: share(lengths.filter((value) => value >= 40).length, sentences),
    avgParagraphChars: round(average(paragraphLengths(text))),
    dialogueShare: share(dialogueChars(text), chars),
    questionShare: share(units.filter((unit) => unit.end === '？' || unit.end === '?').length, sentences),
    exclaimShare: share(units.filter((unit) => unit.end === '！' || unit.end === '!').length, sentences),
    commasPerSentence: sentences === 0 ? 0 : round((text.match(/[，、；：]/g)?.length ?? 0) / sentences),
  }
}

/** 给人看/给提示词用的几行。数字一定要带上，否则模型又会退回去写形容词 */
export function describeProseStats(stats: ProseStats): string[] {
  if (stats.sentences === 0) return []
  return [
    `共 ${stats.chars} 字、${stats.sentences} 句，平均每句 ${stats.avgSentenceChars} 字`,
    `短句（≤10 字）占 ${percent(stats.shortShare)}，长句（≥40 字）占 ${percent(stats.longShare)}`,
    `段落平均 ${stats.avgParagraphChars} 字`,
    `对话（引号内）占 ${percent(stats.dialogueShare)}`,
    `问句占 ${percent(stats.questionShare)}，感叹句占 ${percent(stats.exclaimShare)}`,
    `平均每句 ${stats.commasPerSentence} 个逗号`,
  ]
}

interface SentenceUnit {
  text: string
  /** 这句结尾的标点，用来数问句/感叹句 */
  end: string
}

function splitSentences(text: string): SentenceUnit[] {
  const units: SentenceUnit[] = []
  let start = 0
  for (const matched of text.matchAll(SENTENCE_END)) {
    const index = matched.index ?? 0
    const body = text.slice(start, index).replace(WHITESPACE, '')
    if (body !== '') units.push({ text: body, end: matched[0].slice(0, 1) })
    start = index + matched[0].length
  }
  const tail = text.slice(start).replace(WHITESPACE, '')
  if (tail !== '') units.push({ text: tail, end: '' })
  return units
}

function paragraphLengths(text: string): number[] {
  return text
    .split(/\n+/)
    .map((paragraph) => paragraph.replace(WHITESPACE, '').length)
    .filter((length) => length > 0)
}

/** 引号里有多少字：成对匹配，没有闭合的不算 */
function dialogueChars(text: string): number {
  let total = 0
  let open = -1
  let openChar = ''
  let index = 0
  while (index < text.length) {
    const char = text[index] ?? ''
    if (open < 0 && OPEN_QUOTES.includes(char)) {
      open = index
      openChar = char
    } else if (open >= 0 && CLOSE_QUOTES[OPEN_QUOTES.indexOf(openChar)] === char) {
      total += index - open - 1
      open = -1
      openChar = ''
    }
    index += 1
  }
  return total
}

/** 引号总数（不进统计，但写测试时好用） */
export function countDialogues(text: string): number {
  return text.match(DIALOGUE)?.length ?? 0
}

function share(part: number, total: number): number {
  return total === 0 ? 0 : round(part / total)
}

function average(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`
}
