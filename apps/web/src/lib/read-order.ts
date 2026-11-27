import type { BlockIr, RewriteBlockView } from '../lib/api'

export type ReadItem =
  | { kind: 'para'; key: string; block: RewriteBlockView }
  | { kind: 'image'; key: string; block: BlockIr }

/**
 * 「通读」视图的块顺序：以原章结构为准，图片插回原位，文字换成改写结果。
 * 原章还没加载出来时退回改写块自身的顺序（没有图可插）。
 * 标题块不在改写范围里，这里跳过；漏改的段落仍按原顺序保留。
 */
export function readItems(
  blocks: readonly RewriteBlockView[],
  source: readonly BlockIr[] | null | undefined,
): ReadItem[] {
  if (!source || source.length === 0) {
    return blocks.map((block) => ({ kind: 'para', key: block.id, block }))
  }

  const byId = new Map(blocks.map((block) => [block.id, block]))
  const used = new Set<string>()
  const items: ReadItem[] = []

  for (const block of source) {
    if (block.kind === 'image') {
      items.push({ kind: 'image', key: block.id, block })
      continue
    }
    const rewritten = byId.get(block.id)
    if (!rewritten) continue
    items.push({ kind: 'para', key: block.id, block: rewritten })
    used.add(block.id)
  }

  // 理论上不会出现；万一结果里有原章对不上的块，也别把它吞掉
  for (const block of blocks) {
    if (!used.has(block.id)) items.push({ kind: 'para', key: block.id, block })
  }

  return items
}

/** 这一章原书里有多少张插图（只用于结果头部的计数展示） */
export function countImages(source: readonly BlockIr[] | null | undefined): number {
  return (source ?? []).filter((block) => block.kind === 'image').length
}
