import { useCallback, useState } from 'react'

import type { ModeView, ProviderView, RewriteModeId } from '../lib/api'
import type { StyleView } from '../lib/style-api'
import type { RewriteTuning } from '../lib/tuning'
import { DEFAULT_TUNING } from '../lib/tuning'
import type { LlmOptions } from './use-llm-options'
import { useLlmOptions } from './use-llm-options'

export interface BookSelection extends LlmOptions {
  styleId: string
  setStyleId: (id: string) => void
  mode: RewriteModeId
  setMode: (mode: RewriteModeId) => void
  /** 高级设置：风格强度、口语化、细节密度、温度、术语锁定 */
  tuning: RewriteTuning
  setTuning: (tuning: RewriteTuning) => void
  resetTuning: () => void
}

export interface BookSelectionView {
  styles: StyleView[]
  modes: ModeView[]
  providers: ProviderView[]
  providerId: string
  styleId: string
  mode: RewriteModeId
}

/**
 * 「当前用什么风格、哪个档位、哪个模型」提升到书详情页一级。
 * 章节树要知道这一套选了什么，才能标"这章改没改过"、才能就地重写；
 * 试穿仍是自己的多选，不掺和进来。
 */
export function useBookSelection(): BookSelection {
  const options = useLlmOptions()
  const [styleId, setStyleId] = useState('storyteller')
  const [mode, setMode] = useState<RewriteModeId>('L2')
  const [tuning, setTuning] = useState<RewriteTuning>(DEFAULT_TUNING)
  const resetTuning = useCallback(() => setTuning(DEFAULT_TUNING), [])
  return { ...options, styleId, setStyleId, mode, setMode, tuning, setTuning, resetTuning }
}
