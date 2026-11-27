import { useState } from 'react'

import type {
  BlockIr,
  RewriteIssueView,
  RewriteStatusView,
  RewriteVersionView,
} from '../lib/api'
import { RichText } from '../lib/inline'
import { countImages, readItems } from '../lib/read-order'
import { tuningSummary } from '../lib/tuning'
import { Segmented } from '../motion'
import { AnchorReportPanel } from './anchor-report'
import { BlockTouchup } from './block-touchup'
import { BookFigure } from './book-figure'

const STATUS_STYLE: Record<RewriteStatusView, string> = {
  ok: 'pill pill-green',
  needs_review: 'pill pill-amber',
  failed: 'pill pill-red',
}

const STATUS_LABEL: Record<RewriteStatusView, string> = {
  ok: '通过校验',
  needs_review: '待复核',
  failed: '未通过',
}

const TABS = [
  { id: 'read', label: '通读' },
  { id: 'compare', label: '逐段对照' },
] as const

type TabId = (typeof TABS)[number]['id']

function paragraphsOf(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
}

function statusBadge(version: RewriteVersionView): { label: string; className: string } {
  if (version.status === 'needs_review' && version.meta.reviewedAt !== undefined) {
    return { label: '已复核', className: 'pill pill-blue' }
  }
  return { label: STATUS_LABEL[version.status], className: STATUS_STYLE[version.status] }
}

function IssueList({ issues }: { issues: RewriteIssueView[] }) {
  if (issues.length === 0) return null
  return (
    <ul className="card-solid space-y-1 px-3 py-2 text-[11px]" style={{ color: '#b25e00' }}>
      {issues.map((issue) => (
        <li key={`${issue.kind}-${issue.detail}`}>· {issue.detail}</li>
      ))}
    </ul>
  )
}

function ReviewPanel({
  version,
  reviewing,
  reviewError,
  onReview,
}: {
  version: RewriteVersionView
  reviewing?: boolean | undefined
  reviewError?: string | null | undefined
  onReview?: ((reviewed: boolean) => void) | undefined
}) {
  if (version.status !== 'needs_review') return null
  const reviewed = version.meta.reviewedAt !== undefined
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-3 py-3 text-[11px]"
      style={{ background: reviewed ? 'rgba(0,113,227,0.08)' : 'rgba(255,159,10,0.11)' }}
    >
      <span style={{ color: reviewed ? '#0062c4' : '#8a4f00' }}>
        {reviewed
          ? '这一版已由你复核确认，不再计入「待复核」。'
          : '机器只标了「待复核」：长度不在建议区间。读完正文、确认关键事件都在，再点右边盖章。'}
      </span>
      {onReview ? (
        <button
          type="button"
          disabled={reviewing === true}
          onClick={() => onReview(!reviewed)}
          className={reviewed ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm'}
        >
          {reviewing === true ? '保存中…' : reviewed ? '取消复核' : '标记已复核'}
        </button>
      ) : null}
      {reviewError ? (
        <p className="w-full" style={{ color: '#d70015' }}>
          {reviewError}
        </p>
      ) : null}
    </div>
  )
}

function WholeBody({ text }: { text: string }) {
  return (
    <>
      <p className="text-[11px] faint">整章重写：没有逐段对照。建议抽读两三段，确认关键事件都在。</p>
      <article className="book-body mx-auto max-w-[54rem] space-y-4" style={{ color: '#3a3a3c' }}>
        {paragraphsOf(text).map((paragraph, index) => (
          <p key={index} className="text-[15px] leading-8">
            <RichText text={paragraph} />
          </p>
        ))}
      </article>
    </>
  )
}

function ReadBody({
  version,
  sourceBlocks,
}: {
  version: RewriteVersionView
  sourceBlocks?: readonly BlockIr[] | null | undefined
}) {
  const items = readItems(version.blocks, sourceBlocks)
  return (
    <article className="book-body mx-auto max-w-[54rem] space-y-4 text-[15px] leading-8" style={{ color: '#3a3a3c' }}>
      {items.map((item) =>
        item.kind === 'image' ? (
          <BookFigure key={item.key} bookId={version.bookId} block={item.block} />
        ) : (
          <p key={item.key}>{item.block.rewritten ? <RichText text={item.block.rewritten} /> : '（这一段没有改写结果）'}</p>
        ),
      )}
    </article>
  )
}

function CompareBody({
  version,
  onPatched,
  readOnly,
}: {
  version: RewriteVersionView
  onPatched?: ((next: RewriteVersionView) => void) | undefined
  readOnly: boolean
}) {
  return (
    <div className="space-y-3">
      {version.blocks.map((block, index) => (
        <div key={block.id} className="card-solid p-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <p className="mb-1 mono text-[10px] faint">原文 {index + 1}</p>
              <p className="text-[13px] leading-7 muted">
                <RichText text={block.original} />
              </p>
            </div>
            <div className="md:border-l md:pl-4" style={{ borderColor: 'var(--line)' }}>
              <p className="mb-1 mono text-[10px]" style={{ color: '#0071e3' }}>
                改写 {index + 1}
              </p>
              <p className="book-body text-[14px] leading-7">
                {block.rewritten ? <RichText text={block.rewritten} /> : '—'}
              </p>
            </div>
          </div>
          {onPatched === undefined || readOnly ? null : (
            <BlockTouchup
              bookId={version.bookId}
              chapterIdx={version.chapterIdx}
              styleId={version.styleId}
              mode={version.mode}
              block={block}
              onPatched={onPatched}
            />
          )}
        </div>
      ))}
    </div>
  )
}

function RawOutput({ raw }: { raw: string }) {
  return (
    <details className="card-solid p-4 text-[11px] muted">
      <summary className="cursor-pointer">看模型原始输出（排查协议问题用）</summary>
      <pre className="mt-2 whitespace-pre-wrap break-all text-[11px] faint">{raw.slice(0, 2_000)}</pre>
    </details>
  )
}

export interface RewriteResultProps {
  version: RewriteVersionView
  /** 原章块（含图片），用来把插图按原位放回「通读」视图 */
  sourceBlocks?: readonly BlockIr[] | null
  reviewing?: boolean
  reviewError?: string | null
  onReview?: ((reviewed: boolean) => void) | undefined
  /** 单段微调改完后的新版本；不传就不能逐段微调（只读场景） */
  onPatched?: ((next: RewriteVersionView) => void) | undefined
  /** 结果已经过期（原文改过）时不再允许微调 */
  readOnly?: boolean
}

export function RewriteResult(props: RewriteResultProps) {
  const { version } = props
  const [tab, setTab] = useState<TabId>('read')
  const meta = version.meta
  const wholeText = typeof version.text === 'string' ? version.text.trim() : ''
  const whole = wholeText !== ''
  const badge = statusBadge(version)
  const imageCount = whole ? 0 : countImages(props.sourceBlocks)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className={badge.className}>{badge.label}</span>
        <span className="mono faint">
          {whole ? '整章' : `${version.blocks.length} 段`}
          {imageCount > 0 ? ` · ${imageCount} 图` : ''} · 长度比 {version.ratio} · {version.outputChars} 字 ·{' '}
          {(meta.ms / 1000).toFixed(1)}s · {meta.usage.input + meta.usage.output} tok
          {meta.cost ? ` · ¥${meta.cost.amount.toFixed(4)}` : ''}
          {meta.attempts > 1 && meta.tuning?.secondPass !== true ? ` · 重试 ${meta.attempts - 1} 次` : ''}
          {tuningSummary(meta.tuning) !== '' ? ` · ${tuningSummary(meta.tuning)}` : ''}
        </span>
        {whole ? null : (
          <Segmented className="ml-auto" ariaLabel="改写结果视图" items={TABS} value={tab} onChange={setTab} />
        )}
      </div>

      <IssueList issues={version.issues} />
      <AnchorReportPanel report={version.anchors} />
      <ReviewPanel
        version={version}
        reviewing={props.reviewing}
        reviewError={props.reviewError}
        onReview={props.onReview}
      />

      {whole ? (
        <WholeBody text={wholeText} />
      ) : tab === 'read' ? (
        <ReadBody version={version} sourceBlocks={props.sourceBlocks} />
      ) : (
        <CompareBody version={version} onPatched={props.onPatched} readOnly={props.readOnly === true} />
      )}

      {version.status === 'failed' && version.raw ? <RawOutput raw={version.raw} /> : null}
    </div>
  )
}
