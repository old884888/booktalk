import { AppError } from '@booktalk/core'

import { attr, parseXml, textOf } from './xml'
import type { EpubFiles } from './zip'
import { dirOf, joinZipPath, readZipText } from './zip'

export interface ManifestItem {
  id: string
  href: string
  mediaType: string
  properties: string
}

export interface SpineItem {
  id: string
  href: string
}

export interface PackageDocument {
  opfPath: string
  opfDir: string
  title: string
  author: string
  lang: string
  spine: SpineItem[]
  tocPath: string | null
  navPath: string | null
}

const CONTAINER = 'META-INF/container.xml'
const META_TITLES = ['dc:title', 'title']
const META_AUTHORS = ['dc:creator', 'creator']
const META_LANGS = ['dc:language', 'language']

export function findOpfPath(files: EpubFiles): string {
  const xml = readZipText(files, CONTAINER)
  if (xml === null) throw new AppError('E_PARSE_EPUB', 'EPUB 缺少 container.xml')
  const doc = parseXml(xml)
  const rootfile = doc.queryAll(['rootfile'])[0]
  const fullPath = rootfile ? attr(rootfile, 'full-path') : null
  if (!fullPath) throw new AppError('E_PARSE_EPUB', 'container.xml 里找不到 rootfile 的 full-path')
  return joinZipPath('', fullPath)
}

export function parsePackageDocument(files: EpubFiles): PackageDocument {
  const opfPath = findOpfPath(files)
  const xml = readZipText(files, opfPath)
  if (xml === null) throw new AppError('E_PARSE_EPUB', `找不到 OPF 文件：${opfPath}`, { context: { opfPath } })

  const doc = parseXml(xml)
  const opfDir = dirOf(opfPath)
  const manifest = readManifest(doc, opfDir)
  const spine = readSpine(doc, manifest)
  if (spine.length === 0) throw new AppError('E_PARSE_EPUB', 'EPUB 的 spine 是空的，没有可读章节')

  const spineElement = doc.select('spine')[0]
  const tocId = spineElement ? attr(spineElement, 'toc') : null
  const navItem = [...manifest.values()].find((item) => item.properties.split(/\s+/).includes('nav'))
  const tocItem = tocId ? manifest.get(tocId) : undefined

  return {
    opfPath,
    opfDir,
    title: textOf(doc.queryAll(META_TITLES)[0]) || '未命名',
    author: textOf(doc.queryAll(META_AUTHORS)[0]),
    lang: textOf(doc.queryAll(META_LANGS)[0]) || 'zh-CN',
    spine,
    tocPath: tocItem?.href ?? null,
    navPath: navItem?.href ?? null,
  }
}

function readManifest(doc: ReturnType<typeof parseXml>, opfDir: string): Map<string, ManifestItem> {
  const manifest = new Map<string, ManifestItem>()
  for (const item of doc.select('item')) {
    const id = attr(item, 'id')
    const href = attr(item, 'href')
    if (!id || !href) continue
    manifest.set(id, {
      id,
      href: joinZipPath(opfDir, href),
      mediaType: attr(item, 'media-type') ?? '',
      properties: attr(item, 'properties') ?? '',
    })
  }
  return manifest
}

function readSpine(doc: ReturnType<typeof parseXml>, manifest: Map<string, ManifestItem>): SpineItem[] {
  const spine: SpineItem[] = []
  for (const itemref of doc.select('itemref')) {
    const idref = attr(itemref, 'idref')
    if (!idref) continue
    const item = manifest.get(idref)
    if (!item) continue
    spine.push({ id: idref, href: item.href })
  }
  return spine
}

/**
 * 目录标题：EPUB2 看 NCX，EPUB3 看 nav 文档。
 * 拿不到就返回空表，调用方回退到"取正文第一个标题"，不会因此失败。
 */
export function readTocTitles(files: EpubFiles, pkg: PackageDocument): Map<string, string> {
  const titles = new Map<string, string>()
  if (pkg.tocPath) readNcxTitles(files, pkg.tocPath, titles)
  if (titles.size === 0 && pkg.navPath) readNavTitles(files, pkg.navPath, titles)
  return titles
}

function readNcxTitles(files: EpubFiles, ncxPath: string, titles: Map<string, string>): void {
  const xml = readZipText(files, ncxPath)
  if (xml === null) return
  const doc = parseXml(xml)
  const baseDir = dirOf(ncxPath)
  for (const point of doc.select('navpoint')) {
    const content = point.querySelector('content')
    const label = point.querySelector('text')
    const src = content ? attr(content, 'src') : null
    const title = textOf(label)
    if (!src || title === '') continue
    titles.set(joinZipPath(baseDir, src), title)
  }
}

function readNavTitles(files: EpubFiles, navPath: string, titles: Map<string, string>): void {
  const xml = readZipText(files, navPath)
  if (xml === null) return
  const doc = parseXml(xml)
  const baseDir = dirOf(navPath)
  for (const anchor of doc.select('a')) {
    const href = attr(anchor, 'href')
    const title = textOf(anchor)
    if (!href || title === '') continue
    titles.set(joinZipPath(baseDir, href), title)
  }
}
