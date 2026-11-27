#!/usr/bin/env node
/**
 * 本地模拟模型服务：只实现 OpenAI 兼容协议的一小部分。
 * 用途：没有 API Key 时也能把「试穿」整条链路跑通、看界面效果。
 * 它不是真模型——返回的是按风格套壳的占位文本，别拿它评估质量。
 *
 *   node scripts/mock-llm.mjs        # 默认 http://127.0.0.1:8899/v1
 */
import { createServer } from 'node:http'

const PORT = Number(process.env.MOCK_PORT ?? 8899)
/** 故意慢一点，用来观察进度条、并发效果（默认不延迟） */
const DELAY_MS = Number(process.env.MOCK_DELAY_MS ?? 0)

function styleNameOf(system) {
  const matched = /名称：(.+)/.exec(system)
  return matched?.[1]?.trim() ?? '默认'
}

function extractOriginal(user) {
  const marker = user.lastIndexOf('【原文】')
  if (marker >= 0) return user.slice(marker + '【原文】'.length).trim()
  const blocks = markerBlocks(user)
  return blocks.length > 0 ? blocks.map((block) => block.text).join('\n\n') : user.trim()
}

/** 整章改写走标记协议：把 @@p<id>@@ 段落原样解析出来，改写时保留 id */
function markerBlocks(text) {
  const blocks = []
  let current = null
  for (const line of text.split('\n')) {
    const matched = /^@@p([A-Za-z0-9_-]{1,64})@@[ \t]?(.*)$/.exec(line)
    if (matched) {
      if (current) blocks.push(current)
      current = { id: matched[1], text: matched[2] }
      continue
    }
    if (current) current.text += `\n${line}`
  }
  if (current) blocks.push(current)
  return blocks.filter((block) => block.text.trim() !== '')
}

/** 按风格给每段加一个短开头，长度变化很小，不会触发长度窗口告警 */
function flavor(style, text) {
  const map = {
    说书人: '话说，',
    幽默历史叙事: '说白了，',
    古典世情: '却说，',
    学术论文: '就材料看，',
  }
  return `${map[style] ?? ''}${text}`
}

function rewriteChapter(style, blocks) {
  return blocks.map((block) => `@@p${block.id}@@ ${flavor(style, block.text)}`).join('\n\n')
}

function rewrite(style, original) {
  const cut = original.slice(0, 120).replace(/\s+/g, '')
  const map = {
    说书人: `话说这日，天色将晚。${cut}——列位看官，这一节先按下不表，且听下回分解。`,
    幽默历史叙事: `先说结论：这事没表面那么复杂。${cut}。你以为是在讲道理，其实是在讲实力。`,
    古典世情: `却说那日风紧，人立檐下。${cut}。半晌无言，只闻得更漏声声。`,
    学术论文: `就现有材料看，这一段落可归纳为三个层次。其一，${cut}。其二，相关条件尚未具备。其三，尚需更多证据。`,
  }
  return map[style] ?? `【${style}】${cut}`
}

/** 整章重写（R1/R2）：按空行切段、逐段套壳，长度几乎不变，能通过 0.75～1.25 的窗口 */
function rewriteWhole(style, original) {
  return original
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
    .map((paragraph) => flavor(style, paragraph))
    .join('\n\n')
}

/** 风格卡起草：固定返回一张合法卡，用来验证「起草 → 预填 → 保存」整条链路 */
function draftStyleCard(system) {
  const fromBook = system.includes('文体分析师')
  return JSON.stringify({
    name: fromBook ? '模拟书体' : '模拟风格',
    tagline: fromBook ? '从书里学来的节奏' : '一句话说清味道',
    description: fromBook ? '模拟：句子偏短，动词多，转折快。' : '模拟：短句、口语、有现场感。',
    voice: '过来人，对着熟人讲，允许插话和停顿。',
    diction: '短句为主，少成语，动词密。',
    techniques: ['先给结果，再交代来路', '关键处停一下，解释一句'],
    avoid: ['不要升华', '不要排比'],
    samples: ['那年冬天冷得早，河面结了薄冰。', '他说不疼，后来也没再提。'],
    recommendedMode: 'L2',
  })
}

const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url?.endsWith('/models')) {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ object: 'list', data: [{ id: 'mock-writer', object: 'model' }] }))
    return
  }

  if (request.method !== 'POST' || !request.url?.endsWith('/chat/completions')) {
    response.writeHead(404, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ error: { message: 'not found' } }))
    return
  }

  let raw = ''
  request.on('data', (chunk) => {
    raw += chunk
  })
  request.on('end', () => {
    let body = {}
    try {
      body = JSON.parse(raw)
    } catch {
      response.writeHead(400, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'bad json' } }))
      return
    }

    const messages = body.messages ?? []
    const system = messages.find((message) => message.role === 'system')?.content ?? ''
    const user = messages.find((message) => message.role === 'user')?.content ?? ''
    const style = styleNameOf(system)
    const blocks = markerBlocks(user)
    const draft = system.includes('你是风格卡设计师') || system.includes('文体分析师')
    const whole = system.includes('整章重写')
    const content = draft
      ? draftStyleCard(system)
      : whole
        ? rewriteWhole(style, extractOriginal(user))
        : blocks.length > 0
          ? rewriteChapter(style, blocks)
          : rewrite(style, extractOriginal(user))
    const usage = {
      prompt_tokens: Math.ceil((system.length + user.length) / 1.5),
      completion_tokens: Math.ceil(content.length / 1.5),
    }

    console.log(
      `[mock] ${new Date().toISOString()} style=${style} blocks=${blocks.length} draft=${draft} whole=${whole} tuning=${system.includes('【改写强度】')} temp=${body.temperature ?? '-'} chars=${content.length}`,
    )

    if (body.stream) {
      response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      })
      const pieces = content.match(/[\s\S]{1,12}/g) ?? []
      for (const piece of pieces) {
        response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`)
      }
      response.write('data: [DONE]\n\n')
      response.end()
      return
    }

    response.writeHead(200, { 'Content-Type': 'application/json' })
    const payload = JSON.stringify({
      id: `mock-${Date.now()}`,
      object: 'chat.completion',
      model: body.model ?? 'mock-writer',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage,
    })
    if (DELAY_MS > 0) setTimeout(() => response.end(payload), DELAY_MS)
    else response.end(payload)
  })
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock] OpenAI 兼容模拟端点已启动：http://127.0.0.1:${PORT}/v1`)
  console.log('[mock] 在「模型设置」里填：接口地址 http://127.0.0.1:8899/v1，模型 mock-writer，Key 随便填')
})
