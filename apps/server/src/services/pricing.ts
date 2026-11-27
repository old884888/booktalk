import { estimateCost, SAMPLE_PRICE_TABLE } from '@booktalk/providers'
import type { CostEstimate, PriceTable, ProviderConfig } from '@booktalk/providers'

import type { ProviderFull } from '../settings/provider-store'

/** 没填价目就用示例表（只影响"估算"显示，不影响真实扣费） */
export function priceTableOf(provider: ProviderFull): PriceTable {
  if (provider.priceIn === null || provider.priceOut === null) return SAMPLE_PRICE_TABLE
  return {
    [provider.model]: { inputPerM: provider.priceIn, outputPerM: provider.priceOut, currency: 'CNY' },
  }
}

export function costOf(provider: ProviderFull, usage: { input: number; output: number }): CostEstimate | null {
  return estimateCost(priceTableOf(provider), provider.model, usage)
}

export type { ProviderConfig }
