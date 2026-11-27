import { useEffect, useRef, useState } from 'react'

import type { StyleCardInput, StyleSourceView, StyleView } from '../lib/style-api'
import type { StyleDraftMeta } from '../lib/style-api'
import { deleteStyle, duplicateStyle, importStyle, stylePackageUrl } from '../lib/style-api'
import { Sheet } from './sheet'
import { StyleDraftPanel } from './style-draft'
import { StyleEditor } from './style-editor'

type View =
  | { kind: 'list' }
  | { kind: 'new' }
  | { kind: 'edit'; id: string }
  | { kind: 'draft' }
  | { kind: 'draftEdit'; draft: StyleCardInput; meta: StyleDraftMeta }

export interface StyleManagerProps {
  open: boolean
  onClose: () => void
  styles: StyleView[]
  /** 当前全局在用的那张 */
  styleId: string
  /** 当前这本书：用来「从这本书学」 */
  bookId: string
  bookTitle: string
  /** 顶栏正在用的模型：起草也用它 */
  providerId: string
  providerName: string
  onReload: () => void
  onUse: (id: string) => void
  onDeleted: (id: string) => void
}

const SOURCE_LABEL: Record<StyleSourceView, string> = { preset: '内置', custom: '自定义', imported: '导入' }

function draftNote(meta: StyleDraftMeta): string {
  const price = meta.cost === null ? '' : ` · ¥${meta.cost.amount.toFixed(4)}`
  const tokens = meta.usage.input + meta.usage.output
  const source =
    meta.source.kind === 'book'
      ? `读了第 ${meta.source.passages.map((passage) => passage.idx + 1).join('、')} 章` +
        `（跳过 ${meta.source.skippedFrontMatter} 篇序言/目录），共 ${meta.source.chars} 字；` +
        `样本句子平均 ${meta.source.stats.avgSentenceChars} 字、对话占 ${Math.round(meta.source.stats.dialogueShare * 100)}%`
      : '按你的描述生成'
  const warnings = meta.warnings.length === 0 ? '' : ` ⚠ ${meta.warnings.join('；')}。`
  return `AI 起草 · ${meta.provider.name}${price} · ${tokens} tokens · ${source}。${warnings}改到满意再保存，不满意可以返回重新起草。`
}

/** 分享文件读成对象；解析不了就给人话，而不是把 JSON 错误抛给用户 */
async function readPackage(file: File): Promise<unknown> {
  const text = await file.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('这个文件不是 JSON，看看是不是选错了文件')
  }
}

interface RowProps {
  style: StyleView
  active: boolean
  busy: boolean
  onEdit: () => void
  onDuplicate: () => void
  onDelete: () => void
}

function StyleRow({ style, active, busy, onEdit, onDuplicate, onDelete }: RowProps) {
  return (
    <li className="hairline flex items-center gap-3 border-t px-3 py-2.5 first:border-t-0">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-medium">{style.name}</span>
          <span className="pill">{SOURCE_LABEL[style.source]}</span>
          {active ? <span className="pill pill-blue">使用中</span> : null}
        </p>
        <p className="mt-0.5 truncate text-[11px] faint">{style.tagline}</p>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {style.editable ? (
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onEdit}>
            编辑
          </button>
        ) : null}
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onDuplicate}>
          复制
        </button>
        <a className="btn btn-ghost btn-sm" href={stylePackageUrl(style.id)} download>
          导出
        </a>
        {style.editable ? (
          <button
            type="button"
            className="btn btn-sm"
            style={{ background: 'rgba(255,59,48,0.10)', color: '#d70015' }}
            disabled={busy}
            onClick={onDelete}
          >
            删
          </button>
        ) : null}
      </div>
    </li>
  )
}

interface ListProps {
  styles: StyleView[]
  styleId: string
  busy: boolean
  error: string | null
  onNew: () => void
  onDraftStart: () => void
  onImport: () => void
  onEdit: (id: string) => void
  onDuplicate: (id: string) => void
  onDelete: (id: string) => void
}

function StyleList({ styles, styleId, busy, error, onNew, onDraftStart, onImport, onEdit, onDuplicate, onDelete }: ListProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary btn-sm" onClick={onNew}>
          + 新建
        </button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={onDraftStart}>
          AI 起草
        </button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={onImport}>
          导入 .stylecard.json
        </button>
        <span className="ml-auto mono text-[11px] faint">共 {styles.length} 张</span>
      </div>

      {error ? <p className="pill pill-red w-full justify-start px-3 py-2 text-xs">{error}</p> : null}

      {styles.length === 0 ? (
        <p className="py-10 text-center text-xs muted">读取中…</p>
      ) : (
        <ul className="card-solid overflow-hidden">
          {styles.map((style) => (
            <StyleRow
              key={style.id}
              style={style}
              active={style.id === styleId}
              busy={busy}
              onEdit={() => onEdit(style.id)}
              onDuplicate={() => onDuplicate(style.id)}
              onDelete={() => onDelete(style.id)}
            />
          ))}
        </ul>
      )}

      <p className="text-[11px] faint">
        想改内置卡：点「复制」得到一份副本再改。别人给的 `.stylecard.json` 从上面导入，重名会自动加后缀，不会覆盖你现有的卡。
      </p>
    </div>
  )
}

/** 风格卡管理：列表 + 新建/编辑共用一个抽屉，不另开页面 */
export function StyleManager(props: StyleManagerProps) {
  const [view, setView] = useState<View>({ kind: 'list' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!props.open) return
    setView({ kind: 'list' })
    setError(null)
  }, [props.open])

  const saved = (id: string): void => {
    props.onReload()
    props.onUse(id)
    setView({ kind: 'list' })
  }

  const run = async (task: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await task()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }

  const duplicate = (id: string): void => {
    void run(async () => {
      const copy = await duplicateStyle(id)
      props.onReload()
      setView({ kind: 'edit', id: copy.id })
    })
  }

  const remove = (id: string): void => {
    if (!window.confirm('删掉这张风格卡？已经改好的章节不受影响。')) return
    void run(async () => {
      await deleteStyle(id)
      props.onDeleted(id)
      props.onReload()
      setView({ kind: 'list' })
    })
  }

  const onFile = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void run(async () => {
      const imported = await importStyle(await readPackage(file))
      saved(imported.id)
    })
  }

  return (
    <Sheet open={props.open} title="风格卡" onClose={props.onClose} widthClass="w-[700px]">
      {view.kind === 'list' ? (
        <StyleList
          styles={props.styles}
          styleId={props.styleId}
          busy={busy}
          error={error}
          onNew={() => setView({ kind: 'new' })}
          onDraftStart={() => setView({ kind: 'draft' })}
          onImport={() => fileRef.current?.click()}
          onEdit={(id) => setView({ kind: 'edit', id })}
          onDuplicate={duplicate}
          onDelete={remove}
        />
      ) : view.kind === 'draft' ? (
        <StyleDraftPanel
          bookId={props.bookId}
          bookTitle={props.bookTitle}
          providerId={props.providerId}
          providerName={props.providerName}
          onCancel={() => setView({ kind: 'list' })}
          onDraft={(draft, meta) => setView({ kind: 'draftEdit', draft, meta })}
        />
      ) : (
        <StyleEditor
          key={view.kind === 'edit' ? view.id : 'draft'}
          styleId={view.kind === 'edit' ? view.id : undefined}
          initial={view.kind === 'draftEdit' ? view.draft : undefined}
          note={view.kind === 'draftEdit' ? draftNote(view.meta) : undefined}
          onCancel={() => setView({ kind: 'list' })}
          onSaved={saved}
        />
      )}

      <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={onFile} />
    </Sheet>
  )
}
