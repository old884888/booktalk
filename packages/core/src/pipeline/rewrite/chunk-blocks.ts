/**
 * 长章切块：按段落边界把一章切成若干块，每块单独走一次改写。
 * 不按 token 精确算（估算本身有误差），用字数做保守上界：
 * 6000 字约 4000 token 输入，加上提示词仍在 12k 预算内。
 */
export const CHAPTER_CHUNK_CHARS = 6_000

export interface ChunkableBlock {
  id: string
  text: string
}

export function chunkBlocks(blocks: readonly ChunkableBlock[], maxChars: number = CHAPTER_CHUNK_CHARS): ChunkableBlock[][] {
  const limit = Math.max(1, Math.floor(maxChars))
  const chunks: ChunkableBlock[][] = []
  let current: ChunkableBlock[] = []
  let size = 0

  for (const block of blocks) {
    // 单段本身就超限时不切段落（切了 id 就对不上了），让它自己占一块
    if (current.length > 0 && size + block.text.length > limit) {
      chunks.push(current)
      current = []
      size = 0
    }
    current.push(block)
    size += block.text.length
  }

  if (current.length > 0) chunks.push(current)
  return chunks
}
