import type { ModeView, RewriteModeId } from './api'
import { request } from './http'

/** preset 内置（只读）/ custom 自建 / imported 别人分享的 */
export type StyleSourceView = 'preset' | 'custom' | 'imported'

export interface StyleView {
  id: string
  name: string
  tagline: string
  description: string
  recommendedMode: RewriteModeId
  techniques: string[]
  avoid: string[]
  samples: string[]
  source: StyleSourceView
  /** 内置卡不能改不能删；想改先复制 */
  editable: boolean
  /** 只有详情接口返回，列表里没有 */
  voice?: string
  diction?: string
}

export interface StyleDetailView {
  style: {
    id: string
    name: string
    tagline: string
    description: string
    voice: string
    diction: string
    techniques: string[]
    avoid: string[]
    samples: string[]
    recommendedMode: RewriteModeId
    source: StyleSourceView
    editable: boolean
  }
  mode: RewriteModeId
  /** 实际会发给模型的系统提示词（正文用占位符） */
  systemPrompt: string
}

/** 新建 / 编辑风格卡时提交的配方，字段与 core 的 StyleCard 一致 */
export interface StyleCardInput {
  name: string
  tagline: string
  description: string
  voice: string
  diction: string
  techniques: string[]
  avoid: string[]
  samples: string[]
  recommendedMode: RewriteModeId
}

export function listStyles(): Promise<{ styles: StyleView[]; modes: ModeView[] }> {
  return request<{ styles: StyleView[]; modes: ModeView[] }>('/api/styles')
}

export async function getStyleDetail(id: string, mode?: RewriteModeId): Promise<StyleDetailView> {
  const query = mode === undefined ? '' : `?mode=${mode}`
  return request<StyleDetailView>(`/api/styles/${encodeURIComponent(id)}${query}`)
}

export async function createStyle(input: StyleCardInput): Promise<StyleView> {
  const data = await request<{ style: StyleView }>('/api/styles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return data.style
}

export async function updateStyle(id: string, input: StyleCardInput): Promise<StyleView> {
  const data = await request<{ style: StyleView }>(`/api/styles/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return data.style
}

export async function deleteStyle(id: string): Promise<void> {
  await request<{ ok: boolean }>(`/api/styles/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function duplicateStyle(id: string): Promise<StyleView> {
  const data = await request<{ style: StyleView }>(`/api/styles/${encodeURIComponent(id)}/duplicate`, { method: 'POST' })
  return data.style
}

export async function importStyle(pkg: unknown): Promise<StyleView> {
  const data = await request<{ style: StyleView }>('/api/styles/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(pkg),
  })
  return data.style
}

/** 直接给 <a download> 用的分享文件地址，一个文件就是一张卡 */
export function stylePackageUrl(id: string): string {
  return `/api/styles/${encodeURIComponent(id)}/package`
}

export interface StyleDraftInput {
  /** 一句描述；与 bookId 二选一，brief 优先 */
  brief?: string
  /** 从这本书开头取样 */
  bookId?: string
  providerId?: string
}

export interface StyleDraftPassage {
  idx: number
  title: string
  chars: number
}

/** 样本的写法体检：和 core 的 ProseStats 同形 */
export interface StyleDraftStats {
  chars: number
  sentences: number
  avgSentenceChars: number
  shortShare: number
  longShare: number
  avgParagraphChars: number
  dialogueShare: number
  questionShare: number
  exclaimShare: number
  commasPerSentence: number
}

export interface StyleDraftMeta {
  provider: { id: string; name: string; model: string }
  usage: { input: number; output: number }
  cost: { amount: number; currency: 'CNY' | 'USD' } | null
  ms: number
  source:
    | { kind: 'brief' }
    | {
        kind: 'book'
        bookTitle: string
        chars: number
        passages: StyleDraftPassage[]
        skippedFrontMatter: number
        stats: StyleDraftStats
      }
  /** 机械体检的提醒：样例照抄、出现书名、手法只有形容词 */
  warnings: string[]
}

/** AI 起草：只拿草稿，不落库；确认后走 createStyle */
export function draftStyle(input: StyleDraftInput): Promise<{ draft: StyleCardInput; meta: StyleDraftMeta }> {
  return request<{ draft: StyleCardInput; meta: StyleDraftMeta }>('/api/styles/draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}
