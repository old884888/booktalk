import { useCallback, useEffect, useState } from 'react'

import { BatchSheet } from '../components/batch-sheet'
import { BookHeader } from '../components/book-header'
import { BookToolbar } from '../components/book-toolbar'
import { ChapterProgress, ChapterList } from '../components/chapter-list'
import { ChapterSplitSheet } from '../components/chapter-split'
import { splitChapter } from '../lib/chapter-split-api'
import { ChapterView } from '../components/chapter-view'
import { ExportSheet } from '../components/export-sheet'
import { StyleManager } from '../components/style-manager'
import { TrialSheet } from '../components/trial-sheet'
import type { BookSelection } from '../hooks/use-book-selection'
import { useBookSelection } from '../hooks/use-book-selection'
import { useChapterModeUsage } from '../hooks/use-chapter-mode-usage'
import { useChapterRewrite } from '../hooks/use-chapter-rewrite'
import { useChapterStatus } from '../hooks/use-chapter-status'
import type { RewriteJobState } from '../hooks/use-rewrite-job'
import { useRewriteJob } from '../hooks/use-rewrite-job'
import { useStyleUsage } from '../hooks/use-style-usage'
import {
  getBook,
  getBookRewriteSummary,
  getChapter,
  mergeChapter,
  removeBook,
  removeChapter,
  updateChapter,
} from '../lib/api'
import type {
  BookIndex,
  BookRewriteSummaryView,
  ChapterFile,
  ChapterStatusView,
  ChapterSummary,
  RewriteModeId,
} from '../lib/api'

/** 当前章正文：跟着 activeIdx 与 revision 重新拉一份 */
function useChapterFile(
  bookId: string,
  activeIdx: number | null,
  revision: number,
  onError: (message: string) => void,
): { chapter: ChapterFile | null; loading: boolean } {
  const [chapter, setChapter] = useState<ChapterFile | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (activeIdx === null) {
      setChapter(null)
      return
    }
    let cancelled = false
    setLoading(true)
    void (async () => {
      try {
        const next = await getChapter(bookId, activeIdx)
        if (!cancelled) setChapter(next)
      } catch (cause) {
        if (!cancelled) onError(cause instanceof Error ? cause.message : '读取章节失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [bookId, activeIdx, revision, onError])

  return { chapter, loading }
}

function useBookDetail(bookId: string, onDeleted: () => void) {
  const [book, setBook] = useState<BookIndex | null>(null)
  const [activeIdx, setActiveIdx] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** 编辑后自增，强制重新拉当前章 */
  const [revision, setRevision] = useState(0)
  const { chapter, loading: loadingChapter } = useChapterFile(bookId, activeIdx, revision, setError)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const index = await getBook(bookId)
        if (cancelled) return
        setBook(index)
        setActiveIdx(index.chapters[0]?.idx ?? null)
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '读取失败')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [bookId])

  const apply = useCallback(async (run: () => Promise<BookIndex>, after?: () => void): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const next = await run()
      setBook(next)
      setActiveIdx((current) => (next.chapters.length === 0 ? null : Math.min(current ?? 0, next.chapters.length - 1)))
      after?.()
      setRevision((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }, [])

  const deleteBook = useCallback(async (): Promise<void> => {
    if (!window.confirm('删掉这本书？磁盘上的原文件也会一起删。')) return
    setBusy(true)
    try {
      await removeBook(bookId)
      onDeleted()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除失败')
      setBusy(false)
    }
  }, [bookId, onDeleted])

  const bumpRevision = useCallback(() => setRevision((value) => value + 1), [])

  return {
    book,
    chapter,
    activeIdx,
    loadingChapter,
    busy,
    error,
    revision,
    bumpRevision,
    setActiveIdx,
    rename: (idx: number, title: string) => apply(() => updateChapter(bookId, idx, { title })),
    merge: (idx: number) => apply(() => mergeChapter(bookId, idx)),
    /** 拆完直接跳到新拆出来的那一章，省得自己去找 */
    split: (idx: number, atBlockIndex: number, title: string) =>
      apply(async () => (await splitChapter(bookId, idx, { atBlockIndex, title })).book, () => setActiveIdx(idx + 1)),
    remove: (idx: number) => {
      if (!window.confirm('删掉这一章？本章及之后章节已改写的记录会失效，需要重跑。')) return Promise.resolve()
      return apply(() => removeChapter(bookId, idx))
    },
    deleteBook,
  }
}

type BookDetail = ReturnType<typeof useBookDetail>

/** 当前风格 + 档位下的整本改写进度，章节树打标和顶栏共用 */
function useRewriteProgress(bookId: string, styleId: string, mode: RewriteModeId) {
  const [summary, setSummary] = useState<BookRewriteSummaryView | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setSummary(await getBookRewriteSummary(bookId, styleId, mode))
    } catch {
      // 轮询失败就等下一次，不打扰用户
    }
  }, [bookId, styleId, mode])

  useEffect(() => {
    setSummary(null)
    void refresh()
    const timer = setInterval(() => void refresh(), 8_000)
    return () => clearInterval(timer)
  }, [refresh])

  return { summary, refresh }
}

type SheetId = 'trial' | 'batch' | 'export' | 'styles' | null

interface WorkspaceProps {
  bookId: string
  detail: BookDetail
  selection: BookSelection
  summary: BookRewriteSummaryView | null
  statusByIdx: Map<number, ChapterStatusView>
  rewriting: boolean
  onRewrite: () => Promise<void>
  onChanged: () => void
}

/** 左边目录、右边阅读器：这一屏只有「读」和「改这一章」 */
function BookWorkspace(props: WorkspaceProps) {
  const book = props.detail.book
  const [splitTarget, setSplitTarget] = useState<{ idx: number; title: string } | null>(null)
  if (!book) return null
  const activeIdx = props.detail.activeIdx ?? 0

  return (
    <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start">
      {/* 目录跟着视口走：不看的时候不占地方，看的时候不用滚回顶部 */}
      <aside className="card max-h-[70vh] overflow-y-auto p-2 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start">
        <ChapterProgress done={props.summary?.done ?? 0} total={book.chapters.length} />
        <ChapterList
          chapters={book.chapters}
          activeIdx={props.detail.activeIdx}
          busy={props.detail.busy}
          statusByIdx={props.statusByIdx}
          onSelect={props.detail.setActiveIdx}
          onRename={props.detail.rename}
          onSplit={(idx, title) => setSplitTarget({ idx, title })}
          onDelete={props.detail.remove}
        />
      </aside>

      <section className="min-w-0">
        <ChapterView
          bookId={props.bookId}
          chapter={props.detail.chapter}
          loading={props.detail.loadingChapter}
          chapterIdx={activeIdx}
          total={book.chapters.length}
          status={props.statusByIdx.get(activeIdx)}
          revision={props.detail.revision}
          styleId={props.selection.styleId}
          mode={props.selection.mode}
          rewriting={props.rewriting}
          onRewrite={props.onRewrite}
          onChanged={props.onChanged}
          onNavigate={props.detail.setActiveIdx}
        />
      </section>

      {splitTarget === null ? null : (
        <ChapterSplitSheet
          open
          bookId={props.bookId}
          chapterIdx={splitTarget.idx}
          chapterTitle={splitTarget.title}
          onClose={() => setSplitTarget(null)}
          onConfirm={async (atBlockIndex, title) => {
            await props.detail.split(splitTarget.idx, atBlockIndex, title)
            setSplitTarget(null)
          }}
        />
      )}
    </div>
  )
}

interface BookSheetsProps {
  bookId: string
  bookTitle: string
  chapters: ChapterSummary[]
  activeIdx: number
  statusByIdx: Map<number, ChapterStatusView>
  unrewrittenIdx: number[]
  selection: BookSelection
  task: RewriteJobState
  summary: BookRewriteSummaryView | null
  sheet: SheetId
  onSheet: (id: SheetId) => void
  onNeedSettings: () => void
}

/** 三个抽屉集中在这里，书页主体只管「目录 + 阅读器」 */
function BookSheets(props: BookSheetsProps) {
  const { selection, task } = props
  const close = (): void => props.onSheet(null)
  const chapterTitle = props.chapters[props.activeIdx]?.title ?? ''
  const styleName = selection.styles.find((item) => item.id === selection.styleId)?.name ?? '改写'

  return (
    <>
      <TrialSheet
        open={props.sheet === 'trial'}
        onClose={close}
        bookId={props.bookId}
        chapterIdx={props.activeIdx}
        chapterTitle={chapterTitle}
        defaultStyleId={selection.styleId}
        tuning={selection.tuning}
        onAdopt={selection.setStyleId}
        onNeedSettings={props.onNeedSettings}
      />
      <BatchSheet
        open={props.sheet === 'batch'}
        onClose={close}
        chapters={props.chapters}
        statusByIdx={props.statusByIdx}
        unrewrittenIdx={props.unrewrittenIdx}
        selection={selection}
        task={task}
        onNeedSettings={props.onNeedSettings}
        onExport={() => props.onSheet('export')}
      />
      <ExportSheet
        open={props.sheet === 'export'}
        onClose={close}
        bookId={props.bookId}
        bookTitle={props.bookTitle}
        styleId={selection.styleId}
        styleName={styleName}
        mode={selection.mode}
        total={props.chapters.length}
        rewritten={props.summary?.done ?? 0}
        providers={selection.providers}
        onNeedSettings={props.onNeedSettings}
      />
      <StyleManager
        open={props.sheet === 'styles'}
        onClose={close}
        styles={selection.styles}
        styleId={selection.styleId}
        bookId={props.bookId}
        bookTitle={props.bookTitle}
        providerId={selection.providerId}
        providerName={selection.providers.find((item) => item.id === selection.providerId)?.name ?? '默认模型'}
        onReload={selection.reloadStyles}
        onUse={selection.setStyleId}
        onDeleted={(id) => {
          if (id === selection.styleId) selection.setStyleId('storyteller')
        }}
      />
    </>
  )
}

function BookLoadError({ message, onBack }: { message: string; onBack: () => void }) {
  return (
    <div className="card px-6 py-16 text-center text-sm muted">
      {message}
      <div className="mt-4">
        <button type="button" onClick={onBack} className="btn btn-ghost">
          返回书架
        </button>
      </div>
    </div>
  )
}

export function BookPage({
  bookId,
  onBack,
  onNeedSettings,
}: {
  bookId: string
  onBack: () => void
  onNeedSettings: () => void
}) {
  const detail = useBookDetail(bookId, onBack)
  const selection = useBookSelection()
  const { summary, refresh } = useRewriteProgress(bookId, selection.styleId, selection.mode)
  const [sheet, setSheet] = useState<SheetId>(null)
  const { bumpRevision } = detail

  /** 风格下拉框的「本书 N 章」标签；读不到就算了，不影响改写 */
  const { usage: styleUsage, refresh: refreshStyleUsage } = useStyleUsage(bookId)
  /** 顶栏档位圆点：当前章 + 当前风格下哪些档位已经有结果 */
  const modeUsage = useChapterModeUsage(bookId, detail.activeIdx, selection.styleId, detail.revision)

  const onChanged = useCallback(() => {
    void refresh()
    bumpRevision()
    void refreshStyleUsage()
  }, [refresh, bumpRevision, refreshStyleUsage])

  const task = useRewriteJob({
    bookId,
    styleId: selection.styleId,
    mode: selection.mode,
    providerId: selection.providerId,
    tuning: selection.tuning,
    onFinished: onChanged,
  })
  const rewrite = useChapterRewrite({
    bookId,
    styleId: selection.styleId,
    mode: selection.mode,
    providerId: selection.providerId,
    tuning: selection.tuning,
    onChanged,
  })

  const { statusByIdx, unrewrittenIdx } = useChapterStatus(summary, detail.book?.chapters ?? [])

  if (!detail.book) return <BookLoadError message={detail.error ?? '读取中…'} onBack={onBack} />

  const chapters = detail.book.chapters
  const activeIdx = detail.activeIdx ?? 0
  const banner = rewrite.error ?? detail.error

  return (
    <div>
      <BookHeader book={detail.book} busy={detail.busy} onBack={onBack} onDelete={() => void detail.deleteBook()} />

      {banner ? <p className="pill pill-red mb-4 w-full justify-start px-3 py-2 text-xs">{banner}</p> : null}

      <BookToolbar
        selection={selection}
        styleUsage={styleUsage}
        modeUsage={modeUsage}
        rewritten={summary?.done ?? 0}
        total={chapters.length}
        running={task.running}
        progress={task.job?.progress ?? 0}
        onTrial={() => setSheet('trial')}
        onBatch={() => setSheet('batch')}
        onExport={() => setSheet('export')}
        onManageStyles={() => setSheet('styles')}
        onNeedSettings={onNeedSettings}
      />

      <BookWorkspace
        bookId={bookId}
        detail={detail}
        selection={selection}
        summary={summary}
        statusByIdx={statusByIdx}
        rewriting={rewrite.rewritingIdx === activeIdx}
        onRewrite={() => rewrite.run(activeIdx)}
        onChanged={onChanged}
      />

      <BookSheets
        bookId={bookId}
        bookTitle={detail.book.meta.title}
        chapters={chapters}
        activeIdx={activeIdx}
        statusByIdx={statusByIdx}
        unrewrittenIdx={unrewrittenIdx}
        selection={selection}
        task={task}
        summary={summary}
        sheet={sheet}
        onSheet={setSheet}
        onNeedSettings={onNeedSettings}
      />
    </div>
  )
}
