import { createHash } from 'node:crypto'

import { countChars } from '@booktalk/core'
import type { BlockIr } from '@booktalk/core'

import type { RewriteVersion } from './rewrite-storage'

/** 章节的最小结构：磁盘上的 ChapterFile 和内存里的 ChapterIr 都满足 */
export interface ChapterContent {
  id: string
  idx: number
  title: string
  level: 1 | 2 | 3
  blocks: readonly BlockIr[]
}

/** 逐段改写真正会送进模型的块；整章重写则用 chapterSourceText */
export function rewriteTargets(chapter: ChapterContent): Array<{ id: string; text: string }> {
  return chapter.blocks
    .filter((block) => block.kind === 'para' || block.kind === 'quote' || block.kind === 'list')
    .filter((block) => block.text.trim() !== '')
    .map((block) => ({ id: block.id, text: block.text }))
}

/**
 * 整章重写的输入：正文块按空行拼起来，标题块和图片不进去。
 * 与提示词里 `【原文】` 看到的内容保持同一份定义。
 */
export function chapterSourceText(chapter: ChapterContent): string {
  const title = chapter.title.trim()
  const parts: string[] = []
  for (const block of chapter.blocks) {
    if (block.kind === 'image' || block.kind === 'divider') continue
    const text = block.text.trim()
    if (text === '') continue
    if (block.kind === 'heading' && text === title) continue
    parts.push(text)
  }
  return parts.join('\n\n')
}

/**
 * 章节内容指纹：用来判断磁盘上的改写结果还属不属于这一章。
 * 不计标题块（改名不该让结果失效）、不计图片；块 id 和正文都进哈希，
 * 所以删章/合并造成的整体重排一定会变。
 */
export function chapterFingerprint(chapter: ChapterContent): string {
  const title = chapter.title.trim()
  const firstHeading = chapter.blocks.findIndex((block) => block.kind === 'heading')
  const hash = createHash('sha1')
  hash.update(chapter.id)
  chapter.blocks.forEach((block, index) => {
    if (block.kind === 'image' || block.kind === 'divider') return
    if (index === firstHeading) return
    if (block.kind === 'heading' && block.text.trim() === title) return
    hash.update(`\u0000${block.kind}\u0001${block.id}\u0001${block.text}`)
  })
  return hash.digest('hex').slice(0, 16)
}

/**
 * 这份结果还能不能用。
 * 新结果带 sourceHash；老结果没有，就退回逐块比对原文；整章老结果比 inputChars。
 * 宁可判失效让用户重跑，也不能把上一章的文字装进这一章。
 */
export function isRewriteCurrent(version: RewriteVersion, chapter: ChapterContent): boolean {
  if (version.sourceHash !== undefined) return version.sourceHash === chapterFingerprint(chapter)

  if (version.blocks.length > 0) {
    const targets = rewriteTargets(chapter)
    if (targets.length !== version.blocks.length) return false
    return targets.every((target, index) => {
      const saved = version.blocks[index]
      return saved !== undefined && saved.id === target.id && saved.original === target.text
    })
  }

  if (typeof version.text === 'string' && version.text.trim() !== '') {
    return version.inputChars === countChars(chapterSourceText(chapter))
  }
  return false
}
