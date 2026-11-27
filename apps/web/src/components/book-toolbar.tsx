import type { BookSelection } from '../hooks/use-book-selection'
import type { RewriteModeId, RewriteStatusView } from '../lib/api'
import type { ModeUsageView } from '../lib/rewrite-modes-api'
import { Segmented } from '../motion'
import type { SegmentedItem } from '../motion'
import { ModelPicker } from './model-picker'
import { StyleMenu } from './style-menu'
import { TuningMenu } from './tuning-menu'

export interface BookToolbarProps {
  selection: BookSelection
  /** 每个风格改过本书的章数；没有标签的风格不在表里 */
  styleUsage: Record<string, number>
  /** 当前章 + 当前风格下，各档位已有结果的圆点 */
  modeUsage: Record<string, ModeUsageView>
  /** 当前风格 + 档位下已经改好的章数 */
  rewritten: number
  total: number
  running: boolean
  progress: number
  onTrial: () => void
  onBatch: () => void
  onExport: () => void
  onManageStyles: () => void
  /** 没配模型时，模型列表里的「打开模型设置」走这里 */
  onNeedSettings: () => void
}

const DOT_COLOR: Record<RewriteStatusView, string> = {
  ok: '#248a3d',
  needs_review: '#b25e00',
  failed: '#d70015',
}

const DOT_LABEL: Record<RewriteStatusView, string> = {
  ok: '已改写，通过校验',
  needs_review: '已改写，待复核',
  failed: '改写失败',
}

/** 书页顶栏：全局单选的一套设置 + 三个动作（试看 / 批量改写 / 成书） */
export function BookToolbar(props: BookToolbarProps) {
  const { styles, styleId, setStyleId, modes, mode, setMode, providers, providerId, setProviderId } = props.selection

  // 档位格子上的小圆点：这一档在这本书的当前章已经改过
  const modeItems: SegmentedItem<RewriteModeId>[] = modes.map((item) => {
    const usage = props.modeUsage[item.id]
    const dot = usage ? (usage.reviewed ? '#0071e3' : DOT_COLOR[usage.status]) : null
    const title = usage ? `${item.label}（${usage.reviewed ? '已复核' : DOT_LABEL[usage.status]}）` : item.label
    return {
      id: item.id,
      title,
      label: (
        <>
          {item.short}
          {dot ? (
            <span
              aria-hidden
              className="absolute right-1 top-1 h-[6px] w-[6px] rounded-full"
              style={{ background: dot }}
            />
          ) : null}
        </>
      ),
    }
  })

  return (
    <div className="card relative z-30 mb-5 flex flex-wrap items-center gap-2 px-3 py-2.5">
      <StyleMenu
        styles={styles}
        styleId={styleId}
        styleUsage={props.styleUsage}
        onPick={setStyleId}
        onManage={props.onManageStyles}
      />

      <Segmented ariaLabel="改写档位" items={modeItems} value={mode} onChange={setMode} />

      <ModelPicker
        providers={providers}
        value={providerId}
        onChange={setProviderId}
        onNeedSettings={props.onNeedSettings}
      />

      <TuningMenu tuning={props.selection.tuning} onChange={props.selection.setTuning} onReset={props.selection.resetTuning} />

      <span className="mono text-[11px] faint">
        已改 {props.rewritten} / {props.total} 章
      </span>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <button type="button" onClick={props.onTrial} className="btn btn-secondary btn-sm">
          试看
        </button>
        <button
          type="button"
          onClick={props.onBatch}
          className="btn btn-secondary btn-sm"
          style={props.running ? { background: 'rgba(0,113,227,0.14)', color: '#0062c4' } : undefined}
        >
          {props.running ? `改写中 ${props.progress}%` : '批量改写'}
        </button>
        <button type="button" onClick={props.onExport} className="btn btn-primary btn-sm">
          成书
        </button>
      </div>
    </div>
  )
}
