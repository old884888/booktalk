import { describe, expect, it } from 'vitest'

import { createLlmClient } from './client'
import type { ChatRequest, ProviderConfig } from './types'

const config: ProviderConfig = {
  id: 'p1',
  name: '测试端点',
  baseUrl: 'https://api.example.com/v1/',
  model: 'test-model',
  apiKey: 'sk-test-123456',
}

const request: ChatRequest = {
  model: 'test-model',
  messages: [{ role: 'user', content: '你好' }],
  temperature: 0.8,
  maxTokens: 100,
  jsonMode: false,
}

function completion(text: string): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: text }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 120, completion_tokens: 80 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
}

function noSleep(): Promise<void> {
  return Promise.resolve()
}

describe('createLlmClient.chat', () => {
  it('解析正文与用量，并带上鉴权头', async () => {
    let seenHeaders: Record<string, string> = {}
    let seenUrl = ''
    const client = createLlmClient(config, {
      sleep: noSleep,
      now: () => 1_000,
      fetchImpl: async (input, init) => {
        seenUrl = String(input)
        seenHeaders = (init?.headers ?? {}) as Record<string, string>
        return completion('改写后的正文')
      },
    })

    const result = await client.chat(request)
    expect(result.text).toBe('改写后的正文')
    expect(result.usage).toEqual({ input: 120, output: 80 })
    expect(seenUrl).toBe('https://api.example.com/v1/chat/completions')
    expect(seenHeaders.Authorization).toBe('Bearer sk-test-123456')
  })

  it('429 会按退避重试，第二次成功', async () => {
    const sleeps: number[] = []
    let calls = 0
    const client = createLlmClient(config, {
      sleep: async (ms) => {
        sleeps.push(ms)
      },
      random: () => 0,
      fetchImpl: async () => {
        calls += 1
        return calls === 1 ? new Response('busy', { status: 429 }) : completion('第二次成功')
      },
    })

    const result = await client.chat(request)
    expect(result.text).toBe('第二次成功')
    expect(calls).toBe(2)
    expect(sleeps).toEqual([800])
  })

  it('4xx 参数错误不重试', async () => {
    let calls = 0
    const client = createLlmClient(config, {
      sleep: noSleep,
      fetchImpl: async () => {
        calls += 1
        return new Response('bad request', { status: 400 })
      },
    })

    await expect(client.chat(request)).rejects.toMatchObject({ code: 'E_LLM_REQUEST', retriable: false })
    expect(calls).toBe(1)
  })

  it('5xx 重试到上限后抛出可重试错误', async () => {
    let calls = 0
    const client = createLlmClient(config, {
      sleep: noSleep,
      policy: { maxAttempts: 3, baseMs: 10, maxMs: 20 },
      fetchImpl: async () => {
        calls += 1
        return new Response('server error', { status: 500 })
      },
    })

    await expect(client.chat(request)).rejects.toMatchObject({ code: 'E_LLM_REQUEST', retriable: true })
    expect(calls).toBe(3)
  })

  it('超时映射成可重试的 E_LLM_TIMEOUT', async () => {
    const client = createLlmClient(config, {
      timeoutMs: 20,
      sleep: noSleep,
      policy: { maxAttempts: 1, baseMs: 10, maxMs: 10 },
      fetchImpl: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
        }),
    })

    await expect(client.chat(request)).rejects.toMatchObject({ code: 'E_LLM_TIMEOUT', retriable: true })
  })

  it('返回空内容视为可重试的解析失败', async () => {
    const client = createLlmClient(config, {
      sleep: noSleep,
      policy: { maxAttempts: 1, baseMs: 10, maxMs: 10 },
      fetchImpl: async () => completion('   '),
    })

    await expect(client.chat(request)).rejects.toMatchObject({ code: 'E_LLM_PARSE', retriable: true })
  })

  it('正文空但只有推理内容时，自动加大预算重试一次', async () => {
    const seen: number[] = []
    let calls = 0
    const client = createLlmClient(config, {
      sleep: noSleep,
      fetchImpl: async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { max_tokens?: number; messages?: Array<{ content: string }> }
        seen.push(body.max_tokens ?? 0)
        calls += 1
        if (calls === 1) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: '', reasoning_content: '让我先想想……'.repeat(20) }, finish_reason: 'length' }],
            }),
            { status: 200 },
          )
        }
        // 第二次应该带着"别思考"的提示
        expect(body.messages?.[0]?.content).toContain('不要输出任何思考过程')
        return completion('这次写出来了')
      },
    })

    const result = await client.chat(request)
    expect(result.text).toBe('这次写出来了')
    expect(seen).toHaveLength(2)
    expect(seen[1]).toBeGreaterThan(seen[0] ?? 0)
  })

  it('加预算后仍然只有推理内容时，给出换模型的建议', async () => {
    const client = createLlmClient(config, {
      sleep: noSleep,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '', reasoning_content: '思考中……' }, finish_reason: 'length' }],
          }),
          { status: 200 },
        ),
    })

    await expect(client.chat(request)).rejects.toMatchObject({ code: 'E_LLM_PARSE', retriable: false })
    await expect(client.chat(request)).rejects.toThrowError(/推理型/)
  })

  it('撞上长度上限时说清楚是截断', async () => {
    const client = createLlmClient(config, {
      sleep: noSleep,
      fetchImpl: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }), { status: 200 }),
    })

    await expect(client.chat(request)).rejects.toThrowError(/长度上限/)
  })

  it('接口返回 error 字段时直接失败且不重试', async () => {
    const client = createLlmClient(config, {
      sleep: noSleep,
      fetchImpl: async () => new Response(JSON.stringify({ error: { message: '额度不足' } }), { status: 200 }),
    })

    await expect(client.chat(request)).rejects.toMatchObject({ code: 'E_LLM_REQUEST', retriable: false })
  })
})

describe('createLlmClient 思考模式', () => {
  function captureBody(): { body: () => Record<string, unknown>; client: (mode: 'auto' | 'off' | 'low') => ReturnType<typeof createLlmClient> } {
    let last: Record<string, unknown> = {}
    const client = (mode: 'auto' | 'off' | 'low') =>
      createLlmClient(
        { ...config, thinking: mode },
        {
          sleep: noSleep,
          fetchImpl: async (_input, init) => {
            last = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
            return completion('ok')
          },
        },
      )
    return { body: () => last, client }
  }

  it('auto 不带任何额外参数', async () => {
    const harness = captureBody()
    await harness.client('auto').chat(request)
    expect(harness.body().reasoning_effort).toBeUndefined()
    expect(harness.body().enable_thinking).toBeUndefined()
  })

  it('off 同时带上三种常见写法的"关闭思考"参数', async () => {
    const harness = captureBody()
    await harness.client('off').chat(request)
    expect(harness.body().reasoning_effort).toBe('minimal')
    expect(harness.body().enable_thinking).toBe(false)
    expect(harness.body().thinking).toEqual({ type: 'disabled' })
  })

  it('low 只带 reasoning_effort', async () => {
    const harness = captureBody()
    await harness.client('low').chat(request)
    expect(harness.body().reasoning_effort).toBe('low')
    expect(harness.body().enable_thinking).toBeUndefined()
  })

  it('端点不认这些参数时自动降级重试', async () => {
    let calls = 0
    const client = createLlmClient(
      { ...config, thinking: 'off' },
      {
        sleep: noSleep,
        fetchImpl: async (_input, init) => {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          calls += 1
          if (parsed.enable_thinking !== undefined) return new Response('unknown field', { status: 400 })
          return completion('降级后成功')
        },
      },
    )

    const result = await client.chat(request)
    expect(result.text).toBe('降级后成功')
    expect(calls).toBe(2)
  })
})

describe('createLlmClient.stream', () => {
  it('按 SSE 增量回调，最终拼出全文', async () => {
    const encoder = new TextEncoder()
    const chunks = [
      'data: {"choices":[{"delta":{"content":"第一段"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"，第二段"}}]}\n\n',
      'data: [DONE]\n\n',
    ]
    const client = createLlmClient(config, {
      sleep: noSleep,
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
              controller.close()
            },
          }),
          { status: 200 },
        ),
    })

    const parts: string[] = []
    const result = await client.stream(request, (delta) => parts.push(delta))
    expect(parts.join('')).toBe('第一段，第二段')
    expect(result.text).toBe('第一段，第二段')
  })
})
