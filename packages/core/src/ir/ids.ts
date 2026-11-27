import type { BlockId, BookId, ChapterId, ChapterIr } from './types'

/**
 * 全仓库唯一允许把裸字符串变成领域 ID 的地方。
 * 其它任何位置出现 `as BookId` 都属于绕过约定。
 */
export function asBookId(value: string): BookId {
  return value as BookId
}

export function asChapterId(value: string): ChapterId {
  return value as ChapterId
}

export function asBlockId(value: string): BlockId {
  return value as BlockId
}

export function chapterBlockIds(chapter: ChapterIr): BlockId[] {
  return chapter.blocks.map((block) => block.id)
}

/** 段落 id 生成规则：章节序号 + 块序号，稳定且可读，便于日志里肉眼定位 */
export function makeBlockId(chapterIdx: number, blockIdx: number): BlockId {
  return asBlockId(`${chapterIdx}-${blockIdx}`)
}

/**
 * 章节 id 规则集中在这里，导入、编辑、重排必须用同一个函数，否则引用会断。
 * 必须带 bookId：chapters.id 是全局主键，只按序号生成会让第二本书撞进第一本书。
 */
export function chapterIdFor(bookId: string, index: number): ChapterId {
  return asChapterId(`ch-${bookId}-${String(index + 1).padStart(4, '0')}`)
}
