export type AnchorKindView = 'number' | 'percent' | 'date' | 'name'

export interface AnchorFindingView {
  kind: AnchorKindView
  side: 'missing' | 'extra'
  value: string
  normalized: string
  blockId?: string
  snippet?: string
}

export interface AnchorReportView {
  checked: number
  findings: AnchorFindingView[]
  omitted: number
}
