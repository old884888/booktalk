export type ChatRole = 'system' | 'user' | 'assistant'

/**
 * 思考模式。各家参数名不统一（reasoning_effort / thinking / enable_thinking），
 * 所以这里只表达"意图"，具体字段由 client 按惯例拼，拼错了会自动降级重试。
 */
export const THINKING_MODES = ['auto', 'off', 'low', 'medium', 'high'] as const
export type ThinkingMode = (typeof THINKING_MODES)[number]

export const THINKING_LABELS: Record<ThinkingMode, string> = {
  auto: '跟随模型默认',
  off: '关闭思考（最快最省）',
  low: '低强度思考',
  medium: '中强度思考',
  high: '高强度思考',
}

export interface ChatMessage {
  role: ChatRole
  content: string
}

export interface TokenUsage {
  input: number
  output: number
}

export interface ChatRequest {
  model: string
  messages: ChatMessage[]
  temperature: number
  maxTokens: number
  /** 要求模型返回严格 JSON（只用于元信息，正文走标记协议） */
  jsonMode: boolean
}

export interface ChatResult {
  text: string
  usage: TokenUsage
  finishReason: string
  latencyMs: number
}

export interface ProviderConfig {
  id: string
  name: string
  /** OpenAI 兼容端点，如 https://api.deepseek.com/v1 */
  baseUrl: string
  model: string
  apiKey: string
  /** 不填等于 auto */
  thinking?: ThinkingMode | undefined
}

export type DeltaHandler = (delta: string) => void

/** 所有模型访问的唯一入口。业务层只依赖这个接口，不认识任何厂商 */
export interface LlmClient {
  chat(request: ChatRequest, signal?: AbortSignal): Promise<ChatResult>
  stream(request: ChatRequest, onDelta: DeltaHandler, signal?: AbortSignal): Promise<ChatResult>
}
