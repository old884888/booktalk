import type { RewriteTuning } from '../lib/tuning'
import { Sheet } from './sheet'
import { TryOnPanel } from './tryon-panel'

export interface TrialSheetProps {
  open: boolean
  onClose: () => void
  bookId: string
  chapterIdx: number
  chapterTitle: string
  /** 打开时默认勾上顶栏正在用的那个风格 */
  defaultStyleId: string
  /** 顶栏的高级设置 */
  tuning: RewriteTuning
  onAdopt: (styleId: string) => void
  onNeedSettings: () => void
}

/** 试看：只改当前这一章的开头，但能同时挑好几种风格并排比 */
export function TrialSheet(props: TrialSheetProps) {
  return (
    <Sheet
      open={props.open}
      title="试看风格"
      hint={`只改第 ${props.chapterIdx + 1} 章「${props.chapterTitle}」的开头一段，原文不动。`}
      onClose={props.onClose}
      widthClass="w-[860px]"
    >
      <TryOnPanel
        bookId={props.bookId}
        chapterIdx={props.chapterIdx}
        defaultStyleId={props.defaultStyleId}
        tuning={props.tuning}
        onAdopt={(styleId) => {
          props.onAdopt(styleId)
          props.onClose()
        }}
        onNeedSettings={props.onNeedSettings}
      />
    </Sheet>
  )
}
