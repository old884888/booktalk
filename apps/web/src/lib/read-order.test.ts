import { describe, expect, it } from 'vitest'

import type { BlockIr, RewriteBlockView } from './api'
import { countImages, readItems } from './read-order'

const REWRITTEN: RewriteBlockView[] = [
  { id: '9-2', original: '原文二', rewritten: '改写二' },
  { id: '9-4', original: '原文四', rewritten: '改写四' },
]

function source(blocks: Array<Partial<BlockIr> & { id: string; kind: string; text?: string }>): BlockIr[] {
  return blocks.map((block) => ({
    id: block.id,
    kind: block.kind,
    text: block.text ?? '',
    srcRef: null,
    ...(block.asset === undefined ? {} : { asset: block.asset }),
  }))
}

describe('readItems', () => {
  it('图片按原章位置插回，文字用改写结果', () => {
    const items = readItems(
      REWRITTEN,
      source([
        { id: '9-0', kind: 'heading', text: '标题' },
        { id: '9-1', kind: 'image', asset: 'assets/0001.jpg' },
        { id: '9-2', kind: 'para' },
        { id: '9-3', kind: 'image', asset: 'assets/0002.jpg' },
        { id: '9-4', kind: 'para' },
      ]),
    )
    expect(items.map((item) => item.kind)).toEqual(['image', 'para', 'image', 'para'])
    expect(items[1]).toMatchObject({ kind: 'para', block: { rewritten: '改写二' } })
    expect(items[2]).toMatchObject({ kind: 'image', block: { asset: 'assets/0002.jpg' } })
  })

  it('没有原章时保持改写块顺序', () => {
    const items = readItems(REWRITTEN, null)
    expect(items.map((item) => item.key)).toEqual(['9-2', '9-4'])
  })

  it('原章对不上的改写块追加在末尾，不丢内容', () => {
    const items = readItems(
      [...REWRITTEN, { id: '9-99', original: '原文', rewritten: '多出来的' }],
      source([{ id: '9-2', kind: 'para' }]),
    )
    expect(items.map((item) => item.key)).toEqual(['9-2', '9-4', '9-99'])
  })

  it('countImages 只数图片块', () => {
    expect(
      countImages(
        source([
          { id: 'a', kind: 'image', asset: 'assets/a.jpg' },
          { id: 'b', kind: 'para' },
          { id: 'c', kind: 'image' },
        ]),
      ),
    ).toBe(2)
  })
})
