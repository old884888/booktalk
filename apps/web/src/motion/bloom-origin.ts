/**
 * `transform-origin` 必须是触发器贴着的那条边。从中心放大一律视为 bug——那读起来是「凭空出现」。
 * 映射沿用 popper 的 placement 写法：`bottom-*` → y 钉在 0%，`*-start` → x=0%，`*-end` → x=100%。
 * 面板都挂在触发器下方，所以缺省与未知一律落到左下角。
 */
export function bloomOrigin(placement: string | undefined): string {
  const parts = (placement ?? '').trim().split('-')
  const side = parts[0] ?? ''
  const align = parts[1] ?? ''

  const x = align === 'end' ? 100 : align === 'center' ? 50 : 0
  const y = side === 'top' ? 100 : 0

  return `${x}% ${y}%`
}
