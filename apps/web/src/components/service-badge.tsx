import { useEffect, useState } from 'react'

import { fetchHealth } from '../lib/api'

/** 底栏的服务指示：确认前后端与数据库都在线，不用打开控制台 */
export function ServiceBadge() {
  const [online, setOnline] = useState<boolean | null>(null)
  const [books, setBooks] = useState(0)

  useEffect(() => {
    let cancelled = false
    const tick = async (): Promise<void> => {
      try {
        const health = await fetchHealth()
        if (cancelled) return
        setOnline(health.ok)
        setBooks(health.db.books)
      } catch {
        if (!cancelled) setOnline(false)
      }
    }
    void tick()
    const timer = setInterval(() => void tick(), 10_000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])

  const label = online === null ? '连接中' : online ? '服务在线' : '服务离线'
  const dot = online === null ? 'bg-[#c7c7cc]' : online ? 'bg-[#34c759]' : 'bg-[#ff3b30]'

  return (
    <span className="inline-flex items-center gap-1.5 mono">
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label} · {books} 本
    </span>
  )
}
