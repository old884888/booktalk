/** 导出文件名：给人看的书名，不把 UUID / 时间戳丢给用户 */
const INVALID = /[<>:"/\\|?*\p{Cc}]/gu

export function exportFileName(title: string): string {
  const base = title.replace(INVALID, '_').replace(/\s+/g, ' ').trim().slice(0, 80)
  return `${base === '' ? 'book' : base}.epub`
}

/** Content-Disposition：filename 用 ASCII 兜底，filename* 保留中文 */
export function contentDisposition(filename: string, fallback: string): string {
  const ascii = fallback.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '_')
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}
