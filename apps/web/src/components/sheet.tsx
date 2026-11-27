import { useEffect, type ReactNode } from 'react'

export interface SheetProps {
  open: boolean
  title: string
  hint?: string | undefined
  onClose: () => void
  /** 抽屉宽度类，默认 720；窄的用 w-[560px] */
  widthClass?: string
  children: ReactNode
}

/**
 * 右侧抽屉：书页上的「试看 / 批量改写 / 成书」都从这里出。
 * 关掉就回正文，不换页、不打断阅读。
 */
export function Sheet({ open, title, hint, onClose, widthClass = 'w-[720px]', children }: SheetProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <button
        type="button"
        aria-label="关闭抽屉"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[rgba(20,20,22,0.18)] backdrop-blur-[2px]"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`sheet-panel relative z-10 flex h-full max-w-[94vw] flex-col bg-white shadow-2xl ${widthClass}`}
      >
        <header className="flex items-start justify-between gap-4 px-6 pb-3 pt-5">
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold">{title}</h3>
            {hint ? <p className="mt-1 text-[11px] faint">{hint}</p> : null}
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm shrink-0" aria-label="关闭">
            ✕
          </button>
        </header>
        <div className="hairline flex-1 overflow-y-auto border-t px-6 py-5">{children}</div>
      </section>
    </div>
  )
}
