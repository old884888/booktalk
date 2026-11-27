import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { LlmClient } from '@booktalk/providers'

import { importBook } from '../books/import-service'
import { readRewrite, saveRewrite } from '../books/rewrite-storage'
import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createLogger } from '../log/logger'
import { createKeyCipher } from '../settings/crypto'
import { ProviderStore } from '../settings/provider-store'
import type { RewriteDeps } from './rewrite-service'
import { rewriteChapter } from './rewrite-service'
import { touchupBlock, writeBlockText } from './touchup-service'

const tempDirs: string[] = []
const BODY = [
  '却说那日天黑得早，风里带着雪。他一个人立在渡口，等了半个时辰。',
  '',
  '船没来，倒等来三条汉子。为首那人抱拳道：“沈爷，我们东家请你过府一叙。”',
  '',
  '沈砚没有动，只把手按在刀柄上，看着河面上那层薄冰。',
].join('\n')
const SAMPLE_TXT = ['第一章 渡口', '', BODY, '', '第二章 旧宅', '', BODY].join('\n')

interface Harness {
  deps: RewriteDeps
  bookId: string
  close: () => void
}

/** 守规矩的模型：把 user 消息里的 @@p 段落原样抄回去 */
const compliant: LlmClient = {
  chat: async (request) => {
    const user = request.messages[1]?.content ?? ''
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
    return {
      text: blocks.map((block) => `@@p${block.id}@@ ${block.text}`).join('\n\n'),
      usage: { input: 300, output: 300 },
      finishReason: 'stop',
      latencyMs: 3,
    }
  },
  stream: async () => {
    throw new Error('改写不用流式')
  },
}

/** 单段微调用的假模型：固定回一段，顺便把请求记下来 */
function fixedReply(text: string, seen: string[] = []): LlmClient {
  return {
    chat: async (request) => {
      seen.push(request.messages[1]?.content ?? '')
      return { text, usage: { input: 500, output: 60 }, finishReason: 'stop', latencyMs: 4 }
    },
    stream: async () => {
      throw new Error('微调不用流式')
    },
  }
}

async function setup(): Promise<Harness> {
  const dataDir = await mkdtemp(join(tmpdir(), 'booktalk-touchup-'))
  tempDirs.push(dataDir)
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const logger = createLogger({ level: 'error', sink: () => undefined })
  const { book } = await importBook(
    { dataDir, db: db.raw, logger },
    { filename: '微调样书.txt', buffer: Buffer.from(SAMPLE_TXT, 'utf8') },
  )
  const providers = new ProviderStore(db.raw, createKeyCipher(Buffer.alloc(32, 9)))
  providers.create({ name: '假端点', baseUrl: 'https://fake.local/v1', model: 'fake-model', apiKey: 'k', priceIn: 1, priceOut: 8 })
  return { bookId: book.id, deps: { dataDir, providers, logger, clientFactory: () => compliant }, close: () => db.raw.close() }
}

/** 先把第一章改出来，再返回要微调那一段的 id */
async function rewriteFirst(h: Harness, blockIndex = 1): Promise<string> {
  const version = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2' })
  const block = version.blocks[blockIndex]
  if (!block) throw new Error('样书段落数不够')
  return block.id
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('touchupBlock', () => {
  it('只换掉选中的那一段，别段原样，并落盘', async () => {
    const h = await setup()
    const blockId = await rewriteFirst(h)
    const before = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')

    const next = await touchupBlock(
      { ...h.deps, clientFactory: () => fixedReply(`@@p${blockId}@@ 三条汉子把刀往桌上一横，谁都不吭声。`) },
      { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2', blockId, instruction: '更硬气一点' },
    )

    expect(next.blocks[1]?.rewritten).toBe('三条汉子把刀往桌上一横，谁都不吭声。')
    expect(next.blocks[0]?.rewritten).toBe(before?.blocks[0]?.rewritten)
    expect(next.blocks[2]?.rewritten).toBe(before?.blocks[2]?.rewritten)
    expect(next.meta.touchups).toBe(1)
    expect(next.meta.touchedAt).toBeTypeOf('string')

    const saved = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')
    expect(saved?.blocks[1]?.rewritten).toBe('三条汉子把刀往桌上一横，谁都不吭声。')
    h.close()
  })

  it('把用户指令与这一段原文送进提示词，也只给这一段', async () => {
    const h = await setup()
    const blockId = await rewriteFirst(h)
    const seen: string[] = []

    await touchupBlock(
      { ...h.deps, clientFactory: () => fixedReply(`@@p${blockId}@@ 改好了。`, seen) },
      { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2', blockId, instruction: '压到一半' },
    )

    expect(seen).toHaveLength(1)
    expect(seen[0]).toContain('【用户指令】\n压到一半')
    expect(seen[0]).toContain(`【这一段的 id】${blockId}`)
    expect(seen[0]).toContain('只输出这一段')
    h.close()
  })

  it('空译文按补段处理：模型只回这一段就能填上', async () => {
    const h = await setup()
    const blockId = await rewriteFirst(h)
    const current = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')
    if (!current) throw new Error('没有改写结果')
    await saveRewrite(h.deps.dataDir, {
      ...current,
      blocks: current.blocks.map((block) => (block.id === blockId ? { ...block, rewritten: '' } : block)),
    })

    const next = await touchupBlock(
      { ...h.deps, clientFactory: () => fixedReply(`@@p${blockId}@@ 补上的这一段。`) },
      { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2', blockId, instruction: '补上这一段' },
    )

    expect(next.blocks[1]?.rewritten).toBe('补上的这一段。')
    h.close()
  })

  it('模型没按标记输出就报错，磁盘上的结果不动', async () => {
    const h = await setup()
    const blockId = await rewriteFirst(h)
    const before = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')

    await expect(
      touchupBlock(
        { ...h.deps, clientFactory: () => fixedReply('这段话没有任何标记，模型忘了格式。') },
        { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2', blockId, instruction: '改一下' },
      ),
    ).rejects.toThrow(/格式/)

    const after = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')
    expect(after?.blocks).toEqual(before?.blocks)
    h.close()
  })

  it('段落 id 不存在 / 还没改写 / 原文过期 都直接拒绝', async () => {
    const h = await setup()
    const blockId = await rewriteFirst(h)

    await expect(
      touchupBlock(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2', blockId: 'nope', instruction: 'x' }),
    ).rejects.toThrow(/不在这份结果里/)

    // 换一个还没改过的风格：这一章只有 storyteller 的结果
    await expect(
      touchupBlock(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'classical', mode: 'L2', blockId, instruction: 'x' }),
    ).rejects.toThrow(/还没有改写结果/)

    const current = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')
    if (!current) throw new Error('没有改写结果')
    await saveRewrite(h.deps.dataDir, { ...current, sourceHash: '过期了' })
    await expect(
      touchupBlock(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2', blockId, instruction: 'x' }),
    ).rejects.toThrow(/过期/)
    h.close()
  })
})

describe('writeBlockText', () => {
  it('手改不花 token：usage 不变，字数与锚点重算', async () => {
    const h = await setup()
    const blockId = await rewriteFirst(h)
    const before = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')

    const next = await writeBlockText(h.deps, {
      bookId: h.bookId,
      chapterIdx: 0,
      styleId: 'storyteller',
      mode: 'L2',
      blockId,
      text: '自己写的这一段。',
    })

    expect(next.blocks[1]?.rewritten).toBe('自己写的这一段。')
    expect(next.meta.usage).toEqual(before?.meta.usage)
    expect(next.outputChars).toBeLessThan(before?.outputChars ?? 0)
    expect(next.meta.touchups).toBe(1)
    h.close()
  })

  it('撤销：把旧正文写回去，结果与之前一致', async () => {
    const h = await setup()
    const blockId = await rewriteFirst(h)
    const original = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')
    const previous = original?.blocks[1]?.rewritten ?? ''

    await writeBlockText(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2', blockId, text: '临时改一下。' })
    const restored = await writeBlockText(h.deps, {
      bookId: h.bookId,
      chapterIdx: 0,
      styleId: 'storyteller',
      mode: 'L2',
      blockId,
      text: previous,
    })

    expect(restored.blocks[1]?.rewritten).toBe(previous)
    expect(restored.meta.touchups).toBe(2)
    h.close()
  })
})
