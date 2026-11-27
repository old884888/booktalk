import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { LlmClient } from '@booktalk/providers'

import { importBook } from '../books/import-service'
import { manifestFile, readManifest } from '../books/rewrite-manifest'
import { readRewrite, rewriteDir, saveRewrite } from '../books/rewrite-storage'
import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createLogger } from '../log/logger'
import { createKeyCipher } from '../settings/crypto'
import { ProviderStore } from '../settings/provider-store'
import type { BookRewriteDeps } from './book-rewrite'
import { rewriteWholeBook, summariseRewrite } from './book-rewrite'

const tempDirs: string[] = []
const PARA = '却说那日天色将晚，风里带着雪，他一个人立在渡口等了半个时辰，船始终没有来。'
const BODY = [PARA, '', PARA.replace('渡口', '河边'), '', PARA.replace('半个', '一个')].join('\n')
const SAMPLE_TXT = ['第一章 甲', '', BODY, '', '第二章 乙', '', BODY, '', '第三章 丙', '', BODY].join('\n')

function markersFrom(user: string): Array<{ id: string; text: string }> {
  const blocks: Array<{ id: string; text: string }> = []
  let current: { id: string; text: string } | null = null
  for (const line of user.split('\n')) {
    const matched = /^@@p([A-Za-z0-9_-]+)@@[ \t]?(.*)$/.exec(line)
    if (matched) {
      if (current) blocks.push(current)
      current = { id: matched[1] ?? '', text: matched[2] ?? '' }
      continue
    }
    if (current) current.text += `\n${line}`
  }
  if (current) blocks.push(current)
  return blocks
}

/** 假模型也要"真改"：每 8 个字插一个"嗯"，把原文的连续片段打断（否则会被「改得太浅」拦下重试） */
function retell(text: string): string {
  return text.replace(/([\s\S]{8})/g, '$1嗯')
}

const compliant: LlmClient = {
  chat: async (request) => {
    const blocks = markersFrom(request.messages[1]?.content ?? '')
    return {
      text: blocks.map((block) => `@@p${block.id}@@ ${retell(block.text)}`).join('\n\n'),
      usage: { input: 100, output: 100 },
      finishReason: 'stop',
      latencyMs: 2,
    }
  },
  stream: async () => {
    throw new Error('不用流式')
  },
}

/** 记录同时在跑的请求数，用来验证章级并发真的并行 */
function trackingClient(): { client: LlmClient; peak: () => number } {
  let inFlight = 0
  let peak = 0
  const client: LlmClient = {
    chat: async (request) => {
      inFlight += 1
      peak = Math.max(peak, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 10))
      inFlight -= 1
      const blocks = markersFrom(request.messages[1]?.content ?? '')
      return {
        text: blocks.map((block) => `@@p${block.id}@@ ${retell(block.text)}`).join('\n\n'),
        usage: { input: 100, output: 100 },
        finishReason: 'stop',
        latencyMs: 10,
      }
    },
    stream: async () => {
      throw new Error('不用流式')
    },
  }
  return { client, peak: () => peak }
}

function failingOnCall(target: number): LlmClient {
  let calls = 0
  return {
    chat: async (request) => {
      calls += 1
      if (calls === target) throw new Error('模型挂了')
      const blocks = markersFrom(request.messages[1]?.content ?? '')
      return {
        text: blocks.map((block) => `@@p${block.id}@@ ${retell(block.text)}`).join('\n\n'),
        usage: { input: 100, output: 100 },
        finishReason: 'stop',
        latencyMs: 2,
      }
    },
    stream: async () => {
      throw new Error('不用流式')
    },
  }
}

async function setup(client: LlmClient): Promise<{ deps: BookRewriteDeps; bookId: string; close: () => void }> {
  const dataDir = await mkdtemp(join(tmpdir(), 'booktalk-book-rewrite-'))
  tempDirs.push(dataDir)
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const logger = createLogger({ level: 'error', sink: () => undefined })
  const { book } = await importBook(
    { dataDir, db: db.raw, logger },
    { filename: '整本样书.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') },
  )
  const providers = new ProviderStore(db.raw, createKeyCipher(Buffer.alloc(32, 2)))
  providers.create({ name: '假端点', baseUrl: 'https://fake.local/v1', model: 'fake-model', apiKey: 'k', priceIn: 1, priceOut: 8 })

  return {
    bookId: book.id,
    deps: { dataDir, providers, logger, clientFactory: () => client },
    close: () => db.raw.close(),
  }
}

const never = new AbortController()

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('rewriteWholeBook', () => {
  it('整本跑完，汇总里有完成数与成本', async () => {
    const h = await setup(compliant)
    const progress: number[] = []
    const result = await rewriteWholeBook(
      h.deps,
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' },
      { onProgress: (percent) => progress.push(percent), signal: never.signal },
    )

    expect(result.completed).toBe(3)
    expect(result.failed).toBe(0)
    expect(progress.at(-1)).toBe(100)

    const summary = await summariseRewrite(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })
    expect(summary.total).toBe(3)
    expect(summary.done).toBe(3)
    expect(summary.pending).toBe(0)
    expect(summary.cost).toBeGreaterThan(0)
    h.close()
  })

  it('多章并行跑：同时在飞的请求数等于并发数，进度仍然单调', async () => {
    const tracker = trackingClient()
    const h = await setup(tracker.client)
    const progress: number[] = []
    const result = await rewriteWholeBook(
      { ...h.deps, chapterConcurrency: 3 },
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' },
      { onProgress: (percent) => progress.push(percent), signal: never.signal },
    )

    expect(tracker.peak()).toBe(3)
    expect(result.completed).toBe(3)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
    expect(progress.at(-1)).toBe(100)
    h.close()
  })

  it('并发数被限制在章节数以内，不会开空转的 worker', async () => {
    const tracker = trackingClient()
    const h = await setup(tracker.client)
    const result = await rewriteWholeBook(
      { ...h.deps, chapterConcurrency: 8 },
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' },
      { onProgress: () => undefined, signal: never.signal },
    )
    expect(tracker.peak()).toBe(3)
    expect(result.completed).toBe(3)
    h.close()
  })

  it('重跑会跳过已完成的章节（所以断点续跑 = 再点一次）', async () => {
    const h = await setup(compliant)
    await rewriteWholeBook(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' }, { onProgress: () => undefined, signal: never.signal })
    const second = await rewriteWholeBook(
      h.deps,
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' },
      { onProgress: () => undefined, signal: never.signal },
    )
    expect(second.skipped).toBe(3)
    expect(second.completed).toBe(0)
    h.close()
  })

  it('换了高级设置会重跑，不按“已完成”跳过', async () => {
    const h = await setup(compliant)
    await rewriteWholeBook(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' }, { onProgress: () => undefined, signal: never.signal })
    const second = await rewriteWholeBook(
      h.deps,
      {
        bookId: h.bookId,
        styleId: 'storyteller',
        mode: 'L2',
        tuning: {
          styleStrength: 'strong',
          colloquial: 'neutral',
          detail: 'standard',
          temperature: 'standard',
          lockTerms: false,
          secondPass: false,
        },
      },
      { onProgress: () => undefined, signal: never.signal },
    )
    expect(second.skipped).toBe(0)
    expect(second.completed).toBe(3)
    h.close()
  })

  it('单章失败不会中断整本，最后汇总里能数出来', async () => {
    const h = await setup(failingOnCall(2))
    const result = await rewriteWholeBook(
      h.deps,
      { bookId: h.bookId, styleId: 'classical', mode: 'L2' },
      { onProgress: () => undefined, signal: never.signal },
    )
    expect(result.failed).toBe(1)
    expect(result.completed).toBe(2)

    const summary = await summariseRewrite(h.deps, { bookId: h.bookId, styleId: 'classical', mode: 'L2' })
    expect(summary.pending).toBe(1)
    h.close()
  })

  it('待复核版本被人工复核后计入完成，不再算待复核', async () => {
    const shortClient: LlmClient = {
      chat: async (request) => {
        const blocks = markersFrom(request.messages[1]?.content ?? '')
        return {
          text: blocks.map((block) => `@@p${block.id}@@ 短。`).join('\n\n'),
          usage: { input: 100, output: 100 },
          finishReason: 'stop',
          latencyMs: 2,
        }
      },
      stream: async () => {
        throw new Error('不用流式')
      },
    }
    const h = await setup(shortClient)
    await rewriteWholeBook(
      h.deps,
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' },
      { onProgress: () => undefined, signal: never.signal },
    )

    const before = await summariseRewrite(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })
    expect(before.needsReview).toBe(3)
    expect(before.done).toBe(0)
    expect(before.reviewed).toBe(0)

    const saved = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')
    expect(saved).not.toBeNull()
    await saveRewrite(h.deps.dataDir, {
      ...saved!,
      meta: { ...saved!.meta, reviewedAt: '2026-11-25T10:00:00.000Z' },
    })

    const after = await summariseRewrite(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })
    expect(after.done).toBe(1)
    expect(after.reviewed).toBe(1)
    expect(after.needsReview).toBe(2)
    expect(after.chapters.find((chapter) => chapter.idx === 0)?.reviewed).toBe(true)
    h.close()
  })

  it('汇总里带每章状态，章节树靠它打标', async () => {
    const h = await setup(compliant)
    await rewriteWholeBook(
      h.deps,
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' },
      { onProgress: () => undefined, signal: never.signal },
    )
    const summary = await summariseRewrite(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })
    expect(summary.chapters.map((item) => item.status)).toEqual(['ok', 'ok', 'ok'])
    expect(summary.chapters.map((item) => item.idx)).toEqual([0, 1, 2])

    const other = await summariseRewrite(h.deps, { bookId: h.bookId, styleId: 'classical', mode: 'L3' })
    expect(other.chapters).toHaveLength(0)
    h.close()
  })

  it('旧结果没有清单时现扫一遍照样算对，并顺手补回清单', async () => {
    const h = await setup(compliant)
    await rewriteWholeBook(
      h.deps,
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' },
      { onProgress: () => undefined, signal: never.signal },
    )
    // 模拟升级前留下的结果：文件在，清单没有
    const modeDir = rewriteDir(h.deps.dataDir, h.bookId, 'storyteller', 'L2')
    await rm(manifestFile(modeDir), { force: true })

    const summary = await summariseRewrite(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })
    expect(summary.done).toBe(3)
    expect(summary.outputChars).toBeGreaterThan(0)
    await expect(readManifest(modeDir)).resolves.not.toBeNull()
    h.close()
  })

  it('force 会重做已完成的章节，不再跳过', async () => {
    const h = await setup(compliant)
    await rewriteWholeBook(
      h.deps,
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' },
      { onProgress: () => undefined, signal: never.signal },
    )
    const again = await rewriteWholeBook(
      h.deps,
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2', force: true },
      { onProgress: () => undefined, signal: never.signal },
    )
    expect(again.skipped).toBe(0)
    expect(again.completed).toBe(3)
    h.close()
  })

  it('只改选中的章节：其它章不动，进度按选中数量算', async () => {
    const h = await setup(compliant)
    const progress: number[] = []
    const result = await rewriteWholeBook(
      h.deps,
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2', chapterIdxs: [1] },
      { onProgress: (percent) => progress.push(percent), signal: never.signal },
    )

    expect(result.completed).toBe(1)
    expect(progress.at(-1)).toBe(100)

    const summary = await summariseRewrite(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })
    expect(summary.chapters.map((item) => item.idx)).toEqual([1])
    expect(summary.pending).toBe(2)
    h.close()
  })

  it('选中的章节不存在时报错，不会空跑一遍', async () => {
    const h = await setup(compliant)
    await expect(
      rewriteWholeBook(
        h.deps,
        { bookId: h.bookId, styleId: 'storyteller', mode: 'L2', chapterIdxs: [99] },
        { onProgress: () => undefined, signal: never.signal },
      ),
    ).rejects.toMatchObject({ code: 'E_PARSE_INPUT' })
    h.close()
  })

  it('取消会把在途请求一起 abort，不用等它自然结束', async () => {
    const h = await setup({
      chat: (_request, signal) =>
        new Promise((_resolve, reject) => {
          if (signal?.aborted === true) {
            reject(new Error('aborted'))
            return
          }
          signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        }),
      stream: async () => {
        throw new Error('不用流式')
      },
    })
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 5)
    const result = await rewriteWholeBook(
      { ...h.deps, chapterConcurrency: 1 },
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' },
      { onProgress: () => undefined, signal: controller.signal },
    )
    expect(result.aborted).toBe(true)
    expect(result.completed).toBe(0)
    expect(result.failed).toBe(0)
    h.close()
  })

  it('取消信号一到就停，不会继续烧钱', async () => {
    const h = await setup(compliant)
    const controller = new AbortController()
    controller.abort()
    const result = await rewriteWholeBook(
      h.deps,
      { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' },
      { onProgress: () => undefined, signal: controller.signal },
    )
    expect(result.completed).toBe(0)
    expect(result.failed).toBe(0)

    const summary = await summariseRewrite(h.deps, { bookId: h.bookId, styleId: 'storyteller', mode: 'L2' })
    expect(summary.pending).toBe(3)
    h.close()
  })
})
