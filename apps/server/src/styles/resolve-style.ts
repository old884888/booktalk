import { findStyle } from '@booktalk/core'
import type { StyleCard } from '@booktalk/core'

/** 服务层只依赖这个接口：内置卡、自定义卡、以后从别处来的卡都能塞进来 */
export interface StyleResolver {
  get: (id: string) => StyleCard | null
}

/** 没传仓库时的兜底：只认内置卡 */
export const PRESET_RESOLVER: StyleResolver = { get: (id: string) => findStyle(id) ?? null }

export function resolveStyle(styles: StyleResolver | undefined, id: string): StyleCard | null {
  return (styles ?? PRESET_RESOLVER).get(id)
}
