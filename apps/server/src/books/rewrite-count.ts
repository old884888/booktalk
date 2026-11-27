import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { bookDir } from './paths'

/**
 * 书架上的“改写章节数”：这本书在任意风格/档位下有过结果的章数（去重）。
 * 只数文件名，不读 JSON——书架每次刷新都会用，不能为了一张卡片扫几千个文件的内容。
 */
export async function countRewrittenChapters(dataDir: string, bookId: string): Promise<number> {
  const root = join(bookDir(dataDir, bookId), 'out')
  let styles: string[]
  try {
    styles = await readdir(root)
  } catch {
    return 0
  }

  const chapters = new Set<string>()
  for (const style of styles) {
    let modes: string[]
    try {
      modes = await readdir(join(root, style))
    } catch {
      continue
    }
    for (const mode of modes) {
      let files: string[]
      try {
        files = await readdir(join(root, style, mode))
      } catch {
        continue
      }
      for (const file of files) {
        const matched = /^ch-(\d+)\.json$/.exec(file)
        if (matched?.[1] !== undefined) chapters.add(matched[1])
      }
    }
  }
  return chapters.size
}
