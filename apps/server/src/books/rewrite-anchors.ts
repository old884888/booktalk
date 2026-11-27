import { ANCHOR_REPORT_VERSION, checkAnchorBlocks, EMPTY_ANCHOR_REPORT } from '@booktalk/core'

import type { ChapterContent } from './chapter-source'
import { chapterSourceText } from './chapter-source'
import type { RewriteVersion } from './rewrite-storage'

/**
 * 老结果没有 anchors 字段：读的时候按原章补一份，不重跑模型，也不写回磁盘。
 * 这样用户第一次打开旧章节就能看到事实锚点；新结果在保存时已经算过，直接返回。
 *
 * 比对规则升级过（`ANCHOR_REPORT_VERSION`）也算「要重算」：旧报告里的误报
 * 不该继续挂在界面上，而重算只是本地文本比对，不花 token。
 */
export function withAnchorReport(version: RewriteVersion, chapter: ChapterContent): RewriteVersion {
  if (version.anchors !== undefined && version.anchors.version >= ANCHOR_REPORT_VERSION) return version
  if (version.status === 'failed' && version.blocks.length === 0 && (version.text ?? '').trim() === '') {
    return { ...version, anchors: EMPTY_ANCHOR_REPORT }
  }

  const anchors =
    version.blocks.length > 0
      ? checkAnchorBlocks(
          version.blocks.map((block) => ({ id: block.id, source: block.original, rewritten: block.rewritten })),
        )
      : checkAnchorBlocks([{ id: 'whole', source: chapterSourceText(chapter), rewritten: version.text ?? '' }])

  return { ...version, anchors }
}

/** 正文改过之后必须重算：沿用旧报告会显示和现在正文对不上的结论 */
export function refreshAnchorReport(version: RewriteVersion, chapter: ChapterContent): RewriteVersion {
  const fresh = { ...version }
  delete fresh.anchors
  return withAnchorReport(fresh, chapter)
}
