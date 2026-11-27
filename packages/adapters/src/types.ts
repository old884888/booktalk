import type { ChapterDraft } from '@booktalk/core'

export type ImportFormat = 'txt' | 'epub'

/** 从书里抽出来的图片等二进制资源，路径相对书目录（如 assets/0001-fig.png） */
export interface ImportedAsset {
  path: string
  bytes: Uint8Array
}

/** 适配器的统一产物：还没分配 ID 的书，由 core 的 buildBookIr 定型 */
export interface ImportedBook {
  title: string
  author: string
  lang: string
  format: ImportFormat
  chapters: ChapterDraft[]
  /** 图片不翻译、不改写，只搬进书目录，导出时原样放回 */
  assets?: ImportedAsset[]
  warnings: string[]
}
