import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { LlmClient } from '@booktalk/providers'

import { importBook } from '../books/import-service'
import { readRewrite } from '../books/rewrite-storage'
import { readChapterFile } from '../books/storage'
import { openDb } from '../db/client'
import { migrate, resolveMigrationsDir } from '../db/migrate'
import { createLogger } from '../log/logger'
import { createKeyCipher } from '../settings/crypto'
import { ProviderStore } from '../settings/provider-store'
import type { RewriteDeps } from './rewrite-service'
import { rewriteChapter } from './rewrite-service'

const tempDirs: string[] = []
const BODY = [
  '却说那日天黑得早，风里带着雪。他一个人立在渡口，等了半个时辰。',
  '',
  '船没来，倒等来三条汉子。为首那人抱拳道：“沈爷，我们东家请你过府一叙。”',
  '',
  '沈砚没有动，只把手按在刀柄上，看着河面上那层薄冰。',
].join('\n')

const SAMPLE_TXT = ['第一章 渡口', '', BODY, '', '第二章 旧宅', '', BODY, '', '第三章 集上', '', BODY].join('\n')

interface Harness {
  deps: RewriteDeps
  bookId: string
  close: () => void
}

/** 从 user 消息里把 @@p<id>@@ 段落抠出来，模拟一个守规矩的模型 */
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

/**
 * 假模型也要"真改"：每 8 个字插一个"嗯"，把原文的连续片段打断。
 * 否则输出和原文一模一样，会被「改得太浅」那条闸拦下并重试（那条规则有自己的测试）。
 */
function retell(text: string): string {
  return text.replace(/([\s\S]{8})/g, '$1嗯')
}

function compliantClient(): LlmClient {
  return {
    chat: async (request) => {
      const user = request.messages[1]?.content ?? ''
      const blocks = markersFrom(user)
      const text = blocks.map((block) => `@@p${block.id}@@ ${retell(block.text)}`).join('\n\n')
      return { text, usage: { input: 900, output: 800 }, finishReason: 'stop', latencyMs: 5 }
    },
    stream: async () => {
      throw new Error('改写不用流式')
    },
  }
}

function textOnlyClient(): LlmClient {
  return {
    chat: async () => ({ text: '这就是模型直接写的一段话，没有任何标记。', usage: { input: 900, output: 30 }, finishReason: 'stop', latencyMs: 5 }),
    stream: async () => {
      throw new Error('改写不用流式')
    },
  }
}

async function setup(client: LlmClient, text: string = SAMPLE_TXT): Promise<Harness> {
  const dataDir = await mkdtemp(join(tmpdir(), 'booktalk-rewrite-'))
  tempDirs.push(dataDir)
  const db = openDb(':memory:')
  migrate(db.raw, resolveMigrationsDir())
  const logger = createLogger({ level: 'error', sink: () => undefined })
  const { book } = await importBook(
    { dataDir, db: db.raw, logger },
    { filename: '改写样书.txt', buffer: Buffer.from(text, 'utf8') },
  )
  const providers = new ProviderStore(db.raw, createKeyCipher(Buffer.alloc(32, 9)))
  providers.create({ name: '假端点', baseUrl: 'https://fake.local/v1', model: 'fake-model', apiKey: 'k', priceIn: 1, priceOut: 8 })

  return {
    bookId: book.id,
    deps: { dataDir, providers, logger, clientFactory: () => client },
    close: () => db.raw.close(),
  }
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('rewriteChapter', () => {
  it('按段落对齐改写并落盘', async () => {
    const h = await setup(compliantClient())
    const version = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2' })

    expect(version.status).toBe('ok')
    expect(version.issues).toHaveLength(0)
    expect(version.blocks.length).toBeGreaterThan(1)
    expect(version.blocks.every((block) => block.rewritten !== '')).toBe(true)
    expect(version.meta.attempts).toBe(1)
    expect(version.meta.cost?.amount).toBeGreaterThan(0)

    const saved = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')
    expect(saved?.blocks).toHaveLength(version.blocks.length)
    expect(saved?.status).toBe('ok')
    expect(saved?.anchors).toEqual(version.anchors)
    h.close()
  })

  it('长章自动切块，每块都过校验，所有段落仍然有结果', async () => {
    let calls = 0
    const client: LlmClient = {
      chat: async (request) => {
        calls += 1
        const blocks = markersFrom(request.messages[1]?.content ?? '')
        return {
          text: blocks.map((block) => `@@p${block.id}@@ ${retell(block.text)}`).join('\n\n'),
          usage: { input: 100, output: 100 },
          finishReason: 'stop',
          latencyMs: 2,
        }
      },
      stream: async () => {
        throw new Error('改写不用流式')
      },
    }
    const longChapter = ['第一章 长章', '', '风从渡口吹来。'.repeat(1_000)].join('\n')
    const h = await setup(client, longChapter)
    const version = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2' })

    expect(calls).toBeGreaterThan(1)
    expect(version.status).toBe('ok')
    expect(version.blocks.length).toBeGreaterThan(1)
    expect(version.blocks.every((block) => block.rewritten !== '')).toBe(true)
    expect(version.meta.attempts).toBe(calls)
    h.close()
  })

  it('R1 超长章不再拒绝：改为分块重写', async () => {
    let calls = 0
    const client: LlmClient = {
      chat: async (request) => {
        calls += 1
        const user = request.messages[1]?.content ?? ''
        const source = user.split('【原文】\n')[1] ?? user
        return { text: source, usage: { input: 100, output: 100 }, finishReason: 'stop', latencyMs: 1 }
      },
      stream: async () => {
        throw new Error('改写不用流式')
      },
    }
    const huge = ['第一章 超长', '', '风从渡口吹来，他站了很久。'.repeat(1_500)].join('\n')
    const h = await setup(client, huge)
    const version = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'R1' })

    expect(calls).toBeGreaterThan(1)
    expect(version.status).not.toBe('failed')
    expect(version.blocks).toHaveLength(0)
    h.close()
  })

  it('整章字数超过总上限时明确拒绝，不去烧模型', async () => {
    let calls = 0
    const client: LlmClient = {
      chat: async () => {
        calls += 1
        throw new Error('不该被调用')
      },
      stream: async () => {
        throw new Error('改写不用流式')
      },
    }
    // 12 万字以上：分块也救不了，直接说清楚。
    // 要造出一个「一整章就超限」的样本，必须有 3 个标题，否则 chapterize 会按 3000 字自动分节。
    const body = Array.from({ length: 60 }, () => '风从渡口吹来，他站了很久，天已经黑透了。'.repeat(100))
    const huge = ['第一章 巨章', '', body.join('\n\n'), '', '第二章 短章', '', '短短一段。', '', '第三章 短章', '', '也短。'].join('\n')
    const h = await setup(client, huge)
    await expect(
      rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'R1' }),
    ).rejects.toMatchObject({ code: 'E_PARSE_INPUT' })
    expect(calls).toBe(0)
    h.close()
  })

  it('打开 AI 二次复核后，逐段初稿会再走一次审校', async () => {
    let calls = 0
    const client: LlmClient = {
      chat: async (request) => {
        calls += 1
        const system = request.messages[0]?.content ?? ''
        const user = request.messages[1]?.content ?? ''
        if (system.includes('审校编辑')) {
          const draft = user.split('【初稿】')[1] ?? ''
          const blocks = markersFrom(draft)
          return {
            text: blocks.map((block) => `@@p${block.id}@@ 二次改${block.text}`).join('\n\n'),
            usage: { input: 200, output: 200 },
            finishReason: 'stop',
            latencyMs: 2,
          }
        }
        const blocks = markersFrom(user)
        return {
          text: blocks.map((block) => `@@p${block.id}@@ ${retell(block.text)}`).join('\n\n'),
          usage: { input: 100, output: 100 },
          finishReason: 'stop',
          latencyMs: 2,
        }
      },
      stream: async () => {
        throw new Error('改写不用流式')
      },
    }
    const h = await setup(client)
    const version = await rewriteChapter(h.deps, {
      bookId: h.bookId,
      chapterIdx: 0,
      styleId: 'storyteller',
      mode: 'L2',
      tuning: {
        styleStrength: 'normal',
        colloquial: 'neutral',
        detail: 'standard',
        temperature: 'standard',
        lockTerms: false,
        secondPass: true,
      },
    })

    expect(calls).toBe(2)
    expect(version.meta.attempts).toBe(2)
    expect(version.meta.usage).toEqual({ input: 300, output: 300 })
    expect(version.blocks.every((block) => block.rewritten.startsWith('二次改'))).toBe(true)
    expect(version.status).toBe('ok')
    h.close()
  })

  it('整章重写也能二次复核，终稿替换初稿', async () => {
    let calls = 0
    const client: LlmClient = {
      chat: async (request) => {
        calls += 1
        const system = request.messages[0]?.content ?? ''
        const user = request.messages[1]?.content ?? ''
        if (system.includes('审校编辑')) {
          const draft = user.split('【初稿】')[1]?.trim() ?? ''
          return {
            text: `终稿：${draft}`,
            usage: { input: 200, output: 200 },
            finishReason: 'stop',
            latencyMs: 2,
          }
        }
        const original = user.split('【原文】')[1]?.trim() ?? ''
        return {
          text: retell(original),
          usage: { input: 100, output: 100 },
          finishReason: 'stop',
          latencyMs: 2,
        }
      },
      stream: async () => {
        throw new Error('改写不用流式')
      },
    }
    const h = await setup(client)
    const version = await rewriteChapter(h.deps, {
      bookId: h.bookId,
      chapterIdx: 0,
      styleId: 'storyteller',
      mode: 'R1',
      tuning: {
        styleStrength: 'normal',
        colloquial: 'neutral',
        detail: 'standard',
        temperature: 'standard',
        lockTerms: false,
        secondPass: true,
      },
    })

    expect(calls).toBe(2)
    expect(version.meta.attempts).toBe(2)
    expect(version.text?.startsWith('终稿：')).toBe(true)
    h.close()
  })

  it('标题块不参与改写（不会把章名当正文改一遍）', async () => {
    const h = await setup(compliantClient())
    const chapter = await readChapterFile(h.deps.dataDir, h.bookId, 0)
    const version = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'classical', mode: 'L2' })

    const headingIds = chapter.blocks.filter((block) => block.kind === 'heading').map((block) => block.id)
    for (const id of headingIds) {
      expect(version.blocks.some((block) => block.id === id)).toBe(false)
    }
    h.close()
  })

  it('模型不按协议时重试一次，仍然失败就落盘 failed 并保留原始输出', async () => {
    const h = await setup(textOnlyClient())
    const version = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2' })

    expect(version.status).toBe('failed')
    expect(version.meta.attempts).toBe(2)
    expect(version.raw).toContain('没有任何标记')
    expect(version.issues.length).toBeGreaterThan(0)
    h.close()
  })

  it('第一次不按协议、第二次改对，则成功', async () => {
    let calls = 0
    const flaky: LlmClient = {
      chat: async (request) => {
        calls += 1
        if (calls === 1) {
          return { text: '第一次乱写，没有标记。', usage: { input: 100, output: 10 }, finishReason: 'stop', latencyMs: 2 }
        }
        const blocks = markersFrom(request.messages[1]?.content ?? '')
        return {
          text: blocks.map((block) => `@@p${block.id}@@ ${retell(block.text)}`).join('\n\n'),
          usage: { input: 900, output: 800 },
          finishReason: 'stop',
          latencyMs: 5,
        }
      },
      stream: async () => {
        throw new Error('改写不用流式')
      },
    }
    const h = await setup(flaky)
    const version = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'academic', mode: 'L2' })

    expect(version.status).toBe('ok')
    expect(version.meta.attempts).toBe(2)
    // 第一次乱写的 token 也要算进成本
    expect(version.meta.usage).toEqual({ input: 1_000, output: 810 })
    h.close()
  })

  it('重写没通过校验时保留上一版，不把好的结果覆盖成坏的', async () => {
    let healthy = true
    const switchable: LlmClient = {
      chat: async (request) => {
        if (!healthy) {
          return { text: '这次模型没按格式来。', usage: { input: 100, output: 10 }, finishReason: 'stop', latencyMs: 2 }
        }
        const blocks = markersFrom(request.messages[1]?.content ?? '')
        return {
          text: blocks.map((block) => `@@p${block.id}@@ ${retell(block.text)}`).join('\n\n'),
          usage: { input: 900, output: 800 },
          finishReason: 'stop',
          latencyMs: 5,
        }
      },
      stream: async () => {
        throw new Error('改写不用流式')
      },
    }
    const h = await setup(switchable)
    const first = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2' })
    expect(first.status).toBe('ok')

    healthy = false
    const second = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2' })
    expect(second.status).toBe('failed')
    expect(second.saved).toBe(false)

    const saved = await readRewrite(h.deps.dataDir, h.bookId, 0, 'storyteller', 'L2')
    expect(saved?.status).toBe('ok')
    expect(saved?.meta.createdAt).toBe(first.meta.createdAt)
    h.close()
  })

  it('未知风格与未配置模型都给出明确错误码', async () => {
    const h = await setup(compliantClient())
    await expect(
      rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'not-a-style', mode: 'L2' }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' })

    for (const provider of h.deps.providers.list()) h.deps.providers.remove(provider.id)
    await expect(
      rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2' }),
    ).rejects.toMatchObject({ code: 'E_LLM_NOT_CONFIGURED' })
    h.close()
  })

  it('第一遍照抄原文：带着更强的要求重来一次，第二遍真改才算过', async () => {
    const systems: string[] = []
    let calls = 0
    const client: LlmClient = {
      chat: async (request) => {
        calls += 1
        systems.push(request.messages[0]?.content ?? '')
        const blocks = markersFrom(request.messages[1]?.content ?? '')
        const text = blocks
          .map((block) => `@@p${block.id}@@ ${calls === 1 ? block.text : retell(block.text)}`)
          .join('\n\n')
        return { text, usage: { input: 100, output: 100 }, finishReason: 'stop', latencyMs: 2 }
      },
      stream: async () => {
        throw new Error('改写不用流式')
      },
    }
    const h = await setup(client)
    const version = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2' })

    expect(calls).toBe(2)
    expect(version.meta.attempts).toBe(2)
    expect(version.status).toBe('ok')
    // 第二遍带上了具体的不满，而不是只说“再试一次”
    expect(systems[1]).toContain('【上一次的问题】')
    expect(systems[1]).toContain('太浅')
    h.close()
  })

  it('两遍都照抄：留最后一版并标「待复核」，不判失败', async () => {
    const client: LlmClient = {
      chat: async (request) => {
        const blocks = markersFrom(request.messages[1]?.content ?? '')
        return {
          text: blocks.map((block) => `@@p${block.id}@@ ${block.text}`).join('\n\n'),
          usage: { input: 100, output: 100 },
          finishReason: 'stop',
          latencyMs: 2,
        }
      },
      stream: async () => {
        throw new Error('改写不用流式')
      },
    }
    const h = await setup(client)
    const version = await rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 0, styleId: 'storyteller', mode: 'L2' })

    expect(version.status).toBe('needs_review')
    expect(version.issues.some((issue) => issue.kind === 'tooSimilar')).toBe(true)
    expect(version.blocks).toHaveLength(3)
    h.close()
  })

  it('章节不存在时抛 404，不会白跑模型', async () => {
    const h = await setup(compliantClient())
    await expect(
      rewriteChapter(h.deps, { bookId: h.bookId, chapterIdx: 99, styleId: 'storyteller', mode: 'L2' }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' })
    h.close()
  })
})
