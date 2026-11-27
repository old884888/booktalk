import type { RewriteModeId, RewriteVersionView } from './api'
import { request } from './http'

/**
 * 单段微调的两个入口。放在单独文件里是因为 `api.ts` 已经贴着 400 行红线了。
 * 语义区别：POST 花 token 让模型改，PUT 直接把文字写进去（手改 / 撤销）。
 */

export interface BlockTarget {
  styleId: string
  mode: RewriteModeId
  blockId: string
}

/** 让模型只重写这一段；这一段还没译文时就是「补写」 */
export async function touchupBlock(
  bookId: string,
  chapterIdx: number,
  input: BlockTarget & { instruction: string },
): Promise<RewriteVersionView> {
  const data = await request<{ version: RewriteVersionView }>(
    `/api/books/${bookId}/chapters/${chapterIdx}/rewrite/block`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  return data.version
}

/** 直接写这一段正文：自己手改，或者撤销刚才那次模型改动 */
export async function writeBlockText(
  bookId: string,
  chapterIdx: number,
  input: BlockTarget & { text: string },
): Promise<RewriteVersionView> {
  const data = await request<{ version: RewriteVersionView }>(
    `/api/books/${bookId}/chapters/${chapterIdx}/rewrite/block`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  return data.version
}
