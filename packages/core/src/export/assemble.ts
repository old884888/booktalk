import type { BlockKind, ChapterIr } from '../ir/types'

/** 改写结果里我们只关心「块 id → 改写后的文字」 */
export interface RewrittenBlocks {
  blocks: ReadonlyArray<{ id: string; rewritten: string }>
}

export interface AssembledBlock {
  id: string
  kind: BlockKind
  text: string
  /** 图片块：本书目录下的资源路径 */
  asset: string | null
  /** true = 这一段用的是原文（图片、标题，或改写结果缺失/为空） */
  fromOriginal: boolean
}

export interface AssembledChapter {
  idx: number
  title: string
  level: 1 | 2 | 3
  blocks: AssembledBlock[]
  /** 有多少段本该改写却退回了原文，导出报告里要如实说 */
  fallbackBlocks: number
  /** true = 这一章来自整章重写（R1/R2），块不按原文对齐 */
  whole?: boolean
  /** 整章重写且没带图：原文里有多少张插图被丢下了 */
  droppedImages?: number
}

const REWRITABLE: ReadonlySet<BlockKind> = new Set<BlockKind>(['para', 'quote', 'list'])

/**
 * 把「原章结构」和「改写结果」合并成出版用的块流。
 * 顺序永远按原文：图片、分隔线、子标题都在原位，模型只替换文字块的内容。
 * 改写缺失（没跑过 / 跑失败）时退回原文，不丢内容也不假装改过。
 */
export function assembleChapter(chapter: ChapterIr, rewrite: RewrittenBlocks | null): AssembledChapter {
  const rewritten = new Map<string, string>()
  for (const block of rewrite?.blocks ?? []) {
    if (block.rewritten.trim() !== '') rewritten.set(block.id, block.rewritten)
  }

  let fallbackBlocks = 0
  const blocks: AssembledBlock[] = chapter.blocks.map((block) => {
    const base = {
      id: block.id,
      kind: block.kind,
      asset: block.asset ?? null,
    }
    if (!REWRITABLE.has(block.kind)) {
      return { ...base, text: block.text, fromOriginal: true }
    }
    const text = rewritten.get(block.id)
    if (text === undefined) {
      fallbackBlocks += 1
      return { ...base, text: block.text, fromOriginal: true }
    }
    return { ...base, text, fromOriginal: false }
  })

  return {
    idx: chapter.idx,
    title: chapter.title,
    level: chapter.level,
    blocks,
    fallbackBlocks,
  }
}

/**
 * 整章重写版的装配：不按原文块对齐，直接把重写后的段落排成一章。
 * 插图默认不带（结构都变了，硬插会张冠李戴）；looseImages 打开时按原文位置比例插回，
 * 结果里记下 droppedImages，交给导出报告如实说明。
 */
export function assembleWholeChapter(
  chapter: ChapterIr,
  text: string,
  options: { looseImages?: boolean } = {},
): AssembledChapter {
  // 单换行也当分段：模型不写空行时，不能把整章塞进一个 <p>
  const paragraphs = text
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')

  const blocks: AssembledBlock[] = paragraphs.map((paragraph, index) => ({
    id: `w${index + 1}`,
    kind: 'para',
    text: paragraph,
    asset: null,
    fromOriginal: false,
  }))

  const images = chapter.blocks.filter((block) => block.kind === 'image')
  if (options.looseImages !== true || images.length === 0 || paragraphs.length === 0) {
    return {
      idx: chapter.idx,
      title: chapter.title,
      level: chapter.level,
      blocks,
      fallbackBlocks: 0,
      whole: true,
      droppedImages: options.looseImages === true ? 0 : images.length,
    }
  }

  // 按「图片在原文里的相对位置」映射到改写后的段落之间，只能是近似
  const total = chapter.blocks.length
  const slots = new Map<number, AssembledBlock[]>()
  chapter.blocks.forEach((block, index) => {
    if (block.kind !== 'image') return
    const slot = Math.min(paragraphs.length, Math.round(((index + 1) / total) * paragraphs.length))
    const bucket = slots.get(slot) ?? []
    bucket.push({ id: block.id, kind: 'image', text: block.text, asset: block.asset ?? null, fromOriginal: true })
    slots.set(slot, bucket)
  })

  const merged: AssembledBlock[] = []
  for (let slot = 0; slot <= paragraphs.length; slot += 1) {
    const bucket = slots.get(slot)
    if (bucket) merged.push(...bucket)
    const paragraph = blocks[slot]
    if (paragraph) merged.push(paragraph)
  }

  return {
    idx: chapter.idx,
    title: chapter.title,
    level: chapter.level,
    blocks: merged,
    fallbackBlocks: 0,
    whole: true,
    droppedImages: 0,
  }
}

/** 一章里被引用的图片资源（去重、保序） */
export function assetsOf(chapters: readonly AssembledChapter[]): string[] {  const seen = new Set<string>()
  const out: string[] = []
  for (const chapter of chapters) {
    for (const block of chapter.blocks) {
      if (block.kind !== 'image' || block.asset === null || seen.has(block.asset)) continue
      seen.add(block.asset)
      out.push(block.asset)
    }
  }
  return out
}
