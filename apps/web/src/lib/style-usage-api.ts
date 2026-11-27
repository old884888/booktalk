import { request } from './http'

export interface BookStyleUsageView {
  styleId: string
  /** 这个风格下改过本书的章数（任意档位，去重） */
  chapters: number
}

/** 风格下拉框用：哪些风格已经改过这本书 */
export async function getBookStyleUsage(bookId: string): Promise<BookStyleUsageView[]> {
  const data = await request<{ usage: BookStyleUsageView[] }>(`/api/books/${bookId}/style-usage`)
  return data.usage
}
