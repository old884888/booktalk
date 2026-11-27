import { AppError, isAppError } from '@booktalk/core'

import type { RetryPolicy } from './retry'
import { DEFAULT_RETRY_POLICY, backoffDelay, isRetryableStatus } from './retry'
import type { ChatRequest, ChatResult, DeltaHandler, LlmClient, ProviderConfig, ThinkingMode } from './types'

export interface ClientOptions {
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  now?: () => number
  policy?: RetryPolicy
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 60_000
/** 推理型模型空正文时，最多把输出预算放大到这个数再试一次 */
const MAX_ESCALATED_TOKENS = 16_000

const NO_THINKING_HINT = '\n\n【重要】直接输出改写后的正文，不要输出任何思考过程、分析、解释或前后缀。'

interface OpenAiMessage {
  content?: string | null
  /** 推理型模型会把思考过程放在这里，正文为空时它就是线索 */
  reasoning_content?: string | null
}

interface OpenAiCompletion {
  choices?: Array<{ message?: OpenAiMessage; finish_reason?: string; delta?: { content?: string } }>
  usage?: { prompt_tokens?: number; completion_tokens?: number }
  error?: { message?: string }
}

interface ClientContext {
  config: ProviderConfig
  fetchImpl: typeof fetch
  sleep: (ms: number) => Promise<void>
  random: () => number
  now: () => number
  policy: RetryPolicy
  timeoutMs: number
  endpoint: string
  thinking: ThinkingMode
}

/**
 * 思考模式的参数映射。业界没有统一字段，这里把几种常见写法一起带上，
 * 网关不认就靠 400 降级兜底重试（见 chatWithRetry）。
 */
function thinkingParams(mode: ThinkingMode): Record<string, unknown> {
  if (mode === 'auto') return {}
  if (mode === 'off') {
    return {
      reasoning_effort: 'minimal',
      thinking: { type: 'disabled' },
      enable_thinking: false,
    }
  }
  return { reasoning_effort: mode }
}

export function hasThinkingParams(mode: ThinkingMode): boolean {
  return Object.keys(thinkingParams(mode)).length > 0
}

/**
 * OpenAI 兼容协议的薄客户端。只做四件事：拼请求、重试、超时、把错误翻译成 AppError。
 * 不引任何 SDK：各家厂商的 base_url 都能配，行为才可预测。
 */
export function createLlmClient(config: ProviderConfig, options: ClientOptions = {}): LlmClient {
  const context: ClientContext = {
    config,
    fetchImpl: options.fetchImpl ?? fetch,
    sleep: options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
    random: options.random ?? Math.random,
    now: options.now ?? (() => Date.now()),
    policy: options.policy ?? DEFAULT_RETRY_POLICY,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    endpoint: `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`,
    thinking: config.thinking ?? 'auto',
  }

  return {
    chat: (request, signal) => chatWithRetry(context, request, signal),
    stream: (request, onDelta, signal) => streamOnce(context, request, onDelta, signal),
  }
}

async function chatWithRetry(context: ClientContext, request: ChatRequest, external?: AbortSignal): Promise<ChatResult> {
  let lastError: unknown = null
  let escalated = false
  let current = request
  // 厂商不认思考参数时会 400：关掉附加参数再试一次，别让功能变成故障源
  let includeExtras = hasThinkingParams(context.thinking)

  for (let attempt = 1; attempt <= context.policy.maxAttempts; attempt += 1) {
    try {
      return await chatOnce(context, current, external, includeExtras)
    } catch (error) {
      lastError = error
      if (isParamRejection(error) && includeExtras) {
        includeExtras = false
        continue
      }
      // 推理型模型把预算全烧在思考上：加大预算 + 明确要求别思考，再试一次
      if (wantsEscalation(error) && !escalated) {
        escalated = true
        current = {
          ...request,
          maxTokens: Math.min(MAX_ESCALATED_TOKENS, Math.max(1, request.maxTokens) * 3),
          messages: withNoThinkingHint(request.messages),
        }
        continue
      }
      if (!shouldRetryAgain(error, attempt, context.policy)) break
      await context.sleep(backoffDelay(attempt, context.policy, context.random))
    }
  }
  throw isAppError(lastError) ? lastError : toTransportError(lastError)
}

function isParamRejection(error: unknown): boolean {
  return isAppError(error) && error.code === 'E_LLM_REQUEST' && error.context.status === 400
}

function wantsEscalation(error: unknown): boolean {
  return isAppError(error) && error.context.escalate === true
}

function withNoThinkingHint(messages: ChatRequest['messages']): ChatRequest['messages'] {
  const hasSystem = messages.some((message) => message.role === 'system')
  if (!hasSystem) return [{ role: 'system', content: NO_THINKING_HINT.trim() }, ...messages]
  return messages.map((message) =>
    message.role === 'system' ? { ...message, content: `${message.content}${NO_THINKING_HINT}` } : message,
  )
}

function shouldRetryAgain(error: unknown, attempt: number, policy: RetryPolicy): boolean {
  return isAppError(error) && error.retriable && attempt < policy.maxAttempts
}

async function chatOnce(
  context: ClientContext,
  request: ChatRequest,
  external: AbortSignal | undefined,
  includeExtras: boolean,
): Promise<ChatResult> {
  const started = context.now()
  const response = await post(context, request, false, external, includeExtras)
  const payload = await parseJson(response)

  if (payload.error?.message) {
    throw new AppError('E_LLM_REQUEST', payload.error.message, { retriable: false })
  }
  const choice = payload.choices?.[0]
  const text = choice?.message?.content ?? ''
  if (text.trim() === '') throw emptyContentError(choice)

  return {
    text,
    usage: {
      input: payload.usage?.prompt_tokens ?? 0,
      output: payload.usage?.completion_tokens ?? 0,
    },
    finishReason: choice?.finish_reason ?? 'stop',
    latencyMs: context.now() - started,
  }
}

/**
 * 空正文有四种完全不同的原因，混成一个"返回空"没法排查。
 * 这里把 finish_reason 和 reasoning_content 都译成人话。
 */
function emptyContentError(choice: NonNullable<OpenAiCompletion['choices']>[number] | undefined): AppError {
  const finish = choice?.finish_reason ?? '未知'
  const reasoning = choice?.message?.reasoning_content ?? ''
  const hasReasoning = reasoning.trim() !== ''

  if (hasReasoning) {
    return new AppError(
      'E_LLM_PARSE',
      `模型只思考不落笔：thinking 用了 ${reasoning.length} 字，正文为空（finish_reason=${finish}）。已自动加大输出预算重试过一次；如果还是这样，说明这个模型是推理型，不适合改写，请换成普通的对话/写作模型`,
      { retriable: false, context: { escalate: true, finishReason: finish, reasoningChars: reasoning.length } },
    )
  }
  if (finish === 'length') {
    return new AppError('E_LLM_PARSE', '模型还没写完就撞上了输出长度上限（finish_reason=length），把片段长度调小或调大 max_tokens 都行', {
      retriable: false,
      context: { finishReason: finish },
    })
  }
  if (finish === 'content_filter') {
    return new AppError('E_LLM_PARSE', '内容被厂商的审核拦截了（finish_reason=content_filter）', { retriable: false })
  }
  return new AppError('E_LLM_PARSE', `模型返回了空内容（finish_reason=${finish}），换个模型或稍后重试`, {
    retriable: true,
    context: { finishReason: finish },
  })
}

function buildHeaders(context: ClientContext): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (context.config.apiKey !== '') headers.Authorization = `Bearer ${context.config.apiKey}`
  return headers
}

function buildBody(context: ClientContext, request: ChatRequest, stream: boolean, includeExtras: boolean): string {
  return JSON.stringify({
    model: context.config.model,
    messages: request.messages,
    temperature: request.temperature,
    max_tokens: request.maxTokens,
    stream,
    ...(request.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    ...(includeExtras ? thinkingParams(context.thinking) : {}),
  })
}

function signalFor(context: ClientContext, external?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(context.timeoutMs)
  return external ? AbortSignal.any([timeout, external]) : timeout
}

async function post(
  context: ClientContext,
  request: ChatRequest,
  stream: boolean,
  external: AbortSignal | undefined,
  includeExtras: boolean,
): Promise<Response> {
  let response: Response
  try {
    response = await context.fetchImpl(context.endpoint, {
      method: 'POST',
      headers: buildHeaders(context),
      body: buildBody(context, request, stream, includeExtras),
      signal: signalFor(context, external),
    })
  } catch (error) {
    throw toTransportError(error)
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new AppError('E_LLM_REQUEST', `模型接口返回 ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`, {
      retriable: isRetryableStatus(response.status),
      context: { status: response.status, endpoint: context.endpoint },
    })
  }
  return response
}

async function streamOnce(
  context: ClientContext,
  request: ChatRequest,
  onDelta: DeltaHandler,
  external?: AbortSignal,
): Promise<ChatResult> {
  const started = context.now()
  const response = await post(context, request, true, external, hasThinkingParams(context.thinking))
  if (!response.body) throw new AppError('E_LLM_PARSE', '模型接口没有返回流', { retriable: true })

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  let finishReason = 'stop'

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const parsed = parseStreamLine(line)
      if (!parsed) continue
      const delta = parsed.choices?.[0]?.delta?.content ?? ''
      if (delta !== '') {
        text += delta
        onDelta(delta)
      }
      const reason = parsed.choices?.[0]?.finish_reason
      if (reason) finishReason = reason
    }
  }

  if (text.trim() === '') throw new AppError('E_LLM_PARSE', '模型流式返回了空内容', { retriable: true })
  return { text, usage: { input: 0, output: 0 }, finishReason, latencyMs: context.now() - started }
}

function parseStreamLine(line: string): OpenAiCompletion | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('data:')) return null
  const data = trimmed.slice(5).trim()
  if (data === '' || data === '[DONE]') return null
  try {
    return JSON.parse(data) as OpenAiCompletion
  } catch {
    // 流里偶发半包，跳过即可，不要因此中断整段
    return null
  }
}

async function parseJson(response: Response): Promise<OpenAiCompletion> {
  try {
    return (await response.json()) as OpenAiCompletion
  } catch (error) {
    throw new AppError('E_LLM_PARSE', '模型返回的不是合法 JSON', { retriable: true, cause: error })
  }
}

function toTransportError(error: unknown): AppError {
  if (isAppError(error)) return error
  const name = (error as { name?: string }).name
  if (name === 'AbortError' || name === 'TimeoutError') {
    return new AppError('E_LLM_TIMEOUT', '模型请求超时或被取消', { retriable: true })
  }
  const message = error instanceof Error ? error.message : String(error)
  return new AppError('E_LLM_REQUEST', `请求模型失败：${message}`, { retriable: true, cause: error })
}
