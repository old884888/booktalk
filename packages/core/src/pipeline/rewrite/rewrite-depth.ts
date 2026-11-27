/**
 * 「改得够不够彻底」的机械度量。
 *
 * 用户的原话是"重写和重构不够彻底"。这件事以前只能靠眼睛看，
 * 于是模型学会了最省事的交差方式：给每段前面套一句"话说"，正文原样抄一遍。
 * 这里把它变成三个能算的数：
 *   1. 原文里有多少比例的 12 字连续片段原封不动出现在改写里；
 *   2. 有多少整句和原文一模一样；
 *   3. 是不是每段都用同一个词开头（机械套话）。
 * 三个数只要有一个触线，这一章就算"太浅"，上层会带着更强的要求重来一次。
 */

/** 连续多少字算"照抄"。专名、数字、引语本来就会重复，12 字以内不追究 */
export const COPY_RUN_CHARS = 12
/** 12 字片段重合超过这个比例，基本就是同义替换 */
export const TOO_SIMILAR_COVERED = 0.45
/** 整句照抄的占比；句子太少的章节不看这条 */
export const TOO_SIMILAR_SENTENCE_RATIO = 0.35
/** 同一个开头词覆盖多少段算机械套话 */
export const REPEATED_OPENING_SHARE = 0.6

/**
 * 评书/白话里最常见的机械开头。
 * 只认这一小张表，不做"任意两字前缀"的统计——中文小说里段落常以人名、
 * "他说""次日"起头，那是正常写法，按前缀频次判定会天天误伤。
 */
const MECHANICAL_OPENERS: readonly string[] = ['话说那', '话说', '却说', '且说', '单说', '再说', '列位', '看官', '欲知', '且听', '正是']

export interface DepthReport {
  /** 0..1：原文的 12 字片段有多少原样出现在改写里 */
  covered: number
  copiedSentences: number
  totalSentences: number
  /** 段落开头重复：{ prefix, count, total }；没有重复就是 null */
  opening: { prefix: string; count: number; total: number } | null
  tooShallow: boolean
  /** 给提示词/界面看的一句话，触线时说明哪一条没过 */
  note: string
}

const PUNCT = /[\s\p{P}\p{S}]/gu
const SENTENCE = /[。！？!?；;\n]+/
const LEADING = /^[\s"'「『『（(【《“‘·—\-…]+/

export function measureRewriteDepth(source: string, rewritten: string): DepthReport {
  const a = normalize(source)
  const b = normalize(rewritten)
  const empty = emptyReport()

  if (a.length < COPY_RUN_CHARS * 2 || b.length < COPY_RUN_CHARS) return empty

  const windows = new Set<string>()
  for (let index = 0; index + COPY_RUN_CHARS <= b.length; index += 1) {
    windows.add(b.slice(index, index + COPY_RUN_CHARS))
  }
  const total = a.length - COPY_RUN_CHARS + 1
  // 十几万字的长章不必逐字比：按步长抽样，比例照样准，内存和耗时都可控
  const step = Math.max(1, Math.ceil(total / 40_000))
  let hits = 0
  let sampled = 0
  for (let index = 0; index < total; index += step) {
    sampled += 1
    if (windows.has(a.slice(index, index + COPY_RUN_CHARS))) hits += 1
  }
  const covered = sampled === 0 ? 0 : hits / sampled

  const sourceSentences = new Set(sentences(source))
  const rewrittenSentences = sentences(rewritten)
  const copiedSentences = rewrittenSentences.filter((sentence) => sourceSentences.has(sentence)).length
  const opening = repeatedOpening(rewritten)

  const reasons: string[] = []
  if (covered >= TOO_SIMILAR_COVERED) {
    reasons.push(`有 ${Math.round(covered * 100)}% 的 ${COPY_RUN_CHARS} 字片段和原文一模一样`)
  }
  if (rewrittenSentences.length >= 6 && copiedSentences / rewrittenSentences.length >= TOO_SIMILAR_SENTENCE_RATIO) {
    reasons.push(`${rewrittenSentences.length} 句里有 ${copiedSentences} 句是原句`)
  }
  if (opening !== null) {
    reasons.push(`${opening.total} 段里有 ${opening.count} 段用「${opening.prefix}」开头`)
  }

  return {
    covered,
    copiedSentences,
    totalSentences: rewrittenSentences.length,
    opening,
    tooShallow: reasons.length > 0,
    note: reasons.length > 0 ? `改得太浅：${reasons.join('；')}` : '',
  }
}

function emptyReport(): DepthReport {
  return { covered: 0, copiedSentences: 0, totalSentences: 0, opening: null, tooShallow: false, note: '' }
}

function normalize(text: string): string {
  return text.replace(PUNCT, '')
}

function sentences(text: string): string[] {
  return text
    .split(SENTENCE)
    .map((sentence) => normalize(sentence))
    .filter((sentence) => sentence.length >= 8)
}

/**
 * 找"每段都用同一个套话开头"。
 * 只在段落足够多（≥4）、且同一个开场词覆盖 ≥60% 段落时才算。
 */
function repeatedOpening(text: string): { prefix: string; count: number; total: number } | null {
  const paragraphs = text
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
  if (paragraphs.length < 4) return null

  const heads = paragraphs.map((paragraph) => paragraph.replace(LEADING, ''))
  for (const opener of MECHANICAL_OPENERS) {
    const count = heads.filter((head) => head.startsWith(opener)).length
    if (count / paragraphs.length >= REPEATED_OPENING_SHARE) {
      return { prefix: opener, count, total: paragraphs.length }
    }
  }
  return null
}
