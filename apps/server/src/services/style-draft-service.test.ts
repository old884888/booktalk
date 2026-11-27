import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { LlmClient } from '@booktalk/providers'

import { importBook } from '../books/import-service'
import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createLogger } from '../log/logger'
import { createKeyCipher } from '../settings/crypto'
import { ProviderStore } from '../settings/provider-store'
import type { StyleDraftDeps } from './style-draft-service'
import { draftStyleCard, isFrontMatter } from './style-draft-service'

const tempDirs: string[] = []

/** 正文段落：每章都不太一样，方便断言取到的是哪几章 */
function bodyOf(seed: string): string {
  return Array.from({ length: 6 }, (_, index) => `${seed}第 ${index + 1} 段，风从渡口吹来，他把斗篷裹紧了些。`).join('\n\n')
}

function buildBook(): string {
  const parts = [
    ['序言', bodyOf('序言正文')],
    ['前言', bodyOf('前言正文')],
    ...Array.from({ length: 8 }, (_, index) => [`第${'一二三四五六七八'[index]}章 正文${index + 1}`, bodyOf(`第${index + 1}章正文`)]),
  ]
  return parts.map(([title, body]) => [title, '', body].join('\n')).join('\n\n')
}

async function setup(client: LlmClient): Promise<{ deps: StyleDraftDeps; bookId: string; close: () => void }> {
  const dataDir = await mkdtemp(join(tmpdir(), 'booktalk-style-draft-'))
  tempDirs.push(dataDir)
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const logger = createLogger({ level: 'error', sink: () => undefined })
  const { book } = await importBook(
    { dataDir, db: db.raw, logger },
    { filename: '蒸馏样书.txt', buffer: Buffer.from(buildBook(), 'utf8') },
  )
  const providers = new ProviderStore(db.raw, createKeyCipher(Buffer.alloc(32, 7)))
  providers.create({ name: '假端点', baseUrl: 'https://fake.local/v1', model: 'fake-model', apiKey: 'k', priceIn: 1, priceOut: 8 })
  return { bookId: book.id, deps: { dataDir, providers, logger, clientFactory: () => client }, close: () => db.raw.close() }
}

function cardClient(onPrompt: (system: string, user: string) => void): LlmClient {
  return {
    chat: async (request) => {
      onPrompt(request.messages[0]?.content ?? '', request.messages[1]?.content ?? '')
      return {
        text: JSON.stringify({
          name: '渡口腔',
          tagline: '短句，冷眼看风雪',
          description: '句子短，动作多，不解释情绪。',
          voice: '站在边上看着的人，不插话。',
          diction: '短句为主，逗号多于句号。',
          techniques: ['句子多在 15 字内 —— 长句拆成两三个短句'],
          avoid: ['抒情长句'],
          samples: ['风停了，他把斗笠往上推了推。'],
          recommendedMode: 'L2',
        }),
        usage: { input: 4_000, output: 300 },
        finishReason: 'stop',
        latencyMs: 5,
      }
    },
    stream: async () => {
      throw new Error('起草不用流式')
    },
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('isFrontMatter', () => {
  it('带前缀的序言也认（珍藏版序言 / 译者序 / 第X版前言）', () => {
    for (const title of ['序言', '珍藏版序言', '推荐序', '译者序', '第三版前言', '出版说明', '目录', '内容简介', '后记', '前折页', '附录　30本必读的名著']) {
      expect(isFrontMatter(title)).toBe(true)
    }
  })

  it('正经章节不误伤', () => {
    for (const title of ['第一章 桃园结义', '第五章 前面的路', '第十六章 情形怎么变得如此糟糕']) {
      expect(isFrontMatter(title)).toBe(false)
    }
  })
})

describe('draftStyleCard：从书蒸馏', () => {
  it('跳过推荐序/前言这类前置章节，从正文里均匀取样', async () => {
    let system = ''
    let user = ''
    const h = await setup(cardClient((value, prompt) => {
      system = value
      user = prompt
    }))
    const result = await draftStyleCard(h.deps, { bookId: h.bookId })

    expect(result.source.kind).toBe('book')
    if (result.source.kind !== 'book') throw new Error('应当是书来源')
    // 前两章是推荐序/前言：取样里不该出现
    expect(result.source.skippedFrontMatter).toBeGreaterThanOrEqual(2)
    expect(result.source.passages.every((passage) => passage.idx >= 2)).toBe(true)
    // 不是抱着开头不放：至少取到 3 章，且首尾都覆盖
    expect(result.source.passages.length).toBeGreaterThanOrEqual(3)
    expect(Math.max(...result.source.passages.map((passage) => passage.idx))).toBeGreaterThan(5)
    expect(result.source.chars).toBeLessThanOrEqual(6_500)
    // 提示词里带上机械统计和片段编号
    expect(system).toContain('机械统计')
    expect(user).toContain('【片段 1')
    h.close()
  })

  it('样例照抄原文：摘掉并给出提醒', async () => {
    const client: LlmClient = {
      chat: async (request) => {
        const excerpt = (request.messages[1]?.content ?? '').replace('【片段】\n', '')
        return {
          text: JSON.stringify({
            name: '渡口腔',
            tagline: '短句',
            description: '短句为主。',
            voice: '旁观者。',
            diction: '短句。',
            techniques: ['句子多在 15 字内 —— 长句拆短'],
            avoid: [],
            samples: [excerpt.slice(0, 60)],
            recommendedMode: 'L2',
          }),
          usage: { input: 100, output: 100 },
          finishReason: 'stop',
          latencyMs: 2,
        }
      },
      stream: async () => {
        throw new Error('起草不用流式')
      },
    }
    const h = await setup(client)
    // 样例全抄原文 → 直接报错，逼模型重写一张
    await expect(draftStyleCard(h.deps, { bookId: h.bookId })).rejects.toMatchObject({ code: 'E_LLM_PARSE' })
    h.close()
  })

  it('按描述起草不读原文，也没有取样信息', async () => {
    const h = await setup(cardClient(() => undefined))
    const result = await draftStyleCard(h.deps, { brief: '像茶馆里说书的人，句子短，爱插话' })
    expect(result.source).toEqual({ kind: 'brief' })
    expect(result.warnings).toEqual([])
    h.close()
  })
})
