import { join } from 'node:path'

import { AppError } from '@booktalk/core'

/** bookId 会拼进文件路径，必须先校验，否则就是路径穿越 */
const BOOK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function assertBookId(id: string): string {
  if (!BOOK_ID.test(id)) throw new AppError('E_NOT_FOUND', '书不存在（ID 格式不对）', { context: { id } })
  return id
}

export function bookDir(dataDir: string, id: string): string {
  return join(dataDir, 'books', assertBookId(id))
}

export function sourceDir(dataDir: string, id: string): string {
  return join(bookDir(dataDir, id), 'source')
}

export function irDir(dataDir: string, id: string): string {
  return join(bookDir(dataDir, id), 'ir')
}

export function indexFile(dataDir: string, id: string): string {
  return join(bookDir(dataDir, id), 'meta.json')
}

export function chapterFileName(idx: number): string {
  return `ch-${String(idx + 1).padStart(4, '0')}.json`
}

export function chapterFile(dataDir: string, id: string, idx: number): string {
  return join(irDir(dataDir, id), chapterFileName(idx))
}

/** 图片等资源只允许 assets/ 下的一层安全文件名，挡住 ../ 和绝对路径 */
const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/

export function assetFile(dataDir: string, id: string, name: string): string {
  if (!ASSET_NAME.test(name)) throw new AppError('E_NOT_FOUND', '资源文件不存在', { context: { name } })
  return join(bookDir(dataDir, id), 'assets', name)
}
