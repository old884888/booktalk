import { useCallback, useState } from 'react'

import type { RewriteModeId } from '../lib/api'
import { rewriteChapter } from '../lib/api'
import type { RewriteTuning } from '../lib/tuning'

export interface ChapterRewriteInput {
  bookId: string
  styleId: string
  mode: RewriteModeId
  providerId: string
  tuning: RewriteTuning
  /** 跑完通知外面刷新标记与章节缓存 */
  onChanged: () => void
}

export interface ChapterRewriteState {
  rewritingIdx: number | null
  error: string | null
  run: (chapterIdx: number) => Promise<void>
}

/**
 * 章节树上的「重写」：就地跑一章，不排队。
 * 失败时服务端会保留上一版，这里只负责把原因翻译成人话。
 */
export function useChapterRewrite(input: ChapterRewriteInput): ChapterRewriteState {
  const [rewritingIdx, setRewritingIdx] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { bookId, styleId, mode, providerId, tuning, onChanged } = input

  const run = useCallback(
    async (chapterIdx: number): Promise<void> => {
      setRewritingIdx(chapterIdx)
      setError(null)
      try {
        const version = await rewriteChapter(bookId, chapterIdx, {
          styleId,
          mode,
          tuning,
          ...(providerId === '' ? {} : { providerId }),
        })
        if (version.status === 'failed' && version.saved === false) {
          setError(`第 ${chapterIdx + 1} 章重写没通过校验，已保留上一版`)
        } else if (version.status === 'failed') {
          setError(`第 ${chapterIdx + 1} 章改写失败，换档位或模型再试一次`)
        }
        onChanged()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '重写失败')
      } finally {
        setRewritingIdx(null)
      }
    },
    [bookId, styleId, mode, providerId, tuning, onChanged],
  )

  return { rewritingIdx, error, run }
}
