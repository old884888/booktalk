import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { asBlockId } from '@booktalk/core'
import type { LlmClient } from '@booktalk/providers'

import { importBook } from '../books/import-service'
import type { ChapterFile } from '../books/storage'
import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createLogger } from '../log/logger'
import { createKeyCipher } from '../settings/crypto'
import { ProviderStore } from '../settings/provider-store'
import type { TryOnDeps } from './tryon-service'
import { excerpt, runTryOn } from './tryon-service'

const tempDirs: string[] = []
const BODY =
  '却说那日天黑得早，风里带着雪。他一个人立在渡口，等了半个时辰，船没来，倒等来三条汉子。' +
  '为首那人抱拳道：“沈爷，我们东家请你过府一叙。”沈砚没有动，只把手按在刀柄上。'

const SAMPLE_TXT = [
  '第一章 渡口',
  '',
  BODY,
  '',
  '第二章 旧宅',
  '',
  BODY,
  '',
  '第三章 集上',
  '',
  BODY,
].join('\n')

type Box = { dataDir: string; deps: TryOnDeps; bookId: string; close: () => void }

async function setup(failOnStyle?: string): Promise<Box> {
  const dataDir = await mkdtemp(join(tmpdir(), 'booktalk-tryon-'))
  tempDirs.push(dataDir)
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const logger = createLogger({ level: 'error', sink: () => undefined })
  const { book } = await importBook(
    { dataDir, db: db.raw, logger },
    { filename: '试穿样书.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') },
  )

  const providers = new ProviderStore(db.raw, createKeyCipher(Buffer.alloc(32, 5)))
  providers.create({ name: '假端点', baseUrl: 'https://fake.local/v1', model: 'fake-model', apiKey: 'k-test', priceIn: 1, priceOut: 8 })

  const fake: LlmClient = {
    chat: async (request) => {
      const system = request.messages[0]?.content ?? ''
      if (failOnStyle && system.includes(failOnStyle)) {
        throw new Error('模型超时了')
      }
      return { text: `改写：${system.slice(0, 12)}`, usage: { input: 1_000, output: 800 }, finishReason: 'stop', latencyMs: 3 }
    },
    stream: async () => {
      throw new Error('试穿不用流式')
    },
  }

  return {
    dataDir,
    bookId: book.id,
    deps: { dataDir, providers, logger, clientFactory: () => fake },
    close: () => db.raw.close(),
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('runTryOn', () => {
  it('三种风格并发改写，返回正文、用量与成本', async () => {
    const box = await setup()
    const output = await runTryOn(box.deps, {
      bookId: box.bookId,
      chapterIdx: 0,
      styleIds: ['storyteller', 'classical', 'academic'],
      mode: 'L2',
      maxChars: 500,
    })

    expect(output.results).toHaveLength(3)
    expect(output.results.every((result) => result.ok)).toBe(true)
    expect(output.results[0]?.text.startsWith('改写：')).toBe(true)
    expect(output.original.length).toBeGreaterThan(50)
    expect(output.original.length).toBeLessThanOrEqual(500)
    // (1000/1e6*1) + (800/1e6*8) = 0.0074
    expect(output.results[0]?.cost?.amount).toBeCloseTo(0.0074, 6)
    expect(output.provider.model).toBe('fake-model')
    box.close()
  })

  it('单个风格失败不影响其它风格', async () => {
    const box = await setup('学术论文')
    const output = await runTryOn(box.deps, {
      bookId: box.bookId,
      chapterIdx: 1,
      styleIds: ['storyteller', 'academic'],
      mode: 'L2',
    })

    const academic = output.results.find((result) => result.styleId === 'academic')
    const storyteller = output.results.find((result) => result.styleId === 'storyteller')
    expect(academic?.ok).toBe(false)
    expect(academic?.error).toContain('超时')
    expect(storyteller?.ok).toBe(true)
    box.close()
  })

  it('没有配置模型时给出明确错误码', async () => {
    const box = await setup()
    for (const provider of box.deps.providers.list()) box.deps.providers.remove(provider.id)
    await expect(
      runTryOn(box.deps, { bookId: box.bookId, chapterIdx: 0, styleIds: ['storyteller'] }),
    ).rejects.toMatchObject({ code: 'E_LLM_NOT_CONFIGURED' })
    box.close()
  })

  it('未知风格与空风格列表都被拒绝', async () => {
    const box = await setup()
    await expect(
      runTryOn(box.deps, { bookId: box.bookId, chapterIdx: 0, styleIds: ['not-a-style'] }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' })
    await expect(runTryOn(box.deps, { bookId: box.bookId, chapterIdx: 0, styleIds: [] })).rejects.toMatchObject({
      code: 'E_PARSE_INPUT',
    })
    box.close()
  })

  it('章节不存在时报 404', async () => {
    const box = await setup()
    await expect(
      runTryOn(box.deps, { bookId: box.bookId, chapterIdx: 99, styleIds: ['storyteller'] }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' })
    box.close()
  })
})

describe('excerpt', () => {
  const chapter: ChapterFile = {
    id: 'ch-x',
    idx: 0,
    title: '测试',
    level: 2,
    charCount: 0,
    blocks: [
      { id: asBlockId('0-0'), kind: 'heading', text: '第一章 渡口', srcRef: null },
      { id: asBlockId('0-1'), kind: 'para', text: '甲'.repeat(300), srcRef: null },
      { id: asBlockId('0-2'), kind: 'image', text: '', srcRef: null },
      { id: asBlockId('0-3'), kind: 'para', text: '乙'.repeat(300), srcRef: null },
      { id: asBlockId('0-4'), kind: 'para', text: '丙'.repeat(300), srcRef: null },
    ],
  }

  it('按段落边界截断，不把句子劈开', () => {
    const text = excerpt(chapter, 500)
    expect(text).toContain('甲'.repeat(300))
    expect(text).not.toContain('乙'.repeat(10))
  })

  it('剔掉标题块与正文里重复的标题行', () => {
    const messy: ChapterFile = {
      ...chapter,
      title: '第1章 无情挑衅',
      blocks: [
        { id: asBlockId('0-0'), kind: 'heading', text: '第1章 无情挑衅', srcRef: null },
        { id: asBlockId('0-1'), kind: 'para', text: '第1章无情挑衅', srcRef: null },
        { id: asBlockId('0-2'), kind: 'para', text: '第一句正文。', srcRef: null },
      ],
    }
    const text = excerpt(messy, 500)
    expect(text).toBe('第一句正文。')
  })

  it('标题和正文挤在同一行时，去掉段首的标题', () => {
    const messy: ChapterFile = {
      ...chapter,
      title: '第1章 无情挑衅',
      blocks: [{ id: asBlockId('0-0'), kind: 'para', text: '第1章无情挑衅    我一直知道他在外面有很多人。', srcRef: null }],
    }
    expect(excerpt(messy, 500)).toBe('我一直知道他在外面有很多人。')
  })

  it('跳过图片块', () => {
    expect(excerpt(chapter, 10_000)).not.toContain('image')
  })
})
