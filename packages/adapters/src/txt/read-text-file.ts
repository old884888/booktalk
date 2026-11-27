import { readFile } from 'node:fs/promises'

import { AppError } from '@booktalk/core'

export type TextEncoding = 'utf8' | 'utf16le' | 'gb18030'

export interface ReadTextResult {
  text: string
  encoding: TextEncoding
  hadBom: boolean
  bytes: number
}

/** GBK 解出来仍然满屏乱码时，说明这文件根本不是文本或已损坏 */
const BROKEN_TEXT_RATIO = 0.02
const NUL_SAMPLE = 8_192

/**
 * 读 TXT，自动识别编码。顺序很重要：
 *   1. BOM 最可信，直接照办
 *   2. 严格 UTF-8 解码——GBK 中文几乎不可能恰好是合法 UTF-8，这一步能干净地排除
 *   3. 都不行再按 GB18030 解（覆盖 GBK/GB2312，中文 TXT 的重灾区）
 *   4. 还是解不出人话就报错，绝不输出一屏问号
 */
export async function readTextFile(path: string): Promise<ReadTextResult> {
  const buffer = await readFile(path)
  if (buffer.length === 0) throw new AppError('E_PARSE_INPUT', '文件是空的', { context: { path } })

  if (buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { text: buffer.subarray(2).toString('utf16le'), encoding: 'utf16le', hadBom: true, bytes: buffer.length }
  }
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { text: decodeUtf8(buffer.subarray(3)), encoding: 'utf8', hadBom: true, bytes: buffer.length }
  }
  if (looksUtf16Le(buffer)) {
    return { text: buffer.toString('utf16le'), encoding: 'utf16le', hadBom: false, bytes: buffer.length }
  }

  const utf8 = tryStrictUtf8(buffer)
  if (utf8 !== null) return { text: utf8, encoding: 'utf8', hadBom: false, bytes: buffer.length }

  const gb = tryGb18030(buffer)
  if (gb !== null) return { text: gb, encoding: 'gb18030', hadBom: false, bytes: buffer.length }

  throw new AppError('E_READ_ENCODING', '这个文件的编码认不出来（试过 UTF-8 / UTF-16 / GB18030），请先另存为 UTF-8 再导入', {
    context: { path, bytes: buffer.length },
  })
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

function tryStrictUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

function tryGb18030(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder('gb18030', { fatal: false }).decode(bytes)
    const bad = countReplacementChars(text)
    if (bad / Math.max(1, text.length) > BROKEN_TEXT_RATIO) return null
    return text
  } catch {
    return null
  }
}

/** 无 BOM 的 UTF-16LE：偶数位大量为 0 字节 */
function looksUtf16Le(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, NUL_SAMPLE)
  if (sample.length < 16) return false
  let zeros = 0
  let pairs = 0
  for (let index = 1; index < sample.length; index += 2) {
    pairs += 1
    if (sample[index] === 0) zeros += 1
  }
  return pairs > 0 && zeros / pairs > 0.4
}

export function countReplacementChars(text: string): number {
  let count = 0
  for (const char of text) if (char === '\uFFFD') count += 1
  return count
}

/** 统一换行、去掉首尾空白与零宽字符 */
export function normalizeRawText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\uFEFF/g, '')
    .replace(/[\u200B-\u200D\u2060]/g, '')
    .replace(/[ \t]+$/gm, '')
    .trim()
}
