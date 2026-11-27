import { useEffect, useState } from 'react'

import type { StyleCardInput } from '../lib/style-api'
import { createStyle, getStyleDetail, updateStyle } from '../lib/style-api'

export interface StyleEditorProps {
  /** 传 id = 编辑，不传 = 新建 */
  styleId?: string | undefined
  /** AI 起草结果：直接预填，不再拉接口 */
  initial?: StyleCardInput | undefined
  /** 预填时顶部的提示，比如「AI 起草，确认后再保存」 */
  note?: string | undefined
  onCancel: () => void
  onSaved: (styleId: string) => void
}

/** 表单里多行文本按行拆成数组：一行一条，不玩花活 */
interface Draft {
  name: string
  tagline: string
  description: string
  voice: string
  diction: string
  techniques: string
  avoid: string
  samples: string
  recommendedMode: string
}

const EMPTY: Draft = {
  name: '',
  tagline: '',
  description: '',
  voice: '',
  diction: '',
  techniques: '',
  avoid: '',
  samples: '',
  recommendedMode: 'L2',
}

type DraftKey = keyof Draft

function toDraft(card: StyleCardInput): Draft {
  return {
    name: card.name,
    tagline: card.tagline,
    description: card.description,
    voice: card.voice,
    diction: card.diction,
    techniques: card.techniques.join('\n'),
    avoid: card.avoid.join('\n'),
    samples: card.samples.join('\n'),
    recommendedMode: card.recommendedMode,
  }
}

function lines(value: string): string[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

function toInput(draft: Draft): StyleCardInput {
  return {
    name: draft.name.trim(),
    tagline: draft.tagline.trim(),
    description: draft.description.trim(),
    voice: draft.voice.trim(),
    diction: draft.diction.trim(),
    techniques: lines(draft.techniques),
    avoid: lines(draft.avoid),
    samples: lines(draft.samples),
    recommendedMode: draft.recommendedMode === 'L1' || draft.recommendedMode === 'L3' ? draft.recommendedMode : 'L2',
  }
}

interface FieldsProps {
  draft: Draft
  set: (key: DraftKey, value: string) => void
}

function BasicFields({ draft, set }: FieldsProps) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
        <label className="text-xs">
          <span className="field-label">名称</span>
          <input
            className="field"
            maxLength={30}
            value={draft.name}
            placeholder="比如：江湖说书"
            onChange={(event) => set('name', event.target.value)}
          />
        </label>
        <label className="text-xs">
          <span className="field-label">推荐档位</span>
          <select className="field" value={draft.recommendedMode} onChange={(event) => set('recommendedMode', event.target.value)}>
            <option value="L1">L1 润色</option>
            <option value="L2">L2 改写</option>
            <option value="L3">L3 重述</option>
            <option value="R1">R1 重写（整章）</option>
            <option value="R2">R2 重构（整章，可倒叙）</option>
          </select>
        </label>
      </div>

      <label className="block text-xs">
        <span className="field-label">一句话（卡片副标题）</span>
        <input
          className="field"
          maxLength={60}
          value={draft.tagline}
          placeholder="章回体、口语、有现场感"
          onChange={(event) => set('tagline', event.target.value)}
        />
      </label>

      <label className="block text-xs">
        <span className="field-label">说明（给用户看的两三句）</span>
        <textarea
          className="field"
          rows={2}
          maxLength={400}
          value={draft.description}
          placeholder="像茶馆里说书，句子短，有停顿，讲人话。"
          onChange={(event) => set('description', event.target.value)}
        />
      </label>
    </div>
  )
}

function RecipeFields({ draft, set }: FieldsProps) {
  return (
    <div className="card-solid space-y-3 p-4">
      <p className="text-[12px] font-medium muted">配方（会拼进提示词，写得越具体越像）</p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs">
          <span className="field-label">声腔 · 谁在讲</span>
          <textarea
            className="field"
            rows={3}
            maxLength={400}
            value={draft.voice}
            placeholder="说书人；面对一群熟人；允许插话和停顿"
            onChange={(event) => set('voice', event.target.value)}
          />
        </label>
        <label className="block text-xs">
          <span className="field-label">用词与句法</span>
          <textarea
            className="field"
            rows={3}
            maxLength={400}
            value={draft.diction}
            placeholder="短句为主；少用成语；动词密"
            onChange={(event) => set('diction', event.target.value)}
          />
        </label>
      </div>

      <label className="block text-xs">
        <span className="field-label">手法（一行一条，1–12 条）</span>
        <textarea
          className="field"
          rows={4}
          value={draft.techniques}
          placeholder={'先给结果再交代来路\n关键处停下来解释一句\n每段只推进一件事'}
          onChange={(event) => set('techniques', event.target.value)}
        />
      </label>

      <label className="block text-xs">
        <span className="field-label">禁用腔调（一行一条，可空，最多 12 条）</span>
        <textarea
          className="field"
          rows={3}
          value={draft.avoid}
          placeholder={'不要排比升华\n不要“在这个时代”式开场'}
          onChange={(event) => set('avoid', event.target.value)}
        />
      </label>

      <label className="block text-xs">
        <span className="field-label">文风样例（一行一段，1–8 条）</span>
        <textarea
          className="field"
          rows={4}
          value={draft.samples}
          placeholder="话说那年初五，柳溪镇上的人还没散。"
          onChange={(event) => set('samples', event.target.value)}
        />
      </label>

      <p className="text-[11px] faint">提示词里不写作者名，只写「怎么写」，这样分享出去也不会变成模仿某个人。</p>
    </div>
  )
}

/** 新建 / 编辑一张风格卡：基本信息和配方分两块，长表单不吓人 */
export function StyleEditor({ styleId, initial, note, onCancel, onSaved }: StyleEditorProps) {
  const [draft, setDraft] = useState<Draft>(() => (initial === undefined ? EMPTY : toDraft(initial)))
  const [loading, setLoading] = useState(styleId !== undefined && initial === undefined)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (styleId === undefined || initial !== undefined) return
    let cancelled = false
    void (async () => {
      try {
        const data = await getStyleDetail(styleId)
        if (!cancelled) setDraft(toDraft(data.style))
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '读取风格卡失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [styleId, initial])

  const set = (key: DraftKey, value: string): void => {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      const input = toInput(draft)
      const saved = styleId === undefined ? await createStyle(input) : await updateStyle(styleId, input)
      onSaved(saved.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className="py-12 text-center text-xs muted">读取中…</p>

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          ← 返回
        </button>
        <p className="text-[13px] font-medium">{styleId === undefined ? (initial === undefined ? '新建风格卡' : 'AI 起草的草稿') : '编辑风格卡'}</p>
      </div>

      {note ? <p className="pill pill-blue w-full justify-start px-3 py-2 text-xs">{note}</p> : null}

      <BasicFields draft={draft} set={set} />
      <RecipeFields draft={draft} set={set} />

      {error ? <p className="pill pill-red w-full justify-start px-3 py-2 text-xs">{error}</p> : null}

      {/* 长表单滚到哪都能保存：按钮贴着抽屉底 */}
      <div className="hairline sticky bottom-0 -mx-6 -mb-5 flex items-center gap-2 border-t bg-white px-6 py-3">
        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
          {saving ? '保存中…' : '保存'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          取消
        </button>
        <span className="ml-auto text-[11px] faint">保存后直接用这张卡</span>
      </div>
    </div>
  )
}
