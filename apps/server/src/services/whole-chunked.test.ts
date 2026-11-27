import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { LlmClient } from '@booktalk/providers'

import { importBook } from '../books/import-service'
import { readRewrite } from '../books/rewrite-storage'
import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createLogger } from '../log/logger'
import { createKeyCipher } from '../settings/crypto'
import { ProviderStore } from '../settings/provider-store'
import type { RewriteDeps } from './rewrite-service'
import { rewriteWholeChapter } from './whole-rewrite'

const tempDirs: string[] = []

/**
 * 三章、每章约 1.2 万字：有 3 个标题才会走「按标题分章」，
 * 否则 chapterize 会按 3000 字自动分节，根本造不出长章。
 */
function longBook(): string {
  const chapters = ['第一章 甲', '第二章 乙', '第三章 丙'].map((title) => {
    const paragraphs = Array.from({ length: 150 }, (_, index) => `段落${index}：${'风从渡口吹来，他站了很久。'.repeat(3)}`)
    return [title, '', paragraphs.join('\n\n')].join('\n')
  })
  return chapters.join('\n\n')
}

interface Harness {
  deps: RewriteDeps
  bookId: string
  close: () => void
}

/**
 * 假模型：把收到的原文每 8 字插一个"嗯"再写回去。
 * 长度比仍然接近 1.0、看得出拼接顺序，又不会因为"和原文一样"触发「改得太浅」的重试。
 */
function echoClient(seen: string[] = []): LlmClient {
  return {
    chat: async (request) => {
      seen.push(request.messages[0]?.content ?? '')
      const user = request.messages[1]?.content ?? ''
      const source = user.split('【原文】\n')[1] ?? user
      const text = source.replace(/([\s\S]{8})/g, '$1嗯')
      return { text, usage: { input: 200, output: 200 }, finishReason: 'stop', latencyMs: 2 }
    },
    stream: async () => {
      throw new Error('整章重写不用流式')
    },
  }
}

async function setup(client: LlmClient, text: string = longBook()): Promise<Harness> {
  const dataDir = await mkdtemp(join(tmpdir(), 'booktalk-whole-'))
  tempDirs.push(dataDir)
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const logger = createLogger({ level: 'error', sink: () => undefined })
  const { book } = await importBook(
    { dataDir, db: db.raw, logger },
    { filename: '长章样书.txt', buffer: Buffer.from(text, 'utf8') },
  )
  const providers = new ProviderStore(db.raw, createKeyCipher(Buffer.alloc(32, 9)))
  providers.create({ name: '假端点', baseUrl: 'https://fake.local/v1', model: 'fake-model', apiKey: 'k', priceIn: 1, priceOut: 8 })
  return { bookId: book.id, deps: { dataDir, providers, logger, clientFactory: () => client }, close: () => db.raw.close() }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('整章重写：长章分块', () => {
  it('超过一块的章节会分多次调用，拼成一章落盘', async () => {
    const seen: string[] = []
    const h = await setup(echoClient(seen))
    const version = await rewriteWholeChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'R1' })

    expect(seen.length).toBeGreaterThan(1)
    // 每一块都被告知这是第几块，并且只有第一块没有「上一块结尾」
    expect(seen[0]).toContain('【本章分段】')
    expect(seen[0]).toContain('第 1/')
    expect(seen.slice(1).every((system) => system.includes('【上一块结尾'))).toBe(true)

    expect(version.status).toBe('ok')
    expect(version.text ?? '').toContain('段落0：')
    expect(version.text ?? '').toContain('段落149：')
    expect(version.blocks).toHaveLength(0)

    const saved = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'R1')
    expect(saved?.text).toBe(version.text)
    h.close()
  })

  it('短章仍然只调一次，提示词里没有分段说明', async () => {
    const seen: string[] = []
    const short = ['第一章 短章', '', '风从渡口吹来。\n\n他站了很久。'].join('\n')
    const h = await setup(echoClient(seen), short)
    await rewriteWholeChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'R1' })

    expect(seen).toHaveLength(1)
    expect(seen[0]).not.toContain('【本章分段】')
    h.close()
  })

  it('整章第一遍照抄原文：重来一次，第二遍真改才算过', async () => {
    const short = [
      '第一章 短章',
      '',
      '风从渡口吹来，他站了很久，天已经黑透了。',
      '',
      '船没有来，河面上结了一层薄冰，远处有人在喊。',
      '',
      '他把手按在刀柄上，回头看了一眼来时的路。',
    ].join('\n')
    let calls = 0
    const client: LlmClient = {
      chat: async (request) => {
        calls += 1
        const user = request.messages[1]?.content ?? ''
        const source = user.split('【原文】\n')[1] ?? user
        const text = calls === 1 ? source : source.replace(/([\s\S]{8})/g, '$1嗯')
        return { text, usage: { input: 200, output: 200 }, finishReason: 'stop', latencyMs: 2 }
      },
      stream: async () => {
        throw new Error('整章重写不用流式')
      },
    }
    const h = await setup(client, short)
    const version = await rewriteWholeChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'R1' })

    expect(calls).toBe(2)
    expect(version.meta.attempts).toBe(2)
    expect(version.status).toBe('ok')
    h.close()
  })

  it('某一块两次都不合格：那一块保留原文，整章降为待复核', async () => {
    let calls = 0
    const client: LlmClient = {
      chat: async (request) => {
        calls += 1
        const system = request.messages[0]?.content ?? ''
        const user = request.messages[1]?.content ?? ''
        // 第二块永远只回一句废话
        if (system.includes('第 2/')) {
          return { text: '', usage: { input: 50, output: 0 }, finishReason: 'stop', latencyMs: 1 }
        }
        const source = user.split('【原文】\n')[1] ?? user
        return { text: source.replace(/([\s\S]{8})/g, '$1嗯'), usage: { input: 200, output: 200 }, finishReason: 'stop', latencyMs: 2 }
      },
      stream: async () => {
        throw new Error('整章重写不用流式')
      },
    }
    const h = await setup(client)
    const version = await rewriteWholeChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'R1' })

    expect(calls).toBeGreaterThan(1)
    expect(version.status).toBe('needs_review')
    expect(version.issues.some((issue) => issue.detail.includes('保留了原文'))).toBe(true)
    // 兜底之后整章还是完整的：首尾段落都在
    expect(version.text ?? '').toContain('段落0：')
    expect(version.text ?? '').toContain('段落149：')
    h.close()
  })
})
