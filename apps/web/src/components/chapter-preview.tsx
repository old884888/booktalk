import type { ChapterFile } from '../lib/api'
import { RichText } from '../lib/inline'
import { BookFigure } from './book-figure'

export interface ChapterPreviewProps {
  bookId: string
  chapter: ChapterFile | null
  loading: boolean
}

const MAX_BLOCKS = 400

export function ChapterPreview({ bookId, chapter, loading }: ChapterPreviewProps) {
  if (loading) return <div className="py-16 text-center text-sm muted">加载中…</div>
  if (!chapter) return <div className="py-16 text-center text-sm muted">从左侧选一章看看</div>

  const blocks = chapter.blocks
    .slice(0, MAX_BLOCKS)
    // 首块常是「第一章 xxx」这种标题，页头已经写了，别再排一遍（导出时也是这么跳过的）
    .filter((block) => !(block.kind === 'heading' && block.text.trim() === chapter.title.trim()))
  const imageCount = chapter.blocks.filter((block) => block.kind === 'image').length

  return (
    <article className="book-body mx-auto max-w-[54rem]">
      <header className="hairline mb-6 border-b pb-4">
        <h2 className="text-[17px] font-semibold">{chapter.title}</h2>
        <p className="mt-1 mono text-[11px] faint">
          第 {chapter.idx + 1} 章 · {chapter.charCount} 字 · {chapter.blocks.length} 段
          {imageCount > 0 ? ` · 含 ${imageCount} 张图` : ''}
        </p>
      </header>

      <div className="space-y-4 text-[15px] leading-8" style={{ color: '#3a3a3c' }}>
        {blocks.map((block) => {
          if (block.kind === 'heading') {
            return (
              <p key={block.id} className="pt-2 text-[15px] font-semibold">
                <RichText text={block.text} />
              </p>
            )
          }
          if (block.kind === 'quote') {
            return (
              <blockquote key={block.id} className="border-l-2 pl-4 muted" style={{ borderColor: 'rgba(0,113,227,0.35)' }}>
                <RichText text={block.text} />
              </blockquote>
            )
          }
          if (block.kind === 'image') {
            return <BookFigure key={block.id} bookId={bookId} block={block} />
          }
          if (block.kind === 'divider') {
            return (
              <p key={block.id} className="text-center mono text-xs faint">
                〔分隔线〕
              </p>
            )
          }
          return (
            <p key={block.id} className={block.kind === 'list' ? 'pl-4' : undefined}>
              <RichText text={block.text} />
            </p>
          )
        })}
      </div>

      {chapter.blocks.length > MAX_BLOCKS ? (
        <p className="mt-6 text-center mono text-xs faint">
          本章还有 {chapter.blocks.length - MAX_BLOCKS} 段未显示（预览上限 {MAX_BLOCKS} 段）
        </p>
      ) : null}
    </article>
  )
}
