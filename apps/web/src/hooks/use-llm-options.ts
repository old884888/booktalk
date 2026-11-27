import { useCallback, useEffect, useState } from 'react'

import { listProviders } from '../lib/api'
import type { ModeView, ProviderView } from '../lib/api'
import { listStyles } from '../lib/style-api'
import type { StyleView } from '../lib/style-api'

export interface LlmOptions {
  styles: StyleView[]
  modes: ModeView[]
  providers: ProviderView[]
  providerId: string
  setProviderId: (id: string) => void
  error: string | null
  setError: (message: string | null) => void
  /** 新建/导入/删除风格卡后重新拉一遍列表 */
  reloadStyles: () => void
}

/** 风格、档位、可用模型三件事试穿和改写都要，抽出来避免两份状态各走各的 */
export function useLlmOptions(): LlmOptions {
  const [styles, setStyles] = useState<StyleView[]>([])
  const [modes, setModes] = useState<ModeView[]>([])
  const [providers, setProviders] = useState<ProviderView[]>([])
  const [providerId, setProviderId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [styleRevision, setStyleRevision] = useState(0)

  const reloadStyles = useCallback(() => setStyleRevision((value) => value + 1), [])

  // 风格和档位会因「管理风格卡」变化，单独一个 effect；模型列表只在进页面时拉一次，免得把用户选的模型冲掉
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await listStyles()
        if (cancelled) return
        setStyles(data.styles)
        setModes(data.modes)
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '读取风格失败')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [styleRevision])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const providerList = await listProviders()
        if (cancelled) return
        setProviders(providerList)
        setProviderId((current) => (current === '' ? (providerList[0]?.id ?? '') : current))
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '读取模型失败')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return { styles, modes, providers, providerId, setProviderId, error, setError, reloadStyles }
}
