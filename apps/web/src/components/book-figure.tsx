import { useState } from 'react'

import type { BlockIr } from '../lib/api'
import { FigureLightbox } from '../motion'
import type { FlipRect } from '../motion'

/** 原书插图：后端只读路由，资源路径形如 assets/0001-fig.png */
export function BookFigure({ bookId, block }: { bookId: string; block: BlockIr }) {
  const [from, setFrom] = useState<FlipRect | null>(null)

  if (!block.asset) {
    return <p className="py-2 text-center mono text-xs faint">〔图片没能提取〕</p>
  }

  const caption = block.text || '插图'
  const src = `/api/books/${bookId}/${block.asset}`

  return (
    <figure className="py-2 text-center">
      <button
        type="button"
        className="motion-figure"
        aria-label={`查看大图：${caption}`}
        onClick={(event) => setFrom(event.currentTarget.getBoundingClientRect())}
      >
        <img
          src={src}
          alt={caption}
          loading="lazy"
          className="mx-auto max-h-[440px] w-auto max-w-full rounded-xl"
        />
        <span className="motion-figure-hint" aria-hidden>
          查看
        </span>
      </button>
      {block.text ? <figcaption className="mt-2 text-[12px] muted">{block.text}</figcaption> : null}
      {from ? (
        <FigureLightbox
          src={src}
          alt={caption}
          caption={block.text || undefined}
          from={from}
          onClose={() => setFrom(null)}
        />
      ) : null}
    </figure>
  )
}
