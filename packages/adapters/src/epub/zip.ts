import { unzipSync } from 'fflate'

import { AppError } from '@booktalk/core'

export type EpubFiles = Map<string, Uint8Array>

/** 解包失败一律转成 E_PARSE_EPUB，路由层只认 AppError */
export function unzipEpub(buffer: Uint8Array): EpubFiles {
  let raw: Record<string, Uint8Array>
  try {
    raw = unzipSync(buffer)
  } catch (cause) {
    throw new AppError('E_PARSE_EPUB', '这个文件不是有效的 EPUB（解压失败）', { cause })
  }
  const files: EpubFiles = new Map()
  for (const [path, bytes] of Object.entries(raw)) {
    files.set(normalizeZipPath(path), bytes)
  }
  if (!files.has('META-INF/container.xml')) {
    throw new AppError('E_PARSE_EPUB', '这个 EPUB 缺少 META-INF/container.xml，结构不完整')
  }
  return files
}

export function readZipText(files: EpubFiles, path: string): string | null {
  const bytes = files.get(path)
  if (!bytes) return null
  return decodeText(bytes)
}

export function decodeText(bytes: Uint8Array): string {
  const hasBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const body = hasBom ? bytes.subarray(3) : bytes
  return new TextDecoder('utf-8', { fatal: false }).decode(body)
}

export function normalizeZipPath(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.\//, '')
}

/** zip 内路径拼接：处理 ../ 与 URL 编码，绝不允许跳出根 */
export function joinZipPath(baseDir: string, href: string): string {
  const withoutFragment = href.split('#')[0] ?? ''
  const decoded = safeDecode(withoutFragment)
  const parts = `${baseDir === '' ? '' : `${baseDir}/`}${decoded}`.split('/')
  const stack: string[] = []
  for (const part of parts) {
    if (part === '' || part === '.') continue
    if (part === '..') stack.pop()
    else stack.push(part)
  }
  return stack.join('/')
}

export function dirOf(path: string): string {
  const index = path.lastIndexOf('/')
  return index === -1 ? '' : path.slice(0, index)
}

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
