/** 中文字数统计：不计空白，符合"这本书多少字"的直觉 */
export function countChars(text: string): number {
  let count = 0
  for (const char of text) {
    if (!/\s/.test(char)) count += 1
  }
  return count
}

export function formatCharCount(count: number): string {
  if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)} 千字`
  return `${count} 字`
}
