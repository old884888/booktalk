import { request } from './http'
import type { RewriteTuning } from './tuning'
import type { AnchorReportView } from './anchor-view'

export type { AnchorFindingView, AnchorKindView, AnchorReportView } from './anchor-view'

export type JobStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled'

export interface JobSnapshot {
  id: string
  kind: string
  status: JobStatus
  progress: number
  attempts: number
  maxAttempts: number
  bookId: string | null
  error: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  payload: unknown
}

export interface HealthResponse {
  ok: boolean
  version: string
  uptimeSec: number
  db: { ok: boolean; tables: string[]; books: number }
}

export interface BookSummary {
  id: string
  title: string
  author: string
  lang: string
  format: string
  status: string
  createdAt: string
  chapterCount: number
  charCount: number
  /** 任意风格/档位下有过改写结果的章数（去重） */
  rewrittenChapters: number
}

export type ChapterLevel = 1 | 2 | 3

export interface ChapterSummary {
  id: string
  idx: number
  title: string
  level: ChapterLevel
  charCount: number
}

export interface BookIndex {
  id: string
  meta: {
    title: string
    author: string
    lang: string
    format: string
    importedAt: string
  }
  chapters: ChapterSummary[]
}

export interface BlockIr {
  id: string
  kind: string
  text: string
  srcRef: string | null
  /** 图片块：本书目录下的资源路径，如 assets/0001-fig.png */
  asset?: string | null
}

export interface ChapterFile extends ChapterSummary {
  blocks: BlockIr[]
}

export interface ImportResponse {
  book: BookIndex
  warnings: string[]
}

export function fetchHealth(): Promise<HealthResponse> {
  return request<HealthResponse>('/api/health')
}

export async function listBooks(): Promise<BookSummary[]> {
  const data = await request<{ books: BookSummary[] }>('/api/books')
  return data.books
}

export function importBook(file: File): Promise<ImportResponse> {
  const form = new FormData()
  form.append('file', file)
  return request<ImportResponse>('/api/books/import', { method: 'POST', body: form })
}

export async function getBook(id: string): Promise<BookIndex> {
  const data = await request<{ book: BookIndex }>(`/api/books/${id}`)
  return data.book
}

export async function getChapter(id: string, idx: number): Promise<ChapterFile> {
  const data = await request<{ chapter: ChapterFile }>(`/api/books/${id}/chapters/${idx}`)
  return data.chapter
}

export async function updateChapter(
  id: string,
  idx: number,
  patch: { title?: string; level?: ChapterLevel },
): Promise<BookIndex> {
  const data = await request<{ book: BookIndex }>(`/api/books/${id}/chapters/${idx}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  return data.book
}

export async function removeChapter(id: string, idx: number): Promise<BookIndex> {
  const data = await request<{ book: BookIndex }>(`/api/books/${id}/chapters/${idx}`, { method: 'DELETE' })
  return data.book
}

export async function mergeChapter(id: string, idx: number): Promise<BookIndex> {
  const data = await request<{ book: BookIndex }>(`/api/books/${id}/chapters/${idx}/merge-next`, { method: 'POST' })
  return data.book
}

export function removeBook(id: string): Promise<unknown> {
  return request<unknown>(`/api/books/${id}`, { method: 'DELETE' })
}

export async function createDemoJob(): Promise<JobSnapshot> {
  const data = await request<{ job: JobSnapshot }>('/api/jobs/demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  return data.job
}

export function formatCharCount(count: number): string {
  if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)} 千字`
  return `${count} 字`
}

export type ThinkingModeId = 'auto' | 'off' | 'low' | 'medium' | 'high'

export interface ProviderView {
  id: string
  name: string
  baseUrl: string
  model: string
  hasKey: boolean
  keyHint: string
  priceIn: number | null
  priceOut: number | null
  thinking: ThinkingModeId
}

export interface ProviderInput {
  name: string
  baseUrl: string
  model: string
  apiKey?: string
  priceIn?: number | null
  priceOut?: number | null
  thinking?: ThinkingModeId
}

export type RewriteModeId = 'L1' | 'L2' | 'L3' | 'R1' | 'R2'

export interface ModeView {
  id: RewriteModeId
  label: string
  short: string
  hint: string
}

export interface StyleResultView {
  styleId: string
  styleName: string
  ok: boolean
  text: string
  error: string | null
  usage: { input: number; output: number }
  cost: { amount: number; currency: 'CNY' | 'USD' } | null
  ms: number
}

export interface TryOnView {
  provider: { id: string; name: string; model: string }
  mode: RewriteModeId
  modeLabel: string
  sourceChars: number
  original: string
  results: StyleResultView[]
}

export async function listProviders(): Promise<ProviderView[]> {
  const data = await request<{ providers: ProviderView[] }>('/api/providers')
  return data.providers
}

export async function createProvider(input: ProviderInput): Promise<ProviderView> {
  const data = await request<{ provider: ProviderView }>('/api/providers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return data.provider
}

export async function updateProvider(id: string, input: ProviderInput): Promise<ProviderView> {
  const data = await request<{ provider: ProviderView }>(`/api/providers/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return data.provider
}

export function deleteProvider(id: string): Promise<unknown> {
  return request<unknown>(`/api/providers/${id}`, { method: 'DELETE' })
}

export function testProvider(id: string): Promise<{ ok: boolean; ms: number; sample: string }> {
  return request<{ ok: boolean; ms: number; sample: string }>(`/api/providers/${id}/test`, { method: 'POST' })
}

export async function fetchModels(input: { baseUrl: string; apiKey?: string; providerId?: string }): Promise<string[]> {
  const data = await request<{ models: string[] }>('/api/providers/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return data.models
}

export async function runTryOn(
  bookId: string,
  input: {
    chapterIdx: number
    styleIds: string[]
    mode?: RewriteModeId
    maxChars?: number
    providerId?: string
    tuning?: RewriteTuning
  },
): Promise<TryOnView> {
  const data = await request<{ tryOn: TryOnView }>(`/api/books/${bookId}/try-on`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return data.tryOn
}

export type RewriteStatusView = 'ok' | 'needs_review' | 'failed'

/** 章节树/选择器用的状态：needs_review + reviewed = 人工确认过的待复核版本 */
export interface ChapterStatusView {
  status: RewriteStatusView
  reviewed: boolean
}

export interface RewriteIssueView {
  kind: string
  detail: string
}

export interface RewriteBlockView {
  id: string
  original: string
  rewritten: string
}

export interface RewriteVersionView {
  bookId: string
  chapterIdx: number
  styleId: string
  mode: RewriteModeId
  status: RewriteStatusView
  issues: RewriteIssueView[]
  /** 事实锚点报告：只提示，不参与 status；老结果没有这个字段 */
  anchors?: AnchorReportView | null
  ratio: number
  inputChars: number
  outputChars: number
  blocks: RewriteBlockView[]
  /** 整章重写（R1/R2）的正文；逐段对齐的结果没有这个字段 */
  text?: string | null
  meta: {
    providerName: string
    model: string
    usage: { input: number; output: number }
    cost: { amount: number; currency: 'CNY' | 'USD' } | null
    ms: number
    attempts: number
    createdAt: string
    /** 人工复核时间；needs_review 的版本被确认后才有 */
    reviewedAt?: string
    /** 单段微调过几次 */
    touchups?: number
    /** 最后一次微调时间 */
    touchedAt?: string
    /** 这一版用的高级设置；老结果没有 */
    tuning?: RewriteTuning
  }
  raw: string | null
  /** false = 这次重写没通过校验，上一版被保留了下来 */
  saved?: boolean
}

export async function rewriteChapter(
  bookId: string,
  chapterIdx: number,
  input: { styleId: string; mode: RewriteModeId; providerId?: string; tuning?: RewriteTuning },
): Promise<RewriteVersionView> {
  const data = await request<{ version: RewriteVersionView }>(`/api/books/${bookId}/chapters/${chapterIdx}/rewrite`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return data.version
}

export async function reviewRewrite(
  bookId: string,
  chapterIdx: number,
  input: { styleId: string; mode: RewriteModeId; reviewed: boolean },
): Promise<RewriteVersionView> {
  const data = await request<{ version: RewriteVersionView }>(
    `/api/books/${bookId}/chapters/${chapterIdx}/rewrite/review`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  )
  return data.version
}

export async function getRewrite(
  bookId: string,
  chapterIdx: number,
  styleId: string,
  mode: RewriteModeId,
): Promise<RewriteVersionView | null> {
  const query = `styleId=${encodeURIComponent(styleId)}&mode=${mode}`
  const data = await request<{ version: RewriteVersionView | null }>(
    `/api/books/${bookId}/chapters/${chapterIdx}/rewrite?${query}`,
  )
  return data.version
}

export interface BookRewriteSummaryView {
  total: number
  done: number
  needsReview: number
  /** 已人工复核的章数（含在 done 里） */
  reviewed: number
  failed: number
  pending: number
  outputChars: number
  cost: number
  tokens: number
  lastAt: string | null
  /** 已有结果的章节及其状态，章节树用它在每行打标 */
  chapters: Array<{ idx: number; status: RewriteStatusView; reviewed: boolean }>
}

export async function getBookRewriteSummary(
  bookId: string,
  styleId: string,
  mode: RewriteModeId,
): Promise<BookRewriteSummaryView> {
  const query = `styleId=${encodeURIComponent(styleId)}&mode=${mode}`
  const data = await request<{ summary: BookRewriteSummaryView }>(`/api/books/${bookId}/rewrite-book?${query}`)
  return data.summary
}

export interface ExportView {
  id: string
  /** 下载时展示的文件名，如「小岛经济学·说书人版.epub」；老导出没有 */
  fileName?: string
  file: string
  sizeBytes: number
  chapters: number
  fallbackChapters: number
  images: number
  missingImages: number
  createdAt: string
  title: string
  styleId: string
  mode: RewriteModeId
  range: { from: number; to: number } | null
  /** 人话范围：全书 187 章 / 第 1–20 章 / 第 1、3、5 章 */
  scope: string
  /** 整章重写（R1/R2）的章数 */
  wholeChapters?: number
  /** 整章重写时没带出来的原文插图数 */
  droppedImages?: number
  /** 整章重写且选择插回：插图按近似位置排的 */
  looseImages?: boolean
  /** 旧结果与当前章节对不上，按原文补的章数 */
  staleChapters?: number
  /** 结果文件损坏，按原文补的章数 */
  corruptChapters?: number
}

export interface ExportInput {
  styleId: string
  mode: RewriteModeId
  /** 只导出这些章；不传 = 全书 */
  chapters?: number[]
  /** 没改写的章节：true 用原文补（默认），false 跳过 */
  includeUnrewritten?: boolean
  /** 整章重写的章节：把原文插图按近似位置插回去（默认不插） */
  looseImages?: boolean
  title?: string
}

export async function exportBook(bookId: string, input: ExportInput): Promise<ExportView> {
  const data = await request<{ export: ExportView }>(`/api/books/${bookId}/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return data.export
}

export async function listExports(bookId: string): Promise<ExportView[]> {
  const data = await request<{ exports: ExportView[] }>(`/api/books/${bookId}/exports`)
  return data.exports
}

export function exportDownloadUrl(bookId: string, exportId: string): string {
  return `/api/books/${bookId}/exports/${exportId}/book.epub`
}

export async function startBookRewrite(
  bookId: string,
  input: {
    styleId: string
    mode: RewriteModeId
    providerId?: string
    force?: boolean
    chapters?: number[]
    tuning?: RewriteTuning
  },
): Promise<JobSnapshot> {
  const data = await request<{ job: JobSnapshot }>(`/api/books/${bookId}/rewrite-book`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return data.job
}

export async function getJob(id: string): Promise<JobSnapshot> {
  const data = await request<{ job: JobSnapshot }>(`/api/jobs/${id}`)
  return data.job
}

export function cancelJob(id: string): Promise<unknown> {
  return request<unknown>(`/api/jobs/${id}/cancel`, { method: 'POST' })
}
