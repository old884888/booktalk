import { useMemo, useState } from 'react'

import type { BookSelection } from '../hooks/use-book-selection'
import { useChapterSelection } from '../hooks/use-chapter-selection'
import type { RewriteJobState } from '../hooks/use-rewrite-job'
import type {
  BookRewriteSummaryView,
  ChapterStatusView,
  ChapterSummary,
  JobSnapshot,
  ModeView,
  ProviderView,
  RewriteModeId,
} from '../lib/api'
import { etaText } from '../lib/duration'
import { tuningSummary } from '../lib/tuning'
import { Segmented } from '../motion'
import { ChapterPicker } from './chapter-picker'
import { ModelPicker } from './model-picker'
import { Sheet } from './sheet'
import { StylePicker } from './tryon-controls'
import { TuningMenu } from './tuning-menu'

export interface BatchSheetProps {
  open: boolean
  onClose: () => void
  chapters: ChapterSummary[]
  statusByIdx: Map<number, ChapterStatusView>
  unrewrittenIdx: number[]
  selection: BookSelection
  task: RewriteJobState
  onNeedSettings: () => void
  onExport: () => void
}

/**
 * 按选中章节的真实字数估，不再假设“每章 3000 字”。
 * 明朝这类书平均 8500 字/章，旧算法会低估 2~3 倍。
 */
function estimateCost(
  provider: ProviderView | undefined,
  chars: number,
  count: number,
  secondPass: boolean,
): string | null {
  if (!provider) return null
  if (provider.priceIn === null || provider.priceOut === null) return `${count} 章 · 这个模型没填价目，估不了钱`
  const inputTokens = Math.ceil(chars / 1.5) + count * 900
  // 输出按 1.0 倍原文再留 15% 余量（重试/长度波动）
  const outputTokens = Math.ceil((chars / 1.5) * 1.15)
  // 二次复核会再发一次“原文 + 初稿”，粗略按 1.85 倍总账
  const factor = secondPass ? 1.85 : 1
  const amount =
    ((inputTokens / 1_000_000) * provider.priceIn + (outputTokens / 1_000_000) * provider.priceOut) * factor
  return `最多 ${count} 章 · ${chars.toLocaleString('zh-CN')} 字 · ${secondPass ? '含二次复核 · ' : ''}约 ¥${amount.toFixed(2)}`
}

function ProgressBlock({ job }: { job: JobSnapshot }) {
  return (
    <div>
      <div className="mb-1 flex justify-between mono text-[11px] faint">
        <span>{job.progress}%</span>
        <span>{etaText(job.startedAt, job.progress) ?? job.error ?? '运行中'}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'rgba(120,120,128,0.18)' }}>
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{ width: `${job.progress}%`, background: 'linear-gradient(90deg,#0a84ff,#0071e3)' }}
        />
      </div>
    </div>
  )
}

function SummaryLine({ summary }: { summary: BookRewriteSummaryView }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mono text-[11px] faint">
      <span>
        完成 {summary.done}
        {summary.needsReview > 0 || summary.reviewed > 0
          ? `（${[summary.needsReview > 0 ? `待复核 ${summary.needsReview}` : '', summary.reviewed > 0 ? `已复核 ${summary.reviewed}` : ''].filter(Boolean).join(' · ')}）`
          : ''}{' '}
        / 共 {summary.total}
      </span>
      {summary.failed > 0 ? <span style={{ color: '#d70015' }}>失败 {summary.failed}</span> : null}
      {summary.pending > 0 ? <span>未改 {summary.pending}</span> : null}
      {summary.cost > 0 ? <span>已花 ¥{summary.cost.toFixed(4)}</span> : null}
      {summary.outputChars > 0 ? <span>{summary.outputChars} 字</span> : null}
    </div>
  )
}

interface ControlsProps {
  modes: ModeView[]
  mode: RewriteModeId
  onMode: (mode: RewriteModeId) => void
  providers: ProviderView[]
  providerId: string
  onProvider: (id: string) => void
  running: boolean
  progress: number
  label: string
  force: boolean
  onForce: (value: boolean) => void
  estimateLine: string | null
  onStart: () => void
  onCancel: () => void
  onNeedSettings: () => void
}

function BatchControls(props: ControlsProps) {
  return (
    <div className="toolbar">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <span className="field-label">档位</span>
          <Segmented
            ariaLabel="档位"
            items={props.modes.map((item) => ({ id: item.id, label: item.short, title: item.label }))}
            value={props.mode}
            onChange={props.onMode}
          />
        </div>

        <div>
          <span className="field-label">模型</span>
          <ModelPicker
            providers={props.providers}
            value={props.providerId}
            onChange={props.onProvider}
            widthClass="w-[180px]"
            onNeedSettings={props.onNeedSettings}
          />
        </div>

        <button
          type="button"
          disabled={props.running || props.providers.length === 0}
          onClick={props.onStart}
          className="btn btn-primary"
        >
          {props.running ? `正在跑… ${props.progress}%` : props.label}
        </button>

        {props.running ? (
          <button type="button" onClick={props.onCancel} className="btn btn-secondary">
            取消
          </button>
        ) : null}

        {props.providers.length === 0 ? (
          <button type="button" onClick={props.onNeedSettings} className="btn btn-ghost">
            先去配置模型
          </button>
        ) : null}

        <label className="flex items-center gap-1.5 text-[11px] muted" title="已经改过的章节也重新跑，会重新扣费">
          <input type="checkbox" checked={props.force} disabled={props.running} onChange={(event) => props.onForce(event.target.checked)} />
          已改过的也重做
        </label>

        {props.estimateLine ? <span className="ml-auto mono text-[11px] faint">{props.estimateLine}</span> : null}
      </div>
    </div>
  )
}

function FinishedBanner({
  status,
  failed,
  onExport,
}: {
  status: JobSnapshot['status'] | undefined
  failed: number
  onExport: () => void
}) {
  const warning = status === 'cancelled' || status === 'failed' || failed > 0
  const text =
    status === 'cancelled'
      ? '已取消，改好的章节都留着'
      : status === 'failed'
        ? '这一批没跑完，看看上面的错误'
        : failed > 0
          ? `跑完了，但有 ${failed} 章失败，可以只选这些章重跑`
          : '这一批跑完了，可以出书了'

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
      style={{ background: warning ? 'rgba(255,159,10,0.12)' : 'rgba(52,199,89,0.10)' }}
    >
      <span>{text}</span>
      <button type="button" className="btn btn-primary btn-sm" onClick={onExport}>
        去成书
      </button>
    </div>
  )
}

export function BatchSheet(props: BatchSheetProps) {
  const { selection, task } = props
  const { styleId, setStyleId, mode, setMode, providerId, setProviderId, styles, modes, providers } = selection
  const picked = useChapterSelection(props.chapters.length)
  const [force, setForce] = useState(false)

  const provider = providers.find((item) => item.id === providerId) ?? providers[0]
  const targetCount = picked.count > 0 ? picked.count : props.chapters.length
  const selectedChapters = useMemo(() => {
    if (picked.idxs.length === 0) return props.chapters
    const wanted = new Set(picked.idxs)
    return props.chapters.filter((chapter) => wanted.has(chapter.idx))
  }, [props.chapters, picked.idxs])
  const targetChars = useMemo(
    () => selectedChapters.reduce((sum, chapter) => sum + chapter.charCount, 0),
    [selectedChapters],
  )
  const estimateLine = useMemo(
    () => estimateCost(provider, targetChars, targetCount, selection.tuning.secondPass),
    [provider, targetChars, targetCount, selection.tuning.secondPass],
  )
  const label = picked.count === 0 ? `改写整本 ${targetCount} 章` : `改写选中的 ${picked.count} 章`
  const finished = task.job !== null && !task.running

  return (
    <Sheet
      open={props.open}
      title="批量改写"
      hint="勾几章改几章；不勾就是整本，已经改好的会自动跳过。关掉这个抽屉，任务也会继续跑。"
      onClose={props.onClose}
      widthClass="w-[780px]"
    >
      <div className="space-y-5">
        <ChapterPicker
          chapters={props.chapters}
          statusByIdx={props.statusByIdx}
          unrewrittenIdx={props.unrewrittenIdx}
          selection={picked}
        />

        <div>
          <p className="field-label">风格（只能选一种）</p>
          <StylePicker styles={styles} selected={[styleId]} onToggle={setStyleId} multi={false} />
        </div>

        <div>
          <p className="field-label">高级设置（整批共用）</p>
          <div className="flex flex-wrap items-center gap-2">
            <TuningMenu
              inline
              label="高级设置"
              tuning={selection.tuning}
              onChange={selection.setTuning}
              onReset={selection.resetTuning}
            />
            <span className="text-[11px] faint">{tuningSummary(selection.tuning) || '默认档位，不额外加约束'}</span>
          </div>
        </div>

        <BatchControls
          modes={modes}
          mode={mode}
          onMode={setMode}
          providers={providers}
          providerId={providerId}
          onProvider={setProviderId}
          running={task.running}
          progress={task.job?.progress ?? 0}
          label={label}
          force={force}
          onForce={setForce}
          estimateLine={estimateLine}
          onStart={() => void task.start(picked.count > 0 ? { force, chapters: picked.idxs } : { force })}
          onCancel={task.cancel}
          onNeedSettings={props.onNeedSettings}
        />

        {task.running && task.job ? <ProgressBlock job={task.job} /> : null}
        {task.summary ? <SummaryLine summary={task.summary} /> : null}
        {task.error ?? selection.error ? (
          <p className="pill pill-red w-full justify-start px-3 py-2 text-xs">{task.error ?? selection.error}</p>
        ) : null}

        {finished ? (
          <FinishedBanner
            status={task.job?.status}
            failed={task.summary?.failed ?? 0}
            onExport={props.onExport}
          />
        ) : null}
      </div>
    </Sheet>
  )
}
