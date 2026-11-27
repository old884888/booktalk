import { useState } from 'react'

import type { RewriteTuning } from '../lib/tuning'
import { isNeutralTuning, LEVEL_OPTIONS } from '../lib/tuning'
import { BloomSurface, Segmented } from '../motion'

export interface TuningMenuProps {
  tuning: RewriteTuning
  onChange: (tuning: RewriteTuning) => void
  onReset: () => void
  /** 按钮文案，默认「高级」 */
  label?: string
  /** true = 面板在文档流里展开（批量抽屉用），false = 浮层（顶栏用） */
  inline?: boolean
}

function LevelRow({
  label,
  hint,
  options,
  value,
  onChange,
}: {
  label: string
  hint: string
  options: readonly { id: string; label: string }[]
  value: string
  onChange: (id: string) => void
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] muted">{label}</span>
        <span className="text-[10px] faint">{hint}</span>
      </div>
      <Segmented
        className="mt-1"
        stretch
        ariaLabel={label}
        items={options.map((option) => ({ id: option.id, label: option.label }))}
        value={value}
        onChange={onChange}
      />
    </div>
  )
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex items-start gap-2 text-[11px] muted">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {label}
        <span className="block faint">{hint}</span>
      </span>
    </label>
  )
}

function TuningFields({
  tuning,
  onChange,
  onReset,
}: {
  tuning: RewriteTuning
  onChange: (tuning: RewriteTuning) => void
  onReset: () => void
}) {
  const custom = !isNeutralTuning(tuning)
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <p className="text-[12px] font-medium">改写强度</p>
        <span className="mono text-[10px] faint">{custom ? '已调整' : '默认'}</span>
      </div>

      <LevelRow
        label="风格强度"
        hint="越高越像这张卡"
        options={LEVEL_OPTIONS.styleStrength}
        value={tuning.styleStrength}
        onChange={(id) => onChange({ ...tuning, styleStrength: id as RewriteTuning['styleStrength'] })}
      />
      <LevelRow
        label="口语化"
        hint="左书面 · 右像说话"
        options={LEVEL_OPTIONS.colloquial}
        value={tuning.colloquial}
        onChange={(id) => onChange({ ...tuning, colloquial: id as RewriteTuning['colloquial'] })}
      />
      <LevelRow
        label="细节密度"
        hint="左概括 · 右保留细节"
        options={LEVEL_OPTIONS.detail}
        value={tuning.detail}
        onChange={(id) => onChange({ ...tuning, detail: id as RewriteTuning['detail'] })}
      />
      <LevelRow
        label="温度"
        hint="低更稳 · 高更活"
        options={LEVEL_OPTIONS.temperature}
        value={tuning.temperature}
        onChange={(id) => onChange({ ...tuning, temperature: id as RewriteTuning['temperature'] })}
      />

      <ToggleRow
        label="术语锁定"
        hint="专有名词、术语、数字原样保留，宁可不顺也不换词"
        checked={tuning.lockTerms}
        onChange={(checked) => onChange({ ...tuning, lockTerms: checked })}
      />
      <ToggleRow
        label="AI 二次复核"
        hint="初稿生成后再对照原文检查：纠正漏改和信息错误，把文风再收紧。每章多一次模型调用"
        checked={tuning.secondPass}
        onChange={(checked) => onChange({ ...tuning, secondPass: checked })}
      />

      <div className="hairline flex items-center justify-between border-t pt-2 text-[11px]">
        <span className="faint">只影响之后的改写</span>
        <button type="button" className="btn btn-ghost btn-sm" disabled={!custom} onClick={onReset}>
          恢复默认
        </button>
      </div>
    </div>
  )
}

/** 顶栏用的浮层菜单：点空白处收起。面板从触发器左下角长出来，收起压回去 */
function PopupPanel({
  open,
  tuning,
  onChange,
  onReset,
  onClose,
}: {
  open: boolean
  tuning: RewriteTuning
  onChange: (tuning: RewriteTuning) => void
  onReset: () => void
  onClose: () => void
}) {
  return (
    <>
      {open ? (
        <button type="button" aria-label="收起高级设置" onClick={onClose} className="fixed inset-0 z-20 cursor-default" />
      ) : null}
      <BloomSurface
        open={open}
        className="absolute left-0 top-full z-30 mt-2 w-[330px] rounded-2xl border border-[var(--line)] bg-white p-4 shadow-xl"
      >
        <TuningFields tuning={tuning} onChange={onChange} onReset={onReset} />
      </BloomSurface>
    </>
  )
}

/** 「高级」：改写强度四组档位 + 术语锁定 + AI 二次复核。只影响之后的改写 */
export function TuningMenu({ tuning, onChange, onReset, label = '高级', inline = false }: TuningMenuProps) {
  const [open, setOpen] = useState(false)
  const custom = !isNeutralTuning(tuning)
  const trigger = (
    <button
      type="button"
      aria-expanded={open}
      aria-label="改写强度与高级设置"
      onClick={() => setOpen((value) => !value)}
      className="btn btn-secondary btn-sm"
    >
      {label}
      {custom ? <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[#0071e3]" /> : null}
      <span className="faint bloom-caret" aria-hidden>
        ▾
      </span>
    </button>
  )

  if (inline) {
    return (
      <div>
        {trigger}
        {open ? (
          <div className="mt-2 w-full rounded-2xl border border-[var(--line)] bg-white p-4">
            <TuningFields tuning={tuning} onChange={onChange} onReset={onReset} />
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="relative">
      {trigger}
      <PopupPanel
        open={open}
        tuning={tuning}
        onChange={onChange}
        onReset={onReset}
        onClose={() => setOpen(false)}
      />
    </div>
  )
}
