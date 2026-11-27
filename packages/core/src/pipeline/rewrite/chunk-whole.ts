/**
 * 长章分块（R1/R2 用）。
 *
 * 逐段改写（L1–L3）本来就一块块发；整章重写以前是「一章一次调用」，
 * 超过 9000 字只能拒绝。这里把它换成按段落切块、逐块重写、再拼回去，
 * 于是 R1/R2 也能处理三四万字的章。
 *
 * 切块的唯一硬约束：**不许切断段落**。宁可某块只有 3000 字，
 * 也不要在半句话上换模型——接缝处的语气和事实都容易断。
 */
export const WHOLE_CHUNK_CHARS = 6_000
/** 再长就不只是慢了：几十万字一章的输入会把成本推到不可控，明确拒绝 */
export const WHOLE_MAX_TOTAL_CHARS = 120_000

/** 按空行分段；单段本身超限时不切段落，让它自己占一块 */
export function planWholeChunks(text: string, maxChars: number = WHOLE_CHUNK_CHARS): string[] {
  const limit = Math.max(1, Math.floor(maxChars))
  const paragraphs = splitParagraphs(text)
  if (paragraphs.length === 0) return []

  const chunks: string[] = []
  let current: string[] = []
  let size = 0
  for (const paragraph of paragraphs) {
    if (current.length > 0 && size + paragraph.length > limit) {
      chunks.push(current.join('\n\n'))
      current = []
      size = 0
    }
    current.push(paragraph)
    size += paragraph.length
  }
  if (current.length > 0) chunks.push(current.join('\n\n'))
  return chunks
}

/**
 * 拼接：块与块之间空一行。
 * 只处理最脏的那一种接缝问题——模型把上一块的结尾又抄了一遍（缝上的第一段）。
 * 不在缝上的重复一律保留：原文真重复那是原文的事。
 */
export function stitchWholeChunks(parts: readonly string[]): string {
  const kept: string[] = []
  parts.forEach((part, index) => {
    splitParagraphs(part).forEach((paragraph, position) => {
      if (index > 0 && position === 0 && repeatsTail(paragraph, kept)) return
      kept.push(paragraph)
    })
  })
  return kept.join('\n\n')
}

/** 上一块结尾喂给下一块，让它接话不跑偏；宁短勿长，长了容易带出重复 */
export function chunkTail(text: string, maxChars = 240): string {
  const trimmed = text.trim()
  if (trimmed.length <= maxChars) return trimmed
  const tail = trimmed.slice(trimmed.length - maxChars)
  // 从第一个完整句子开始，别把半句话递过去
  const boundary = tail.search(/[。！？…」”]/)
  return boundary >= 0 && boundary < maxChars - 40 ? tail.slice(boundary + 1).trim() : tail.trim()
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
}

/** 比段落是否重复：忽略空白和标点，太短的（「他说。」）不算重复 */
function repeatsTail(paragraph: string, kept: readonly string[]): boolean {
  const key = normalize(paragraph)
  if (key.length < 8) return false
  for (let index = kept.length - 1; index >= Math.max(0, kept.length - 2); index -= 1) {
    if (normalize(kept[index] ?? '') === key) return true
  }
  return false
}

function normalize(text: string): string {
  return text.replace(/[\s\p{P}\p{S}]/gu, '')
}
