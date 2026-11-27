import type { ChapterDraft } from '../text/chapterize'
import { splitParagraphs } from '../text/paragraphs'
import { countChars } from '../text/stats'
import { asBlockId, asBookId, chapterIdFor, makeBlockId } from './ids'
import type { BlockIr, BookFormat, BookIr, ChapterIr } from './types'

export interface BuildBookInput {
  id: string
  title: string
  author: string
  lang: string
  format: BookFormat
  coverPath: string | null
  importedAt: string
  chapters: ChapterDraft[]
  /** 首块是否为标题块，默认 true */
  includeHeadingBlock?: boolean
}

/** 章节草稿 → 带稳定 id 的 Book IR。id 规则在这里集中定义，别处不要自己拼 */
export function buildBookIr(input: BuildBookInput): BookIr {
  const chapters: ChapterIr[] = input.chapters.map((draft, chapterIndex) => {
    const blocks: BlockIr[] = []
    if (input.includeHeadingBlock !== false && draft.title.trim() !== '') {
      blocks.push({
        id: makeBlockId(chapterIndex, 0),
        kind: 'heading',
        text: draft.title,
        srcRef: `line:${draft.startLine}`,
      })
    }
    const offset = blocks.length
    blocks.push(...expandDraft(draft, chapterIndex, offset))
    return {
      id: chapterIdFor(input.id, chapterIndex),
      idx: chapterIndex,
      title: draft.title,
      level: draft.level,
      blocks,
      charCount: countChars(draft.body) + countChars(draft.title),
    }
  })

  return {
    id: asBookId(input.id),
    meta: {
      title: input.title,
      author: input.author,
      lang: input.lang,
      format: input.format,
      coverPath: input.coverPath,
      importedAt: input.importedAt,
    },
    chapters,
  }
}

/** 结构化块（EPUB）直接搬；纯文本（TXT）按空行切段 */
function expandDraft(draft: ChapterDraft, chapterIndex: number, offset: number): BlockIr[] {
  const fromBlocks = draft.blocks ?? []
  if (fromBlocks.length > 0) {
    return fromBlocks.map((block, index) => ({
      id: makeBlockId(chapterIndex, index + offset),
      kind: block.kind,
      text: block.text,
      srcRef: block.asset !== undefined ? `asset:${block.srcRef ?? block.asset}` : `line:${draft.startLine}`,
      ...(block.asset !== undefined ? { asset: block.asset } : {}),
    }))
  }

  return splitParagraphs(draft.body).map((paragraph, index) => ({
    id: makeBlockId(chapterIndex, index + offset),
    kind: 'para' as const,
    text: paragraph,
    srcRef: `line:${draft.startLine}`,
  }))
}

/**
 * 改章节标题后同步首块文本，避免目录与正文标题不一致。
 * 只改第一个标题块——正文里的子标题不是章名，改名不该把它们一起覆盖。
 */
export function renameChapter(chapter: ChapterIr, title: string): ChapterIr {
  let renamed = false
  const blocks = chapter.blocks.map((block) => {
    if (block.kind !== 'heading' || renamed) return block
    renamed = true
    return { ...block, text: title, id: asBlockId(block.id) }
  })
  return { ...chapter, title, blocks }
}
