import type { AgentProviderApi } from './AgentService'

export interface LlmTextPart { type: 'text'; text: string }
export interface LlmImagePart { type: 'image'; data: string; mimeType: string }
export type LlmToolResultContentPart = LlmTextPart | LlmImagePart
export interface LlmThinkingPart { type: 'thinking'; thinking: string; signature?: string; redacted?: boolean }
export interface LlmToolCallPart { type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown> }
export type LlmAssistantPart = LlmTextPart | LlmThinkingPart | LlmToolCallPart

export interface LlmUsage {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  totalTokens: number
}

export type LlmStopReason = 'stop' | 'length' | 'toolUse' | 'error' | 'aborted'

export interface LlmUserMessage {
  role: 'user'
  content: string | Array<LlmTextPart | LlmImagePart>
  timestamp: number
}

export interface LlmAssistantMessage {
  role: 'assistant'
  content: LlmAssistantPart[]
  api: AgentProviderApi
  provider: string
  model: string
  usage: LlmUsage
  stopReason: LlmStopReason
  errorMessage?: string
  timestamp: number
}

export interface LlmToolResultMessage {
  role: 'toolResult'
  toolCallId: string
  toolName: string
  content: LlmToolResultContentPart[]
  isError: boolean
  /** Optional rich UI presentation attached for chat display (never serialized to the LLM provider). */
  presentation?: unknown
  timestamp: number
}

export type LlmMessage = LlmUserMessage | LlmAssistantMessage | LlmToolResultMessage

export interface LlmToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface LlmModelConfig {
  id: string
  api: AgentProviderApi
  provider: string
  baseUrl: string
  headers?: Record<string, string>
  contextWindow?: number
  maxTokens?: number
}

export interface LlmRequestContext {
  systemPrompt?: string
  messages: LlmMessage[]
  tools?: LlmToolDefinition[]
}

export interface LlmResponseMeta {
  status: number
  headers: Record<string, string>
}

export interface LlmStreamOptions {
  apiKey?: string
  headers?: Record<string, string>
  signal?: AbortSignal
  fetch?: typeof globalThis.fetch
  onPayload?: (payload: Record<string, unknown>) => Record<string, unknown> | void | Promise<Record<string, unknown> | void>
  onResponse?: (response: LlmResponseMeta) => void | Promise<void>
  onUpdate?: (partial: LlmAssistantMessage) => void
}

export interface SseEvent {
  event?: string
  data: string
}

export async function parseSseStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: SseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let eventName: string | undefined
  let dataLines: string[] = []
  let doneSignal = false

  const dispatchEvent = () => {
    if (dataLines.length === 0) {
      eventName = undefined
      return
    }
    const data = dataLines.join('\n')
    const currentEvent = eventName
    eventName = undefined
    dataLines = []
    if (data === '[DONE]') {
      doneSignal = true
      return
    }
    onEvent({ event: currentEvent, data })
  }

  const processLine = (rawLine: string) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (line === '') {
      dispatchEvent()
      return
    }
    if (line.startsWith(':')) {
      return
    }
    const colonIndex = line.indexOf(':')
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex)
    let value = colonIndex === -1 ? '' : line.slice(colonIndex + 1)
    if (value.startsWith(' ')) {
      value = value.slice(1)
    }
    if (field === 'event') {
      eventName = value
    } else if (field === 'data') {
      dataLines.push(value)
    }
  }

  try {
    while (!doneSignal) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {})
        break
      }
      const { value, done } = await reader.read()
      if (done) {
        buffer += decoder.decode()
        break
      }
      buffer += decoder.decode(value, { stream: true })
      let newlineIndex = buffer.indexOf('\n')
      while (newlineIndex !== -1 && !doneSignal) {
        const line = buffer.slice(0, newlineIndex)
        buffer = buffer.slice(newlineIndex + 1)
        processLine(line)
        newlineIndex = buffer.indexOf('\n')
      }
    }
    if (!doneSignal && buffer.length > 0) {
      processLine(buffer)
    }
    if (!doneSignal) {
      dispatchEvent()
    }
  } finally {
    reader.releaseLock()
  }
}

function createEmptyAssistantMessage(model: LlmModelConfig): LlmAssistantMessage {
  return {
    role: 'assistant',
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
    },
    stopReason: 'stop',
    timestamp: Date.now(),
  }
}

function snapshotAssistantMessage(message: LlmAssistantMessage): LlmAssistantMessage {
  return {
    ...message,
    content: message.content.map((part) => {
      if (part.type === 'toolCall') {
        return { ...part, arguments: { ...part.arguments } }
      }
      return { ...part }
    }),
    usage: { ...message.usage },
  }
}

function parseJsonArguments(raw: string): Record<string, unknown> {
  const trimmed = raw.trim()
  if (!trimmed) return {}
  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    return {}
  } catch {
    return {}
  }
}

function collectHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {}
  headers.forEach((value, key) => {
    result[key.toLowerCase()] = value
  })
  return result
}

function mergeHeaders(...sources: Array<Record<string, string> | undefined>): Record<string, string> {
  const merged: Record<string, string> = {}
  const keyMap = new Map<string, string>()
  for (const source of sources) {
    if (!source) continue
    for (const [key, value] of Object.entries(source)) {
      const lower = key.toLowerCase()
      const existingKey = keyMap.get(lower)
      if (existingKey && existingKey !== key) {
        delete merged[existingKey]
      }
      keyMap.set(lower, key)
      merged[key] = value
    }
  }
  return merged
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const lower = name.toLowerCase()
  return Object.keys(headers).some(k => k.toLowerCase() === lower)
}

function appendTextPart(content: LlmAssistantPart[], delta: string): void {
  if (!delta) return
  const last = content[content.length - 1]
  if (last && last.type === 'text') {
    last.text += delta
  } else {
    content.push({ type: 'text', text: delta })
  }
}

function appendThinkingPart(content: LlmAssistantPart[], delta: string): void {
  if (!delta) return
  const last = content[content.length - 1]
  if (last && last.type === 'thinking') {
    last.thinking += delta
  } else {
    content.push({ type: 'thinking', thinking: delta })
  }
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true
  if (error instanceof Error && error.name === 'AbortError') return true
  return false
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim()
    if (!text) return response.statusText || 'Request failed'
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>
      const errObj = parsed.error
      if (errObj && typeof errObj === 'object' && !Array.isArray(errObj)) {
        const msg = (errObj as Record<string, unknown>).message
        if (typeof msg === 'string' && msg.trim()) return msg.trim()
      }
      if (typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim()
      }
    } catch {
      // Not JSON; fall back to raw text
    }
    return text.length > 500 ? `${text.slice(0, 500)}...` : text
  } catch {
    return response.statusText || 'Request failed'
  }
}

// ---------------------------------------------------------------------------
// OpenAI Completions adapter
// ---------------------------------------------------------------------------

function buildOpenAICompletionsPayload(model: LlmModelConfig, context: LlmRequestContext): Record<string, unknown> {
  const messages: Array<Record<string, unknown>> = []
  if (context.systemPrompt) {
    messages.push({ role: 'system', content: context.systemPrompt })
  }
  // OpenAI-compatible APIs require ALL `role: "tool"` messages for a batch of parallel
  // `tool_calls` to appear contiguously right after the assistant message before any
  // follow-up `role: "user"` visual attachment message. Buffer tool images until the
  // contiguous run of `toolResult` messages finishes.
  const pendingToolImages: Array<{ toolName: string; toolCallId: string; parts: LlmImagePart[] }> = []
  const flushPendingToolImages = () => {
    if (pendingToolImages.length === 0) return
    const contentParts: Array<Record<string, unknown>> = []
    for (const item of pendingToolImages) {
      contentParts.push({ type: 'text', text: `[Visual output from tool "${item.toolName}" (${item.toolCallId})]` })
      for (const part of item.parts) {
        contentParts.push({
          type: 'image_url',
          image_url: { url: `data:${part.mimeType};base64,${part.data}` },
        })
      }
    }
    messages.push({ role: 'user', content: contentParts })
    pendingToolImages.length = 0
  }

  for (const msg of context.messages) {
    if (msg.role !== 'toolResult') {
      flushPendingToolImages()
    }
    if (msg.role === 'user') {
      if (typeof msg.content === 'string') {
        messages.push({ role: 'user', content: msg.content })
      } else {
        messages.push({
          role: 'user',
          content: msg.content.map(part =>
            part.type === 'text'
              ? { type: 'text', text: part.text }
              : { type: 'image_url', image_url: { url: `data:${part.mimeType};base64,${part.data}` } },
          ),
        })
      }
    } else if (msg.role === 'assistant') {
      const text = msg.content.filter((p): p is LlmTextPart => p.type === 'text').map(p => p.text).join('')
      const reasoning = msg.content.filter((p): p is LlmThinkingPart => p.type === 'thinking').map(p => p.thinking).join('')
      const toolCalls = msg.content.filter((p): p is LlmToolCallPart => p.type === 'toolCall')
      if (!text && !reasoning && toolCalls.length === 0) {
        continue
      }
      const entry: Record<string, unknown> = {
        role: 'assistant',
        content: text || null,
      }
      if (reasoning) {
        entry.reasoning_content = reasoning
      }
      if (toolCalls.length > 0) {
        entry.tool_calls = toolCalls.map(tc => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments ?? {}),
          },
        }))
      }
      messages.push(entry)
    } else if (msg.role === 'toolResult') {
      const textParts = msg.content.filter((p): p is LlmTextPart => p.type === 'text')
      const imageParts = msg.content.filter((p): p is LlmImagePart => p.type === 'image')
      messages.push({
        role: 'tool',
        tool_call_id: msg.toolCallId,
        name: msg.toolName,
        content: textParts.map(p => p.text).join('\n'),
      })
      if (imageParts.length > 0) {
        pendingToolImages.push({
          toolName: msg.toolName,
          toolCallId: msg.toolCallId,
          parts: imageParts,
        })
      }
    }
  }
  flushPendingToolImages()

  const payload: Record<string, unknown> = {
    model: model.id,
    messages,
    stream: true,
    stream_options: { include_usage: true },
  }
  if (context.tools && context.tools.length > 0) {
    payload.tools = context.tools.map(t => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }))
  }
  return payload
}

function applyOpenAIUsage(target: LlmUsage, usage: Record<string, unknown>): void {
  const promptTokens = typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : 0
  const completionTokens = typeof usage.completion_tokens === 'number' ? usage.completion_tokens : 0
  const details = usage.prompt_tokens_details as Record<string, unknown> | undefined
  const cachedTokens = typeof details?.cached_tokens === 'number' ? details.cached_tokens : 0
  target.cacheRead = cachedTokens
  target.input = Math.max(0, promptTokens - cachedTokens)
  target.output = completionTokens
  target.totalTokens = promptTokens + completionTokens
}

function mapOpenAIFinishReason(reason: unknown): LlmStopReason | undefined {
  if (reason === 'tool_calls' || reason === 'function_call') return 'toolUse'
  if (reason === 'length') return 'length'
  if (reason === 'stop') return 'stop'
  return undefined
}

async function handleOpenAICompletionsResponse(
  response: Response,
  message: LlmAssistantMessage,
  options?: LlmStreamOptions,
): Promise<LlmAssistantMessage> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase()

  // Non-SSE JSON fallback
  if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
    const json = (await response.json()) as Record<string, unknown>
    const choices = Array.isArray(json.choices) ? json.choices : []
    const choice = choices[0] as Record<string, unknown> | undefined
    const msg = choice?.message as Record<string, unknown> | undefined
    if (msg) {
      const reasoning = typeof msg.reasoning_content === 'string'
        ? msg.reasoning_content
        : typeof msg.reasoning === 'string'
          ? msg.reasoning
          : ''
      if (reasoning) appendThinkingPart(message.content, reasoning)
      if (typeof msg.content === 'string' && msg.content) {
        appendTextPart(message.content, msg.content)
      }
      if (Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls as Array<Record<string, unknown>>) {
          const fn = tc.function as Record<string, unknown> | undefined
          message.content.push({
            type: 'toolCall',
            id: typeof tc.id === 'string' ? tc.id : `call_${message.content.length + 1}`,
            name: typeof fn?.name === 'string' ? fn.name : '',
            arguments: typeof fn?.arguments === 'string' ? parseJsonArguments(fn.arguments) : {},
          })
        }
      }
    }
    if (json.usage && typeof json.usage === 'object') {
      applyOpenAIUsage(message.usage, json.usage as Record<string, unknown>)
    }
    const mappedReason = mapOpenAIFinishReason(choice?.finish_reason)
    if (mappedReason) {
      message.stopReason = mappedReason
    } else if (message.content.some(p => p.type === 'toolCall')) {
      message.stopReason = 'toolUse'
    }
    if (message.content.length > 0) {
      options?.onUpdate?.(snapshotAssistantMessage(message))
    }
    return message
  }

  if (!response.body) {
    return message
  }

  const toolCallsByIndex = new Map<number, { part: LlmToolCallPart; rawArgs: string }>()

  await parseSseStream(response.body, ({ data }) => {
    let chunk: Record<string, unknown>
    try {
      chunk = JSON.parse(data) as Record<string, unknown>
    } catch {
      return
    }

    let updated = false

    if (chunk.error !== undefined) {
      message.stopReason = 'error'
      if (typeof chunk.error === 'string') {
        message.errorMessage = chunk.error
      } else if (chunk.error && typeof chunk.error === 'object') {
        const errObj = chunk.error as Record<string, unknown>
        message.errorMessage = typeof errObj.message === 'string'
          ? errObj.message
          : JSON.stringify(errObj)
      } else {
        message.errorMessage = String(chunk.error)
      }
      options?.onUpdate?.(snapshotAssistantMessage(message))
      return
    }

    if (chunk.usage && typeof chunk.usage === 'object') {
      applyOpenAIUsage(message.usage, chunk.usage as Record<string, unknown>)
    }

    const choices = Array.isArray(chunk.choices) ? chunk.choices : []
    const choice = choices[0] as Record<string, unknown> | undefined
    if (!choice) return

    const delta = choice.delta as Record<string, unknown> | undefined
    if (delta) {
      const reasoning = typeof delta.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta.reasoning === 'string'
          ? delta.reasoning
          : ''
      if (reasoning) {
        appendThinkingPart(message.content, reasoning)
        updated = true
      }

      if (typeof delta.content === 'string' && delta.content) {
        appendTextPart(message.content, delta.content)
        updated = true
      }

      if (Array.isArray(delta.tool_calls)) {
        for (const tcDelta of delta.tool_calls as Array<Record<string, unknown>>) {
          const idx = typeof tcDelta.index === 'number' ? tcDelta.index : toolCallsByIndex.size
          let entry = toolCallsByIndex.get(idx)
          if (!entry) {
            const part: LlmToolCallPart = {
              type: 'toolCall',
              id: typeof tcDelta.id === 'string' ? tcDelta.id : `call_${idx}`,
              name: '',
              arguments: {},
            }
            message.content.push(part)
            entry = { part, rawArgs: '' }
            toolCallsByIndex.set(idx, entry)
          }
          if (typeof tcDelta.id === 'string' && tcDelta.id) {
            entry.part.id = tcDelta.id
          }
          const fn = tcDelta.function as Record<string, unknown> | undefined
          if (fn) {
            if (typeof fn.name === 'string' && fn.name) {
              entry.part.name += fn.name
            }
            if (typeof fn.arguments === 'string' && fn.arguments) {
              entry.rawArgs += fn.arguments
              const parsed = parseJsonArguments(entry.rawArgs)
              if (Object.keys(parsed).length > 0) {
                entry.part.arguments = parsed
              }
            }
          }
          updated = true
        }
      }
    }

    const mappedReason = mapOpenAIFinishReason(choice.finish_reason)
    if (mappedReason) {
      message.stopReason = mappedReason
    }

    if (updated) {
      options?.onUpdate?.(snapshotAssistantMessage(message))
    }
  }, options?.signal)

  for (const entry of toolCallsByIndex.values()) {
    entry.part.arguments = parseJsonArguments(entry.rawArgs)
  }
  if (toolCallsByIndex.size > 0 && message.stopReason === 'stop') {
    message.stopReason = 'toolUse'
  }

  return message
}

// ---------------------------------------------------------------------------
// OpenAI Responses adapter
// ---------------------------------------------------------------------------

function buildOpenAIResponsesPayload(model: LlmModelConfig, context: LlmRequestContext): Record<string, unknown> {
  const input: Array<Record<string, unknown>> = []
  for (const msg of context.messages) {
    if (msg.role === 'user') {
      if (typeof msg.content === 'string') {
        input.push({ role: 'user', content: msg.content })
      } else {
        input.push({
          role: 'user',
          content: msg.content.map(part =>
            part.type === 'text'
              ? { type: 'input_text', text: part.text }
              : { type: 'input_image', image_url: `data:${part.mimeType};base64,${part.data}` },
          ),
        })
      }
    } else if (msg.role === 'assistant') {
      const text = msg.content.filter((p): p is LlmTextPart => p.type === 'text').map(p => p.text).join('')
      if (text) {
        input.push({
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text }],
        })
      }
      for (const tc of msg.content.filter((p): p is LlmToolCallPart => p.type === 'toolCall')) {
        input.push({
          type: 'function_call',
          call_id: tc.id,
          name: tc.name,
          arguments: JSON.stringify(tc.arguments ?? {}),
        })
      }
    } else if (msg.role === 'toolResult') {
      const hasImages = msg.content.some(p => p.type === 'image')
      input.push({
        type: 'function_call_output',
        call_id: msg.toolCallId,
        output: hasImages
          ? msg.content.map(part =>
            part.type === 'text'
              ? { type: 'input_text', text: part.text }
              : { type: 'input_image', image_url: `data:${part.mimeType};base64,${part.data}` },
          )
          : msg.content.map(p => (p as LlmTextPart).text).join('\n'),
      })
    }
  }

  const payload: Record<string, unknown> = {
    model: model.id,
    input,
    stream: true,
  }
  if (context.systemPrompt) {
    payload.instructions = context.systemPrompt
  }
  if (context.tools && context.tools.length > 0) {
    payload.tools = context.tools.map(t => ({
      type: 'function',
      name: t.name,
      description: t.description,
      parameters: t.parameters,
      // Responses otherwise normalizes schemas to strict mode, making optional tool inputs required.
      strict: false,
    }))
  }
  return payload
}

async function handleOpenAIResponsesStream(
  response: Response,
  message: LlmAssistantMessage,
  options?: LlmStreamOptions,
): Promise<LlmAssistantMessage> {
  if (!response.body) return message

  const toolCallsByKey = new Map<string, { part: LlmToolCallPart; rawArgs: string }>()

  await parseSseStream(response.body, ({ event, data }) => {
    let payload: Record<string, unknown>
    try {
      payload = JSON.parse(data) as Record<string, unknown>
    } catch {
      return
    }

    const type = typeof payload.type === 'string' ? payload.type : event
    let updated = false

    if (type === 'response.output_text.delta') {
      if (typeof payload.delta === 'string' && payload.delta) {
        appendTextPart(message.content, payload.delta)
        updated = true
      }
    } else if (type === 'response.reasoning_summary_text.delta') {
      if (typeof payload.delta === 'string' && payload.delta) {
        appendThinkingPart(message.content, payload.delta)
        updated = true
      }
    } else if (type === 'response.output_item.added') {
      const item = payload.item as Record<string, unknown> | undefined
      if (item && item.type === 'function_call') {
        const key = typeof item.id === 'string'
          ? item.id
          : typeof payload.output_index === 'number'
            ? String(payload.output_index)
            : `call_${toolCallsByKey.size}`
        const part: LlmToolCallPart = {
          type: 'toolCall',
          id: typeof item.call_id === 'string' ? item.call_id : key,
          name: typeof item.name === 'string' ? item.name : '',
          arguments: typeof item.arguments === 'string' ? parseJsonArguments(item.arguments) : {},
        }
        message.content.push(part)
        toolCallsByKey.set(key, {
          part,
          rawArgs: typeof item.arguments === 'string' ? item.arguments : '',
        })
        if (typeof payload.output_index === 'number') {
          toolCallsByKey.set(`idx:${payload.output_index}`, toolCallsByKey.get(key)!)
        }
        updated = true
      }
    } else if (type === 'response.function_call_arguments.delta') {
      const key = typeof payload.item_id === 'string'
        ? payload.item_id
        : typeof payload.output_index === 'number'
          ? `idx:${payload.output_index}`
          : ''
      const entry = toolCallsByKey.get(key)
      if (entry && typeof payload.delta === 'string') {
        entry.rawArgs += payload.delta
        const parsed = parseJsonArguments(entry.rawArgs)
        if (Object.keys(parsed).length > 0) {
          entry.part.arguments = parsed
        }
        updated = true
      }
    } else if (type === 'response.function_call_arguments.done') {
      const key = typeof payload.item_id === 'string'
        ? payload.item_id
        : typeof payload.output_index === 'number'
          ? `idx:${payload.output_index}`
          : ''
      const entry = toolCallsByKey.get(key)
      if (entry) {
        const raw = typeof payload.arguments === 'string' ? payload.arguments : entry.rawArgs
        entry.rawArgs = raw
        entry.part.arguments = parseJsonArguments(raw)
        message.stopReason = 'toolUse'
        updated = true
      }
    } else if (type === 'response.completed' || type === 'response.incomplete') {
      const resp = payload.response as Record<string, unknown> | undefined
      const usage = resp?.usage as Record<string, unknown> | undefined
      if (usage) {
        const inputTokens = typeof usage.input_tokens === 'number' ? usage.input_tokens : 0
        const outputTokens = typeof usage.output_tokens === 'number' ? usage.output_tokens : 0
        const details = usage.input_tokens_details as Record<string, unknown> | undefined
        const cachedTokens = typeof details?.cached_tokens === 'number' ? details.cached_tokens : 0
        message.usage.cacheRead = cachedTokens
        message.usage.input = Math.max(0, inputTokens - cachedTokens)
        message.usage.output = outputTokens
        message.usage.totalTokens = typeof usage.total_tokens === 'number'
          ? usage.total_tokens
          : inputTokens + outputTokens
      }
      if (type === 'response.incomplete') {
        message.stopReason = 'length'
      } else if (message.content.some(p => p.type === 'toolCall')) {
        message.stopReason = 'toolUse'
      }
    } else if (type === 'response.failed' || type === 'error') {
      message.stopReason = 'error'
      const resp = payload.response as Record<string, unknown> | undefined
      const errObj = (resp?.error ?? payload.error) as Record<string, unknown> | string | undefined
      if (typeof errObj === 'string') {
        message.errorMessage = errObj
      } else if (errObj && typeof errObj === 'object') {
        message.errorMessage = typeof errObj.message === 'string'
          ? errObj.message
          : JSON.stringify(errObj)
      } else if (typeof payload.message === 'string') {
        message.errorMessage = payload.message
      } else {
        message.errorMessage = 'OpenAI Responses stream error'
      }
      updated = true
    }

    if (updated) {
      options?.onUpdate?.(snapshotAssistantMessage(message))
    }
  }, options?.signal)

  const seen = new Set<LlmToolCallPart>()
  for (const entry of toolCallsByKey.values()) {
    if (seen.has(entry.part)) continue
    seen.add(entry.part)
    entry.part.arguments = parseJsonArguments(entry.rawArgs)
  }
  if (seen.size > 0 && message.stopReason === 'stop') {
    message.stopReason = 'toolUse'
  }

  return message
}

// ---------------------------------------------------------------------------
// Anthropic Messages adapter
// ---------------------------------------------------------------------------

function buildAnthropicMessagesPayload(model: LlmModelConfig, context: LlmRequestContext): Record<string, unknown> {
  const messages: Array<Record<string, unknown>> = []
  const pushUserBlocks = (blocks: Array<Record<string, unknown>>) => {
    if (blocks.length === 0) return
    const prev = messages[messages.length - 1]
    if (prev && prev.role === 'user') {
      if (typeof prev.content === 'string') {
        prev.content = [{ type: 'text', text: prev.content }, ...blocks]
      } else if (Array.isArray(prev.content)) {
        (prev.content as Array<Record<string, unknown>>).push(...blocks)
      }
      return
    }
    messages.push({ role: 'user', content: blocks })
  }

  for (const msg of context.messages) {
    if (msg.role === 'user') {
      if (typeof msg.content === 'string') {
        const prev = messages[messages.length - 1]
        if (prev && prev.role === 'user') {
          pushUserBlocks([{ type: 'text', text: msg.content }])
        } else {
          messages.push({ role: 'user', content: msg.content })
        }
      } else {
        pushUserBlocks(
          msg.content.map(part =>
            part.type === 'text'
              ? { type: 'text', text: part.text }
              : {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: part.mimeType,
                  data: part.data,
                },
              },
          ),
        )
      }
    } else if (msg.role === 'assistant') {
      const blocks: Array<Record<string, unknown>> = []
      for (const part of msg.content) {
        if (part.type === 'text') {
          blocks.push({ type: 'text', text: part.text })
        } else if (part.type === 'thinking') {
          if (part.signature) {
            blocks.push({ type: 'thinking', thinking: part.thinking, signature: part.signature })
          }
        } else if (part.type === 'toolCall') {
          blocks.push({
            type: 'tool_use',
            id: part.id,
            name: part.name,
            input: part.arguments ?? {},
          })
        }
      }
      if (blocks.length > 0) {
        messages.push({ role: 'assistant', content: blocks })
      }
    } else if (msg.role === 'toolResult') {
      const hasImages = msg.content.some(p => p.type === 'image')
      const block: Record<string, unknown> = {
        type: 'tool_result',
        tool_use_id: msg.toolCallId,
        content: hasImages
          ? msg.content.map(part =>
            part.type === 'text'
              ? { type: 'text', text: part.text }
              : {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: part.mimeType,
                  data: part.data,
                },
              },
          )
          : msg.content.map(p => (p as LlmTextPart).text).join('\n'),
      }
      if (msg.isError) {
        block.is_error = true
      }
      pushUserBlocks([block])
    }
  }

  const payload: Record<string, unknown> = {
    model: model.id,
    max_tokens: model.maxTokens ?? 8192,
    messages,
    stream: true,
  }
  if (context.systemPrompt) {
    payload.system = context.systemPrompt
  }
  if (context.tools && context.tools.length > 0) {
    payload.tools = context.tools.map(t => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
    }))
  }
  return payload
}

async function handleAnthropicMessagesStream(
  response: Response,
  message: LlmAssistantMessage,
  options?: LlmStreamOptions,
): Promise<LlmAssistantMessage> {
  if (!response.body) return message

  const blocksByIndex = new Map<number, { part: LlmAssistantPart; rawJson?: string }>()

  await parseSseStream(response.body, ({ event, data }) => {
    let payload: Record<string, unknown>
    try {
      payload = JSON.parse(data) as Record<string, unknown>
    } catch {
      return
    }

    const type = typeof payload.type === 'string' ? payload.type : event
    let updated = false

    if (type === 'message_start') {
      const msg = payload.message as Record<string, unknown> | undefined
      const usage = msg?.usage as Record<string, unknown> | undefined
      if (usage) {
        const input = typeof usage.input_tokens === 'number' ? usage.input_tokens : 0
        const cacheRead = typeof usage.cache_read_input_tokens === 'number' ? usage.cache_read_input_tokens : 0
        const cacheWrite = typeof usage.cache_creation_input_tokens === 'number' ? usage.cache_creation_input_tokens : 0
        message.usage.input = input
        message.usage.cacheRead = cacheRead
        message.usage.cacheWrite = cacheWrite
        message.usage.totalTokens = input + cacheRead + cacheWrite + message.usage.output
      }
    } else if (type === 'content_block_start') {
      const idx = typeof payload.index === 'number' ? payload.index : blocksByIndex.size
      const block = payload.content_block as Record<string, unknown> | undefined
      if (block) {
        if (block.type === 'text') {
          const part: LlmTextPart = { type: 'text', text: typeof block.text === 'string' ? block.text : '' }
          message.content.push(part)
          blocksByIndex.set(idx, { part })
          if (part.text) updated = true
        } else if (block.type === 'thinking') {
          const part: LlmThinkingPart = { type: 'thinking', thinking: typeof block.thinking === 'string' ? block.thinking : '' }
          message.content.push(part)
          blocksByIndex.set(idx, { part })
          if (part.thinking) updated = true
        } else if (block.type === 'tool_use') {
          const part: LlmToolCallPart = {
            type: 'toolCall',
            id: typeof block.id === 'string' ? block.id : `toolu_${idx}`,
            name: typeof block.name === 'string' ? block.name : '',
            arguments: block.input && typeof block.input === 'object' && !Array.isArray(block.input)
              ? (block.input as Record<string, unknown>)
              : {},
          }
          message.content.push(part)
          blocksByIndex.set(idx, { part, rawJson: '' })
          updated = true
        }
      }
    } else if (type === 'content_block_delta') {
      const idx = typeof payload.index === 'number' ? payload.index : -1
      const entry = blocksByIndex.get(idx)
      const delta = payload.delta as Record<string, unknown> | undefined
      if (entry && delta) {
        if (delta.type === 'text_delta' && entry.part.type === 'text' && typeof delta.text === 'string') {
          entry.part.text += delta.text
          updated = true
        } else if (delta.type === 'thinking_delta' && entry.part.type === 'thinking' && typeof delta.thinking === 'string') {
          entry.part.thinking += delta.thinking
          updated = true
        } else if (delta.type === 'signature_delta' && entry.part.type === 'thinking' && typeof delta.signature === 'string') {
          entry.part.signature = (entry.part.signature ?? '') + delta.signature
          updated = true
        } else if (delta.type === 'input_json_delta' && entry.part.type === 'toolCall' && typeof delta.partial_json === 'string') {
          entry.rawJson = (entry.rawJson ?? '') + delta.partial_json
          const parsed = parseJsonArguments(entry.rawJson)
          if (Object.keys(parsed).length > 0) {
            entry.part.arguments = parsed
          }
          updated = true
        }
      }
    } else if (type === 'content_block_stop') {
      const idx = typeof payload.index === 'number' ? payload.index : -1
      const entry = blocksByIndex.get(idx)
      if (entry && entry.part.type === 'toolCall' && entry.rawJson) {
        entry.part.arguments = parseJsonArguments(entry.rawJson)
        updated = true
      }
    } else if (type === 'message_delta') {
      const delta = payload.delta as Record<string, unknown> | undefined
      if (delta?.stop_reason === 'tool_use') {
        message.stopReason = 'toolUse'
      } else if (delta?.stop_reason === 'max_tokens') {
        message.stopReason = 'length'
      } else if (delta?.stop_reason === 'end_turn') {
        message.stopReason = 'stop'
      }
      const usage = payload.usage as Record<string, unknown> | undefined
      if (usage && typeof usage.output_tokens === 'number') {
        message.usage.output = usage.output_tokens
        message.usage.totalTokens = message.usage.input + message.usage.cacheRead + message.usage.cacheWrite + message.usage.output
      }
    } else if (type === 'error') {
      message.stopReason = 'error'
      const errObj = payload.error as Record<string, unknown> | string | undefined
      if (typeof errObj === 'string') {
        message.errorMessage = errObj
      } else if (errObj && typeof errObj === 'object') {
        message.errorMessage = typeof errObj.message === 'string'
          ? errObj.message
          : JSON.stringify(errObj)
      } else if (typeof payload.message === 'string') {
        message.errorMessage = payload.message
      } else {
        message.errorMessage = 'Anthropic stream error'
      }
      updated = true
    }

    if (updated) {
      options?.onUpdate?.(snapshotAssistantMessage(message))
    }
  }, options?.signal)

  for (const entry of blocksByIndex.values()) {
    if (entry.part.type === 'toolCall' && entry.rawJson) {
      entry.part.arguments = parseJsonArguments(entry.rawJson)
    }
  }
  if (message.content.some(p => p.type === 'toolCall') && message.stopReason === 'stop') {
    message.stopReason = 'toolUse'
  }

  return message
}

// ---------------------------------------------------------------------------
// Google Generative AI adapter
// ---------------------------------------------------------------------------

function buildGoogleGenerativeAIPayload(context: LlmRequestContext): Record<string, unknown> {
  const contents: Array<Record<string, unknown>> = []
  for (const msg of context.messages) {
    if (msg.role === 'user') {
      if (typeof msg.content === 'string') {
        contents.push({ role: 'user', parts: [{ text: msg.content }] })
      } else {
        contents.push({
          role: 'user',
          parts: msg.content.map(part =>
            part.type === 'text'
              ? { text: part.text }
              : { inlineData: { mimeType: part.mimeType, data: part.data } },
          ),
        })
      }
    } else if (msg.role === 'assistant') {
      const parts: Array<Record<string, unknown>> = []
      for (const part of msg.content) {
        if (part.type === 'text') {
          parts.push({ text: part.text })
        } else if (part.type === 'thinking') {
          parts.push({ thought: true, text: part.thinking })
        } else if (part.type === 'toolCall') {
          parts.push({
            functionCall: {
              name: part.name,
              args: part.arguments ?? {},
            },
          })
        }
      }
      contents.push({ role: 'model', parts })
    } else if (msg.role === 'toolResult') {
      const textParts = msg.content.filter((p): p is LlmTextPart => p.type === 'text')
      const imageParts = msg.content.filter((p): p is LlmImagePart => p.type === 'image')
      const parts: Array<Record<string, unknown>> = [{
        functionResponse: {
          name: msg.toolName,
          response: {
            result: textParts.map(p => p.text).join('\n'),
            ...(msg.isError ? { isError: true } : {}),
          },
        },
      }]
      for (const part of imageParts) {
        parts.push({ inlineData: { mimeType: part.mimeType, data: part.data } })
      }
      contents.push({ role: 'user', parts })
    }
  }

  const payload: Record<string, unknown> = { contents }
  if (context.systemPrompt) {
    payload.systemInstruction = { parts: [{ text: context.systemPrompt }] }
  }
  if (context.tools && context.tools.length > 0) {
    payload.tools = [{
      functionDeclarations: context.tools.map(t => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      })),
    }]
  }
  return payload
}

async function handleGoogleGenerativeAIStream(
  response: Response,
  message: LlmAssistantMessage,
  options?: LlmStreamOptions,
): Promise<LlmAssistantMessage> {
  if (!response.body) return message

  let toolCallSeq = 0

  await parseSseStream(response.body, ({ data }) => {
    let chunk: Record<string, unknown>
    try {
      chunk = JSON.parse(data) as Record<string, unknown>
    } catch {
      return
    }

    let updated = false

    const candidates = Array.isArray(chunk.candidates) ? chunk.candidates : []
    const candidate = candidates[0] as Record<string, unknown> | undefined
    const content = candidate?.content as Record<string, unknown> | undefined
    const parts = Array.isArray(content?.parts) ? content.parts : []

    for (const part of parts as Array<Record<string, unknown>>) {
      if (part.thought === true && typeof part.text === 'string') {
        appendThinkingPart(message.content, part.text)
        updated = true
      } else if (typeof part.text === 'string' && part.text) {
        appendTextPart(message.content, part.text)
        updated = true
      } else if (part.functionCall && typeof part.functionCall === 'object') {
        const fc = part.functionCall as Record<string, unknown>
        message.content.push({
          type: 'toolCall',
          id: typeof fc.id === 'string' && fc.id ? fc.id : `call_${++toolCallSeq}`,
          name: typeof fc.name === 'string' ? fc.name : '',
          arguments: fc.args && typeof fc.args === 'object' && !Array.isArray(fc.args)
            ? (fc.args as Record<string, unknown>)
            : {},
        })
        updated = true
      }
    }

    if (candidate?.finishReason === 'MAX_TOKENS') {
      message.stopReason = 'length'
    } else if (candidate?.finishReason === 'STOP') {
      message.stopReason = message.content.some(p => p.type === 'toolCall') ? 'toolUse' : 'stop'
    }

    const usageMeta = chunk.usageMetadata as Record<string, unknown> | undefined
    if (usageMeta) {
      const promptTokens = typeof usageMeta.promptTokenCount === 'number' ? usageMeta.promptTokenCount : 0
      const outputTokens = typeof usageMeta.candidatesTokenCount === 'number' ? usageMeta.candidatesTokenCount : 0
      const cachedTokens = typeof usageMeta.cachedContentTokenCount === 'number' ? usageMeta.cachedContentTokenCount : 0
      message.usage.cacheRead = cachedTokens
      message.usage.input = Math.max(0, promptTokens - cachedTokens)
      message.usage.output = outputTokens
      message.usage.totalTokens = typeof usageMeta.totalTokenCount === 'number'
        ? usageMeta.totalTokenCount
        : promptTokens + outputTokens
    }

    if (updated) {
      options?.onUpdate?.(snapshotAssistantMessage(message))
    }
  }, options?.signal)

  if (message.content.some(p => p.type === 'toolCall') && message.stopReason === 'stop') {
    message.stopReason = 'toolUse'
  }

  return message
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

export async function streamLlmCompletion(
  model: LlmModelConfig,
  context: LlmRequestContext,
  options?: LlmStreamOptions,
): Promise<LlmAssistantMessage> {
  const message = createEmptyAssistantMessage(model)
  const signal = options?.signal

  if (signal?.aborted) {
    message.stopReason = 'aborted'
    return message
  }

  const baseUrl = model.baseUrl.replace(/\/+$/, '')
  const fetchFn = options?.fetch ?? globalThis.fetch

  let url: string
  let payload: Record<string, unknown>
  const defaultHeaders: Record<string, string> = {
    'content-type': 'application/json',
  }

  switch (model.api) {
    case 'openai-responses': {
      url = `${baseUrl}/responses`
      payload = buildOpenAIResponsesPayload(model, context)
      if (options?.apiKey) {
        defaultHeaders.authorization = `Bearer ${options.apiKey}`
      }
      break
    }
    case 'anthropic-messages': {
      const normalizedBase = baseUrl.endsWith('/v1') ? baseUrl : `${baseUrl}/v1`
      url = `${normalizedBase}/messages`
      payload = buildAnthropicMessagesPayload(model, context)
      defaultHeaders['anthropic-version'] = '2023-06-01'
      if (options?.apiKey) {
        defaultHeaders['x-api-key'] = options.apiKey
      }
      break
    }
    case 'google-generative-ai': {
      url = `${baseUrl}/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse`
      payload = buildGoogleGenerativeAIPayload(context)
      if (options?.apiKey) {
        defaultHeaders['x-goog-api-key'] = options.apiKey
      }
      break
    }
    case 'openai-completions':
    default: {
      url = `${baseUrl}/chat/completions`
      payload = buildOpenAICompletionsPayload(model, context)
      if (options?.apiKey) {
        defaultHeaders.authorization = `Bearer ${options.apiKey}`
      }
      break
    }
  }

  const headers = mergeHeaders(defaultHeaders, model.headers, options?.headers)
  // If model/options already provided Authorization, don't duplicate it; mergeHeaders already deduplicates case-insensitively.
  if (!hasHeader(headers, 'content-type')) {
    headers['content-type'] = 'application/json'
  }

  if (options?.onPayload) {
    const modified = await options.onPayload(payload)
    if (modified && typeof modified === 'object' && !Array.isArray(modified)) {
      payload = modified
    }
  }

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    })

    await options?.onResponse?.({
      status: response.status,
      headers: collectHeaders(response.headers),
    })

    if (!response.ok) {
      const detail = await readErrorDetail(response)
      message.stopReason = 'error'
      message.errorMessage = `HTTP ${response.status}: ${detail}`
      return message
    }

    switch (model.api) {
      case 'openai-responses':
        return await handleOpenAIResponsesStream(response, message, options)
      case 'anthropic-messages':
        return await handleAnthropicMessagesStream(response, message, options)
      case 'google-generative-ai':
        return await handleGoogleGenerativeAIStream(response, message, options)
      case 'openai-completions':
      default:
        return await handleOpenAICompletionsResponse(response, message, options)
    }
  } catch (error) {
    if (isAbortError(error, signal)) {
      message.stopReason = 'aborted'
      return message
    }
    message.stopReason = 'error'
    message.errorMessage = error instanceof Error ? error.message : String(error)
    return message
  }
}
