import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { bookDir } from './paths'

export interface StyleUsageRow {
  styleId: string
  /** 这个风格下有过结果的章数（任意档位，去重；失败结果也算，和书架计数口径一致） */
  chapters: number
}

const STYLE_ID = /^[a-z0-9-]{1,40}$/
const CHAPTER_FILE = /^ch-\d{4}\.json$/

/**
 * 「哪些风格改过这本书」：只扫文件名，不读 JSON。
 * 给风格下拉框打「本书 N 章」标签用，书页每次刷新都要能扛住几千个文件。
 */
export async function readStyleUsage(dataDir: string, bookId: string): Promise<StyleUsageRow[]> {
  const root = join(bookDir(dataDir, bookId), 'out')
  let styleIds: string[]
  try {
    styleIds = await readdir(root)
  } catch {
    return []
  }

  const rows: StyleUsageRow[] = []
  for (const styleId of styleIds) {
    if (!STYLE_ID.test(styleId)) continue
    const chapters = new Set<string>()
    let modes: string[]
    try {
      modes = await readdir(join(root, styleId))
    } catch {
      continue
    }
    for (const mode of modes) {
      let files: string[]
      try {
        files = await readdir(join(root, styleId, mode))
      } catch {
        continue
      }
      for (const file of files) {
        if (CHAPTER_FILE.test(file)) chapters.add(file)
      }
    }
    if (chapters.size > 0) rows.push({ styleId, chapters: chapters.size })
  }
  return rows.sort((a, b) => a.styleId.localeCompare(b.styleId))
}
