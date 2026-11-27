import { parseHTML } from 'linkedom'

export interface XmlDocument {
  queryAll(tagNames: readonly string[]): Element[]
  select(selector: string): Element[]
}

/** linkedom 对命名空间标签支持一般，统一按 localName 小写匹配最稳 */
export function parseXml(source: string): XmlDocument {
  const { document } = parseHTML(source)
  return {
    queryAll(tagNames) {
      const wanted = new Set(tagNames.map((name) => name.toLowerCase()))
      const all = Array.from(document.querySelectorAll('*'))
      return all.filter((element) => wanted.has(elementName(element)))
    },
    select(selector) {
      return Array.from(document.querySelectorAll(selector))
    },
  }
}

export function elementName(element: Element): string {
  return (element.localName || element.nodeName || '').toLowerCase()
}

export function attr(element: Element, name: string): string | null {
  return element.getAttribute(name)
}

export function textOf(element: Element | null | undefined): string {
  return (element?.textContent ?? '').trim()
}

/**
 * 中文文本里 XML 源码换行会被渲染成空格，必须在归一化时去掉。
 * 但不能无脑删所有空白——"第一章 桃园结义"里的空格是书名的一部分。
 * 所以只处理"换行"，并且英文单词之间补回一个空格。
 */
export function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]*\n[ \t]*/g, (match: string, offset: number, whole: string) => {
      const before = whole[offset - 1] ?? ''
      const after = whole[offset + match.length] ?? ''
      return /[A-Za-z0-9]/.test(before) && /[A-Za-z0-9]/.test(after) ? ' ' : ''
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}
