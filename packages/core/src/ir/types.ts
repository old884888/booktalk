/**
 * 领域 ID 用 branded type，防止 bookId / chapterId 串用。
 * 这里只放类型，不放构造函数（构造函数在 ids.ts，避免循环依赖）。
 */
export type BookId = string & { readonly __brand: 'BookId' }
export type ChapterId = string & { readonly __brand: 'ChapterId' }
export type BlockId = string & { readonly __brand: 'BlockId' }

export const BOOK_FORMATS = ['txt', 'epub'] as const
export type BookFormat = (typeof BOOK_FORMATS)[number]

export const BLOCK_KINDS = [
  'heading',
  'para',
  'quote',
  'list',
  'image',
  'footnote',
  'divider',
] as const
export type BlockKind = (typeof BLOCK_KINDS)[number]

/**
 * 书的最小可重写单元。id 必须稳定：
 * 改写结果按 id 与原文对齐，漏段检测、单段重跑、对照阅读全靠它。
 */
export interface BlockIr {
  id: BlockId
  kind: BlockKind
  text: string
  /** 指回原书位置（zip 内路径#锚点 / 行号），无法定位时为 null */
  srcRef: string | null
  /**
   * 图片块在本书目录下的资源文件（相对 data/books/<id>，如 assets/0001-fig.jpg）。
   * 图片永远不会发给模型：改写只做搬运，导出时原样放回原位。
   */
  asset?: string | null
}

export interface ChapterIr {
  id: ChapterId
  /** 从 0 开始的章节序号，用于稳定排序 */
  idx: number
  title: string
  /** 1 = 部/卷，2 = 章，3 = 节 */
  level: 1 | 2 | 3
  blocks: BlockIr[]
  charCount: number
}

export interface BookMeta {
  title: string
  author: string
  /** BCP-47，如 zh-CN */
  lang: string
  format: BookFormat
  coverPath: string | null
  /** ISO8601 */
  importedAt: string
}

/** 格式无关的中间表示：所有输入格式先转成它，所有输出再从它生成 */
export interface BookIr {
  id: BookId
  meta: BookMeta
  chapters: ChapterIr[]
}
