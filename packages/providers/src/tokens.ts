import type { ChatMessage } from './types'

/**
 * 粗略 token 估算，用于成本预估与上下文预算断言。
 * 中文约 1.5 字/token，拉丁字母约 4 字符/token，都不精确，
 * 只用于"跑之前先告诉用户大概多少钱"，精确账单以 API 返回的 usage 为准。
 */
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f]/

const CHARS_PER_CJK_TOKEN = 1.5
const CHARS_PER_LATIN_TOKEN = 4

export function estimateTokens(text: string): number {
  let cjk = 0
  let latin = 0
  for (const char of text) {
    if (CJK.test(char)) cjk += 1
    else latin += 1
  }
  return Math.ceil(cjk / CHARS_PER_CJK_TOKEN + latin / CHARS_PER_LATIN_TOKEN)
}

/** 每条消息有固定的封装开销，按 4 token 计 */
export function estimateMessagesTokens(messages: readonly ChatMessage[]): number {
  return messages.reduce((sum, message) => sum + estimateTokens(message.content) + 4, 0)
}

export function estimateCostTokens(charCount: number): number {
  return Math.ceil(charCount / CHARS_PER_CJK_TOKEN)
}
