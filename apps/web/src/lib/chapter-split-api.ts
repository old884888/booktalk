import type { BookIndex } from './api'
import { request } from './http'

/**
 * 拆章的接口。单独一个文件是因为 `api.ts` 已经贴着 400 行红线了。
 * 语义：给一个块下标，把这一章从那里切成「本章 + 新的一章」。
 */

export interface SplitCandidateView {
  /** 新的一章从第几块开始（0 基） */
  blockIndex: number
  title: string
  /** 切点后面那段文字的开头，用来认位置 */
  preview: string
}

/** 章内看起来能切的地方：被并进来的章标题、子标题 */
export async function getSplitCandidates(
  id: string,
  idx: number,
): Promise<{ totalBlocks: number; candidates: SplitCandidateView[] }> {
  return request<{ totalBlocks: number; candidates: SplitCandidateView[] }>(
    `/api/books/${id}/chapters/${idx}/split-candidates`,
  )
}

/** 拆开；返回新的章节树和拆出来的那一章的下标 */
export async function splitChapter(
  id: string,
  idx: number,
  input: { atBlockIndex: number; title?: string },
): Promise<{ book: BookIndex; splitIdx: number }> {
  return request<{ book: BookIndex; splitIdx: number }>(`/api/books/${id}/chapters/${idx}/split`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}
