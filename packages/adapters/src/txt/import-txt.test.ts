import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { importTxt } from './import-txt'

const tempDirs: string[] = []

async function writeTemp(name: string, content: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'booktalk-txt-'))
  tempDirs.push(dir)
  const path = join(dir, name)
  await writeFile(path, content, 'utf8')
  return path
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const chapterBody =
  '却说那日贾母正与众人说笑，忽见宝玉进来，便问今日读了什么书。宝玉答不上来，只低着头站着。' +
  '贾母见他脸色不好，便道：“罢了罢了，今日且歇着，明日再讲。”宝玉听了，方才慢慢退了出去。' +
  '一时凤姐进来，说外头有事回禀，贾母便命他去了。'

describe('importTxt', () => {
  it('章回体 TXT 能被切成章节', async () => {
    const text = [
      '第一章 桃园结义',
      '',
      chapterBody,
      '',
      '第二章 怒鞭督邮',
      '',
      chapterBody,
      '',
      '第三章 议温明',
      '',
      chapterBody,
    ].join('\n')
    const path = await writeTemp('三国.txt', text)

    const book = await importTxt(path)
    expect(book.title).toBe('三国')
    expect(book.format).toBe('txt')
    expect(book.chapters).toHaveLength(3)
    expect(book.chapters[1]?.title).toBe('第二章 怒鞭督邮')
  })

  it('清理页码行并写进 warning', async () => {
    const text = ['第一章 起', '', chapterBody, '', '  - 12 -  ', '第二章 承', '', chapterBody, '第三章 转', '', chapterBody].join('\n')
    const path = await writeTemp('book.txt', text)

    const book = await importTxt(path)
    expect(book.chapters[0]?.body).not.toContain('- 12 -')
    expect(book.warnings.some((warning) => warning.includes('页眉页脚'))).toBe(true)
  })

  it('没有标题时回退分节并给出 warning', async () => {
    const path = await writeTemp('no-title.txt', Array.from({ length: 12 }, () => chapterBody).join('\n\n'))
    const book = await importTxt(path)
    expect(book.chapters.length).toBeGreaterThan(0)
    expect(book.warnings.some((warning) => warning.includes('自动分节'))).toBe(true)
  })

  it('GBK/GB18030 编码能自动识别，不会输出乱码', async () => {
    // D6D0 CEC4 = "中文"，GBK 编码
    const bytes = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0x0a, 0x0a, 0xd6, 0xd0, 0xce, 0xc4, 0x0a])
    const dir = await mkdtemp(join(tmpdir(), 'booktalk-gbk-'))
    tempDirs.push(dir)
    const path = join(dir, 'gbk.txt')
    await writeFile(path, bytes)

    const book = await importTxt(path)
    const body = book.chapters.map((chapter) => chapter.body).join('\n')
    expect(body).toContain('中文')
    expect(body).not.toContain('\uFFFD')
    expect(book.warnings.some((warning) => warning.includes('GBK'))).toBe(true)
  })

  it('彻底认不出的编码明确报错，而不是硬解成乱码', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'booktalk-bad-'))
    tempDirs.push(dir)
    const path = join(dir, 'bad.txt')
    await writeFile(path, Buffer.alloc(4_096, 0xff))

    await expect(importTxt(path)).rejects.toMatchObject({ code: 'E_READ_ENCODING' })
  })
})
