import { useCallback, useEffect, useState } from 'react'

import type { ExportView, ProviderView, RewriteModeId } from '../lib/api'
import { exportBook, exportDownloadUrl, listExports } from '../lib/api'
import { Sheet } from './sheet'

export interface ExportSheetProps {
  open: boolean
  onClose: () => void
  bookId: string
  bookTitle: string
  styleId: string
  styleName: string
  mode: RewriteModeId
  total: number
  rewritten: number
  providers: ProviderView[]
  onNeedSettings: () => void
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', { hour12: false })
}

function downloadName(item: ExportView): string {
  if (item.fileName !== undefined && item.fileName !== '') return item.fileName
  const base = item.title.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/\s+/g, ' ').trim().slice(0, 80)
  return `${base === '' ? 'book' : base}.epub`
}

function HistoryList({ bookId, history }: { bookId: string; history: ExportView[] }) {
  if (history.length === 0) return <p className="text-xs faint">还没导出过。改几章就能出第一本。</p>
  return (
    <ul className="card-solid px-4">
      {history.map((item) => (
        <li key={item.id} className="hairline flex items-center gap-3 border-t py-2 first:border-t-0">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium">{item.title}</p>
            <p className="mono text-[10px] faint">
              {item.chapters} 章
              {item.wholeChapters ? ` · 整章重写 ${item.wholeChapters}` : ''}
              {item.droppedImages ? ` · 未带插图 ${item.droppedImages}` : ''}
              {item.staleChapters ? ` · 结果失效 ${item.staleChapters}` : ''}
              {item.corruptChapters ? ` · 结果损坏 ${item.corruptChapters}` : ''}
              {item.images > 0 ? ` · 图 ${item.images}` : ''} · {formatSize(item.sizeBytes)} · {formatTime(item.createdAt)}
              {item.scope ? ` · ${item.scope}` : ''}
              {item.fallbackChapters > 0 ? <span style={{ color: '#b25e00' }}> · {item.fallbackChapters} 章原文</span> : null}
            </p>
          </div>
          <a
            className="btn btn-secondary btn-sm shrink-0"
            href={exportDownloadUrl(bookId, item.id)}
            download={downloadName(item)}
          >
            下载
          </a>
        </li>
      ))}
    </ul>
  )
}

interface ExportOptionsProps {
  includeUnrewritten: boolean
  onIncludeUnrewritten: (value: boolean) => void
  fallback: number
  looseVisible: boolean
  looseImages: boolean
  onLooseImages: (value: boolean) => void
}

/** 导出选项：没改的怎么补、整章重写的插图带不带 */
function ExportOptions(props: ExportOptionsProps) {
  return (
    <>
      <label className="flex items-start gap-2 text-[11px] muted">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={props.includeUnrewritten}
          onChange={(event) => props.onIncludeUnrewritten(event.target.checked)}
        />
        <span>
          没改过的章节用原文补上
          {props.includeUnrewritten && props.fallback > 0 ? `（这本里 ${props.fallback} 章是原文）` : ''}
          <span className="block faint">取消勾选 = 只导出已经改好的章节</span>
        </span>
      </label>

      {props.looseVisible ? (
        <label className="flex items-start gap-2 text-[11px] muted">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={props.looseImages}
            onChange={(event) => props.onLooseImages(event.target.checked)}
          />
          <span>
            整章重写的章节也插回原文插图
            <span className="block faint">位置只能按原文比例估算，可能对不上；不勾就不带图，历史里会写明张数</span>
          </span>
        </label>
      ) : null}
    </>
  )
}

/** 成书抽屉：范围就两种 —— 整本（没改的补原文）或只导已改好的 */
export function ExportSheet(props: ExportSheetProps) {
  const { open, bookId, styleId, mode, total, rewritten, providers } = props
  const [title, setTitle] = useState('')
  const [includeUnrewritten, setIncludeUnrewritten] = useState(true)
  const [looseImages, setLooseImages] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<ExportView[]>([])

  const refreshHistory = useCallback(async (): Promise<void> => {
    try {
      setHistory(await listExports(bookId))
    } catch {
      // 历史读不到不影响导出
    }
  }, [bookId])

  useEffect(() => {
    if (open) void refreshHistory()
  }, [open, refreshHistory])

  const count = includeUnrewritten ? total : rewritten
  const fallback = includeUnrewritten ? Math.max(total - rewritten, 0) : 0
  const blocked = providers.length === 0 || count === 0

  const run = async (): Promise<void> => {
    setRunning(true)
    setError(null)
    try {
      await exportBook(bookId, {
        styleId,
        mode,
        includeUnrewritten,
        ...(looseImages ? { looseImages: true } : {}),
        ...(title.trim() === '' ? {} : { title: title.trim() }),
      })
      await refreshHistory()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导出失败')
    } finally {
      setRunning(false)
    }
  }

  return (
    <Sheet
      open={open}
      title="成书"
      hint="改到哪就能出到哪。每次导出单独存一本，一本大书可以拆成好几册。"
      onClose={props.onClose}
      widthClass="w-[620px]"
    >
      <div className="space-y-5">
        <p className="mono text-[11px] faint">
          已改 {rewritten} / 共 {total} 章 · 风格 {props.styleName} · 档位 {mode}
        </p>

        <label className="block text-xs">
          <span className="field-label">书名（拆册时写清「卷一」之类）</span>
          <input
            className="field"
            value={title}
            placeholder={`${props.bookTitle} · ${props.styleName}版`}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <ExportOptions
          includeUnrewritten={includeUnrewritten}
          onIncludeUnrewritten={setIncludeUnrewritten}
          fallback={fallback}
          looseVisible={mode === 'R1' || mode === 'R2'}
          looseImages={looseImages}
          onLooseImages={setLooseImages}
        />

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={running || blocked} onClick={() => void run()} className="btn btn-primary">
            {running ? '正在打包…' : `导出 ${count} 章`}
          </button>
          {providers.length === 0 ? (
            <button type="button" onClick={props.onNeedSettings} className="btn btn-ghost">
              先去配置模型
            </button>
          ) : null}
          {!includeUnrewritten && rewritten === 0 ? <span className="text-[11px] faint">还没有改好的章节</span> : null}
        </div>

        {error ? <p className="pill pill-red w-full justify-start px-3 py-2 text-xs">{error}</p> : null}

        <div>
          <p className="mb-1 text-[12px] font-medium muted">已导出的成书（{history.length}）</p>
          <HistoryList bookId={bookId} history={history} />
        </div>
      </div>
    </Sheet>
  )
}
