import { useCallback, useEffect, useState } from 'react'

import { deleteProvider, listProviders, testProvider } from '../lib/api'
import type { ProviderView, ThinkingModeId } from '../lib/api'
import { ProviderForm } from '../components/provider-form'

const THINKING_BADGE: Record<Exclude<ThinkingModeId, 'auto'>, string> = {
  off: '关闭',
  low: '低',
  medium: '中',
  high: '高',
}

function useProviders() {
  const [providers, setProviders] = useState<ProviderView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setProviders(await listProviders())
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '读取配置失败')
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return { providers, error, notice, setError, setNotice, refresh }
}

function ProviderRow({
  provider,
  testing,
  onTest,
  onEdit,
  onDelete,
}: {
  provider: ProviderView
  testing: boolean
  onTest: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div className="min-w-0">
        <p className="text-[14px] font-medium">
          {provider.name}
          <span className="mono ml-2 text-[11px] muted">{provider.model}</span>
          {provider.thinking !== 'auto' ? (
            <span className="pill ml-2">思考：{THINKING_BADGE[provider.thinking]}</span>
          ) : null}
        </p>
        <p className="mt-0.5 truncate mono text-[11px] faint">
          {provider.baseUrl} {provider.hasKey ? `· ${provider.keyHint}` : '· 无 Key'}
        </p>
      </div>
      <div className="flex shrink-0 gap-1.5">
        <button type="button" disabled={testing} onClick={onTest} className="btn btn-secondary btn-sm">
          {testing ? '测试中…' : '测试连接'}
        </button>
        <button type="button" onClick={onEdit} className="btn btn-secondary btn-sm">
          编辑
        </button>
        <button type="button" onClick={onDelete} className="btn btn-danger btn-sm">
          删除
        </button>
      </div>
    </div>
  )
}

/** 新建 / 编辑端点放在弹窗里：设置页只留列表，不再被一张长表单撑到底 */
function ProviderDialog({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean
  editing: ProviderView | null
  onClose: () => void
  onSaved: (message: string) => void
}) {
  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-6"
      style={{ background: 'rgba(0,0,0,0.18)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
    >
      <div
        className="card-solid my-6 w-full max-w-2xl space-y-4 p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div>
            <h3 className="text-[16px] font-semibold">{editing ? `编辑「${editing.name}」` : '添加一个端点'}</h3>
            <p className="mt-0.5 text-[11px] faint">Key 只存在本机；留空表示不修改已保存的 Key。</p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm ml-auto" onClick={onClose}>
            关闭
          </button>
        </div>
        <ProviderForm editing={editing} onSaved={onSaved} onCancel={onClose} />
      </div>
    </div>
  )
}

export function SettingsPage({ onBack }: { onBack: () => void }) {
  const state = useProviders()
  const [editing, setEditing] = useState<ProviderView | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [testing, setTesting] = useState<string | null>(null)

  const openForm = (provider: ProviderView | null): void => {
    setEditing(provider)
    setFormOpen(true)
  }

  const closeForm = (): void => {
    setFormOpen(false)
    setEditing(null)
  }

  const runTest = async (id: string): Promise<void> => {
    setTesting(id)
    try {
      const result = await testProvider(id)
      state.setNotice(`连通成功（${result.ms}ms）：${result.sample}`)
      state.setError(null)
    } catch (cause) {
      state.setError(cause instanceof Error ? cause.message : '连接失败')
    } finally {
      setTesting(null)
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <button type="button" onClick={onBack} className="btn btn-ghost mb-2" style={{ padding: '2px 0' }}>
          ← 书架
        </button>
        <h2 className="text-[22px] font-semibold tracking-tight">模型接口</h2>
        <p className="mt-1 text-xs muted">
          任何 OpenAI 兼容端点都行。Key 只存在本机（AES-GCM 加密），不会上传，也不会出现在导出文件里。
        </p>
      </div>

      {state.error ? <p className="pill pill-red w-full justify-start px-3 py-2 text-xs">{state.error}</p> : null}
      {state.notice ? (
        <p className="pill pill-green w-full justify-start px-3 py-2 text-xs">{state.notice}</p>
      ) : null}

      <div className="flex items-center justify-between">
        <p className="text-[13px] font-semibold">已配置的端点</p>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => openForm(null)}>
          + 添加端点
        </button>
      </div>

      <div className="space-y-3">
        {state.providers === null ? (
          <p className="py-6 text-center text-sm muted">读取中…</p>
        ) : state.providers.length === 0 ? (
          <p className="py-6 text-center text-sm muted">还没有配置。点右上角「添加端点」就能用了。</p>
        ) : (
          state.providers.map((provider) => (
            <ProviderRow
              key={provider.id}
              provider={provider}
              testing={testing === provider.id}
              onTest={() => void runTest(provider.id)}
              onEdit={() => openForm(provider)}
              onDelete={() => {
                if (!window.confirm(`删掉「${provider.name}」？`)) return
                void deleteProvider(provider.id).then(() => state.refresh())
              }}
            />
          ))
        )}
      </div>

      <ProviderDialog
        open={formOpen}
        editing={editing}
        onClose={closeForm}
        onSaved={(message) => {
          state.setNotice(message)
          void state.refresh()
        }}
      />
    </div>
  )
}
