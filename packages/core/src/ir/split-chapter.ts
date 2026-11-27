import { AppError } from '../errors'
import { detectHeading } from '../text/chapterize'
import type { BlockIr } from './types'

/**
 * 章节拆分：把一章按段落边界切成两章。
 *
 * 典型场景是导入时分章切坏了——比如 EPUB 把好几章并成一个 4 万字的大文件，
 * 里面还留着「第五章 …」这样的行。所以切点上如果是一行「像标题的字」，
 * 就直接把它当成新章的标题，并从正文里摘掉（留着会变成正文第一句）。
 */

export interface SplitCandidate {
  /** 新的一章从这一块开始（0 基） */
  blockIndex: number
  /** 切点上那一行的文字，直接当新章标题 */
  title: string
}

export interface SplitResult {
  head: BlockIr[]
  tail: BlockIr[]
  tailTitle: string
  /** 切点上那一行被摘掉、当了标题 */
  headingTaken: boolean
}

/** 这块算不算「标题行」：heading 块，或者长得像「第X章」的普通段落 */
function headingTextOf(block: BlockIr): string | null {
  const text = block.text.trim()
  if (text === '') return null
  if (block.kind === 'heading') return text
  if (block.kind === 'para' || block.kind === 'list') return detectHeading(text) === null ? null : text
  return null
}

/**
 * 章内看起来可以切的地方：可能是子标题，也可能是被当成正文的章标题。
 * 第一块通常是本章自己的标题，跳过；同一个标题只给一次，免得列表刷屏。
 */
export function findSplitCandidates(chapter: { title: string; blocks: readonly BlockIr[] }): SplitCandidate[] {
  const selfTitle = chapter.title.trim()
  const candidates: SplitCandidate[] = []
  const seen = new Set<string>()

  chapter.blocks.forEach((block, blockIndex) => {
    if (blockIndex === 0) return
    const title = headingTextOf(block)
    if (title === null || title === selfTitle || seen.has(title)) return
    seen.add(title)
    candidates.push({ blockIndex, title })
  })

  return candidates
}

/**
 * 真正切：`atBlockIndex` 是**新章第一块**的下标。
 * 切点上如果是标题行却没有显式给标题，就顺手把它摘出来当标题。
 */
export function splitChapterBlocks(
  blocks: readonly BlockIr[],
  atBlockIndex: number,
  fallbackTailTitle: string,
  tailTitle?: string,
): SplitResult {
  if (!Number.isInteger(atBlockIndex) || atBlockIndex < 1 || atBlockIndex >= blocks.length) {
    throw new AppError(
      'E_PARSE_INPUT',
      `拆分位置不合法：${atBlockIndex}（要在 1 ~ ${Math.max(0, blocks.length - 1)} 之间）`,
      { context: { atBlockIndex, blocks: blocks.length } },
    )
  }

  const point = blocks[atBlockIndex]
  const headingText = point === undefined ? null : headingTextOf(point)
  const explicit = tailTitle?.trim() ?? ''
  const takeHeading = headingText !== null && explicit === ''
  const start = takeHeading ? atBlockIndex + 1 : atBlockIndex
  const tail = blocks.slice(start)
  if (tail.length === 0) {
    throw new AppError('E_PARSE_INPUT', '切点后面没有正文了，拆不出新的一章；换一个位置试试')
  }

  return {
    head: blocks.slice(0, atBlockIndex),
    tail: [...tail],
    tailTitle: explicit !== '' ? explicit : (headingText ?? fallbackTailTitle.trim()),
    headingTaken: takeHeading,
  }
}
