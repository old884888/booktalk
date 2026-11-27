import { basename } from 'node:path'

import { chapterize, cleanText } from '@booktalk/core'

import type { ImportedBook } from '../types'
import { readTextFile } from './read-text-file'

export async function importTxt(path: string, titleHint?: string): Promise<ImportedBook> {
  const file = await readTextFile(path)
  const cleaned = cleanText(file.text)
  const result = chapterize(cleaned.text)

  const warnings = [...result.warnings]
  if (cleaned.removedLines > 0) warnings.push(`清理了 ${cleaned.removedLines} 行页眉页脚或页码`)
  if (file.hadBom) warnings.push('文件带 BOM，已自动去掉')
  if (file.encoding === 'gb18030') warnings.push('检测到 GBK/GB18030 编码，已自动转成中文读入')

  return {
    title: titleHint ?? stripExtension(basename(path)),
    author: '',
    lang: 'zh-CN',
    format: 'txt',
    chapters: result.chapters,
    warnings,
  }
}

function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}
