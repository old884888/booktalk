import type { WholeMode } from '../../style/types'
import { countChars } from '../../text/stats'
import type { AnchorReport } from './anchors-types'
import { checkAnchorBlocks, EMPTY_ANCHOR_REPORT } from './anchors-check'
import { LENGTH_WINDOW_MIN_CHARS, SHORT_CHAPTER_MIN_RATIO } from './verify'
import { measureRewriteDepth } from './rewrite-depth'
import type { RewriteIssue, RewriteStatus } from './verify'

/** 越出硬窗口直接判失败；落在软窗口外只是待复核 */
export const WHOLE_HARD_WINDOW = [0.7, 1.35] as const
export const WHOLE_SOFT_WINDOW = [0.75, 1.25] as const

export interface WholeVerifiedRewrite {
  status: RewriteStatus
  /** 去掉标题回声、规整过的正文（段落用空行分隔） */
  text: string
  issues: RewriteIssue[]
  /** 事实锚点报告：只提示，不参与 status 判定 */
  anchors: AnchorReport
  ratio: number
  inputChars: number
  outputChars: number
}

const MARKER = /@@p[A-Za-z0-9_-]{0,64}@@/
const CHAPTER_HEADING = /^第[0-9一二三四五六七八九十百千零两]{1,6}章[\s\u3000]*(.*)$/

/**
 * 清一遍模型的输出：去掉 BOM、章标题回声，把单换行也按分段规整。
 * 顺带报告有没有 @@p 标记泄漏——分块改写时每块都要单独清一次。
 */
export function cleanWholeText(raw: string, title: string): { text: string; markerLeak: boolean } {
  let cleaned = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim()
  const markerLeak = MARKER.test(cleaned)
  cleaned = dropTitleEcho(cleaned, title)
  // 中文排版里单换行就是分段；模型经常不写空行，按 \n{2,} 切会把整章并成一段
  const paragraphs = cleaned
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
  return { text: paragraphs.join('\n\n'), markerLeak }
}

/**
 * 整章重写的校验：没有段落 id 可比，只能验
 * 空输出、标记泄漏、标题回声、长度窗口。
 * 内容有没有漏，机械验不出来 —— 界面上要如实告诉用户"建议抽读"。
 */
export function verifyWholeRewrite(
  raw: string,
  input: { title: string; text: string },
  _options: { mode: WholeMode },
): WholeVerifiedRewrite {
  const inputChars = countChars(input.text)
  const issues: RewriteIssue[] = []

  const { text, markerLeak } = cleanWholeText(raw, input.title)
  if (markerLeak) {
    issues.push({ kind: 'parse', detail: '整章重写不该出现 @@p 段落标记' })
  }

  if (text === '') {
    return {
      status: 'failed',
      text: '',
      issues: [{ kind: 'empty', detail: '模型什么都没返回' }],
      anchors: EMPTY_ANCHOR_REPORT,
      ratio: 0,
      inputChars,
      outputChars: 0,
    }
  }

  const outputChars = countChars(text)
  const ratio = inputChars === 0 ? 0 : outputChars / inputChars
  const [hardMin, hardMax] = WHOLE_HARD_WINDOW
  const [softMin, softMax] = WHOLE_SOFT_WINDOW
  // 走到这里 issues 里只有「标记泄漏」这种硬问题
  let hardFail = issues.length > 0

  // 小章节只看「有没有写出东西」：几十个字的段落按比例卡全是噪声，
  // 但仍要拦住「塌成三五个字」——那不是风格，是漏内容
  if (inputChars >= LENGTH_WINDOW_MIN_CHARS) {
    if (ratio < hardMin) {
      issues.push({ kind: 'tooShort', detail: `输出只有原文的 ${(ratio * 100).toFixed(0)}%（下限 ${(hardMin * 100).toFixed(0)}%）` })
      hardFail = true
    }
    if (ratio > hardMax) {
      issues.push({ kind: 'tooLong', detail: `输出是原文的 ${(ratio * 100).toFixed(0)}%（上限 ${(hardMax * 100).toFixed(0)}%）` })
      hardFail = true
    }
    // 只有没触硬窗口时才给软窗口的提示：软窗口只提醒，不判失败
    if (!hardFail && (ratio < softMin || ratio > softMax)) {
      issues.push({ kind: ratio < softMin ? 'tooShort' : 'tooLong', detail: `输出是原文的 ${(ratio * 100).toFixed(0)}%，建议抽读确认没有删减` })
    }
  } else if (inputChars > 0 && ratio < SHORT_CHAPTER_MIN_RATIO) {
    issues.push({ kind: 'tooShort', detail: `输出只有原文的 ${(ratio * 100).toFixed(0)}%，小章节也至少要写出原文的一半` })
    hardFail = true
  }

  // 整章重写最容易偷的懒：句子换几个词、段落一一对应、每段套同一个开头词。
  // 这一条不改 status，只降级到「待复核」，让用户一眼看见"这一章没真改"。
  const depth = measureRewriteDepth(input.text, text)
  if (depth.tooShallow) issues.push({ kind: 'tooSimilar', detail: depth.note })

  const status: RewriteStatus = hardFail ? 'failed' : issues.length > 0 ? 'needs_review' : 'ok'
  const anchors = checkAnchorBlocks([{ id: 'whole', source: input.text, rewritten: text }])
  return { status, text, issues, anchors, ratio, inputChars, outputChars }
}

/**
 * 模型经常把章标题再写一遍。只在前几行里认，且要长得像标题，
 * 避免把正文第一句正常的话误删。
 */
function dropTitleEcho(text: string, title: string): string {
  const lines = text.split('\n')
  const first = lines[0]?.trim() ?? ''
  if (first === '') return text
  const expected = title.trim()
  if (expected !== '' && first === expected) return lines.slice(1).join('\n').trim()

  const matched = CHAPTER_HEADING.exec(first)
  if (matched && first.length <= Math.max(24, expected.length + 8)) {
    const rest = (matched[1] ?? '').trim()
    if (rest === '' || rest === expected || (expected !== '' && expected.includes(rest))) {
      return lines.slice(1).join('\n').trim()
    }
  }
  return text
}
