import { useState } from 'react'

import type { StyleResultView } from '../lib/api'
import { plainInline, RichText } from '../lib/inline'

function formatCost(cost: StyleResultView['cost']): string {
  if (!cost) return '未计价'
  return `¥${cost.amount.toFixed(4)}`
}

function ResultCard({ result, onAdopt }: { result: StyleResultView; onAdopt?: (() => void) | undefined }) {
  const [copied, setCopied] = useState(false)

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(plainInline(result.text))
      setCopied(true)
      setTimeout(() => setCopied(false), 1_500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="card-solid flex min-h-[300px] flex-col p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h4 className="text-[13px] font-semibold">{result.styleName}</h4>
        <span className="mono text-[10px] faint">
          {result.usage.input + result.usage.output} tok · {(result.ms / 1000).toFixed(1)}s · {formatCost(result.cost)}
        </span>
      </div>

      {result.ok ? (
        <>
          <p className="book-body flex-1 whitespace-pre-wrap text-[14px] leading-7" style={{ color: '#3a3a3c' }}>
            <RichText text={result.text} />
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button type="button" onClick={() => void copy()} className="btn btn-secondary btn-sm">
              {copied ? '已复制' : '复制'}
            </button>
            {onAdopt ? (
              <button type="button" onClick={onAdopt} className="btn btn-primary btn-sm">
                用这个风格
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <p className="flex-1 text-xs leading-6" style={{ color: '#d70015' }}>
          {result.error}
        </p>
      )}
    </div>
  )
}

export function TryOnResults({ results, onAdopt }: { results: StyleResultView[]; onAdopt?: ((id: string) => void) | undefined }) {
  return (
    <div className={`grid gap-3 ${results.length >= 3 ? 'lg:grid-cols-3' : 'sm:grid-cols-2'}`}>
      {results.map((result) => (
        <ResultCard
          key={result.styleId}
          result={result}
          onAdopt={onAdopt ? () => onAdopt(result.styleId) : undefined}
        />
      ))}
    </div>
  )
}
