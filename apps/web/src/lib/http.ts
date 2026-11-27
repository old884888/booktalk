/** JSON 解析失败不算错：有些接口成功但没 body */
export function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/** 极薄的 fetch 包装：非 2xx 时把后端的 { error } 翻成人话 */
export async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init)
  const raw = await response.text()
  const payload = raw ? safeJson(raw) : null
  if (!response.ok) {
    const message =
      typeof payload === 'object' && payload !== null && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `请求失败（HTTP ${response.status}）`
    throw new Error(message)
  }
  return payload as T
}
