import { useEffect, useState } from 'react'

import { createProvider, fetchModels, updateProvider } from '../lib/api'
import type { ProviderView, ThinkingModeId } from '../lib/api'

interface FormState {
  name: string
  baseUrl: string
  model: string
  apiKey: string
  priceIn: string
  priceOut: string
  thinking: ThinkingModeId
}

const EMPTY_FORM: FormState = {
  name: '',
  baseUrl: '',
  model: '',
  apiKey: '',
  priceIn: '',
  priceOut: '',
  thinking: 'auto',
}

const THINKING_OPTIONS: Array<{ id: ThinkingModeId; label: string }> = [
  { id: 'auto', label: '跟随模型默认' },
  { id: 'off', label: '关闭思考（最快最省，推荐用于改写）' },
  { id: 'low', label: '低强度思考' },
  { id: 'medium', label: '中强度思考' },
  { id: 'high', label: '高强度思考' },
]

function toNumber(value: string): number | null {
  if (value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

function useProviderForm(editing: ProviderView | null, onSaved: (message: string) => void, onCancel: () => void) {
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [models, setModels] = useState<string[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [modelError, setModelError] = useState<string | null>(null)

  useEffect(() => {
    setForm(
      editing
        ? {
            name: editing.name,
            baseUrl: editing.baseUrl,
            model: editing.model,
            apiKey: '',
            priceIn: editing.priceIn === null ? '' : String(editing.priceIn),
            priceOut: editing.priceOut === null ? '' : String(editing.priceOut),
            thinking: editing.thinking,
          }
        : EMPTY_FORM,
    )
  }, [editing])

  const update = (key: keyof FormState, value: string): void =>
    setForm((prev) => ({ ...prev, [key]: value }) as FormState)

  const loadModels = async (): Promise<void> => {
    setLoadingModels(true)
    setModelError(null)
    try {
      const input: { baseUrl: string; apiKey?: string; providerId?: string } = { baseUrl: form.baseUrl }
      if (form.apiKey.trim() !== '') input.apiKey = form.apiKey.trim()
      if (editing) input.providerId = editing.id
      const list = await fetchModels(input)
      setModels(list)
      if (list.length === 0) setModelError('端点没返回模型列表，请手动填写')
    } catch (cause) {
      setModelError(cause instanceof Error ? cause.message : '拉取失败')
    } finally {
      setLoadingModels(false)
    }
  }

  const submit = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      const input = {
        name: form.name,
        baseUrl: form.baseUrl,
        model: form.model,
        ...(form.apiKey.trim() === '' ? {} : { apiKey: form.apiKey.trim() }),
        priceIn: toNumber(form.priceIn),
        priceOut: toNumber(form.priceOut),
        thinking: form.thinking,
      }
      if (editing) await updateProvider(editing.id, input)
      else await createProvider(input)
      onSaved(editing ? '已更新' : '已添加')
      setForm(EMPTY_FORM)
      onCancel()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return { form, update, saving, error, models, loadingModels, modelError, loadModels, submit }
}

function ModelField({
  value,
  onChange,
  onFetch,
  loading,
  models,
  error,
}: {
  value: string
  onChange: (value: string) => void
  onFetch: () => void
  loading: boolean
  models: string[]
  error: string | null
}) {
  return (
    <label className="block">
      <span className="field-label flex items-center justify-between">
        模型名
        <button type="button" onClick={onFetch} disabled={loading} className="btn btn-ghost btn-sm" style={{ padding: '0 6px' }}>
          {loading ? '拉取中…' : '拉取可用模型'}
        </button>
      </span>
      <input className="field" value={value} onChange={(event) => onChange(event.target.value)} placeholder="deepseek-chat" />
      {models.length > 0 ? (
        <span className="mt-1.5 flex flex-wrap gap-1">
          {models.slice(0, 10).map((model) => (
            <button key={model} type="button" onClick={() => onChange(model)} className="pill pill-blue mono">
              {model}
            </button>
          ))}
        </span>
      ) : null}
      {error ? (
        <span className="mt-1 block text-[11px]" style={{ color: '#d70015' }}>
          {error}
        </span>
      ) : null}
    </label>
  )
}

function ThinkingField({ value, onChange }: { value: ThinkingModeId; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="field-label">思考模式</span>
      <select className="field" value={value} onChange={(event) => onChange(event.target.value)}>
        {THINKING_OPTIONS.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-[11px] faint">
        改写不需要深度思考：开着它只会更慢更贵，还容易改走样。厂商不认这些参数时会自动降级。
      </span>
    </label>
  )
}

export interface ProviderFormProps {
  editing: ProviderView | null
  onSaved: (message: string) => void
  onCancel: () => void
}

/** 新建 / 编辑端点：只在弹窗里出现，避免把设置页撑长 */
export function ProviderForm({ editing, onSaved, onCancel }: ProviderFormProps) {
  const form = useProviderForm(editing, onSaved, onCancel)

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="field-label">名称</span>
          <input className="field" value={form.form.name} onChange={(e) => form.update('name', e.target.value)} placeholder="例如：DeepSeek" />
        </label>
        <ModelField
          value={form.form.model}
          onChange={(value) => form.update('model', value)}
          onFetch={() => void form.loadModels()}
          loading={form.loadingModels}
          models={form.models}
          error={form.modelError}
        />
      </div>

      <label className="block">
        <span className="field-label">接口地址（OpenAI 兼容，需带版本路径）</span>
        <input
          className="field"
          value={form.form.baseUrl}
          onChange={(e) => form.update('baseUrl', e.target.value)}
          placeholder="https://api.deepseek.com/v1"
        />
      </label>

      <label className="block">
        <span className="field-label">API Key {editing ? '（留空表示不修改）' : ''}</span>
        <input
          className="field"
          type="password"
          value={form.form.apiKey}
          onChange={(e) => form.update('apiKey', e.target.value)}
          placeholder="sk-..."
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="field-label">输入价（元/百万 token，可空）</span>
          <input className="field" value={form.form.priceIn} onChange={(e) => form.update('priceIn', e.target.value)} placeholder="1" />
        </label>
        <label className="block">
          <span className="field-label">输出价（元/百万 token，可空）</span>
          <input className="field" value={form.form.priceOut} onChange={(e) => form.update('priceOut', e.target.value)} placeholder="8" />
        </label>
      </div>

      <ThinkingField value={form.form.thinking} onChange={(value) => form.update('thinking', value)} />

      {form.error ? (
        <p className="text-xs" style={{ color: '#d70015' }}>
          {form.error}
        </p>
      ) : null}

      <div className="flex gap-2">
        <button type="button" disabled={form.saving} onClick={() => void form.submit()} className="btn btn-primary">
          {form.saving ? '保存中…' : editing ? '保存修改' : '添加'}
        </button>
        <button type="button" onClick={onCancel} className="btn btn-secondary">
          取消
        </button>
      </div>
    </div>
  )
}
