import { useRef, useState } from 'react'

export interface UploadDropzoneProps {
  importing: boolean
  onFile: (file: File) => void
}

export function UploadDropzone({ importing, onFile }: UploadDropzoneProps) {
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        const file = event.dataTransfer.files[0]
        if (file) onFile(file)
      }}
      className={`card flex flex-col items-center justify-center gap-3 px-6 py-12 text-center transition ${
        dragging ? 'ring-2 ring-[rgba(0,113,227,0.35)]' : ''
      }`}
      style={dragging ? { background: 'rgba(0,113,227,0.06)' } : undefined}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[rgba(0,113,227,0.10)] text-[22px] text-[#0071e3]">
        ↑
      </div>
      <p className="text-[15px] font-medium">
        {importing ? '正在解析…' : '把 TXT 或 EPUB 拖到这里'}
        {importing ? null : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="btn btn-ghost ml-1"
            style={{ padding: '2px 6px' }}
          >
            或点这里选文件
          </button>
        )}
      </p>
      <p className="text-xs faint">支持 TXT / EPUB。MOBI、AZW3、带 DRM 的书不支持，PDF 还没做。</p>
      <input
        ref={inputRef}
        type="file"
        accept=".txt,.epub,text/plain,application/epub+zip"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) onFile(file)
          event.target.value = ''
        }}
      />
    </div>
  )
}
