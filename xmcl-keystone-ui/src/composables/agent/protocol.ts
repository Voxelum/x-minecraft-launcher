import {
  AGENT_MODEL_CONTEXT_WINDOW,
  AGENT_MODEL_MAX_TOKENS,
  BUILTIN_AGENT_ORIGIN,
  BUILTIN_AGENT_PROVIDER_ID,
  DEFAULT_AGENT_API,
  normalizeAgentBaseUrl,
  resolveAgentProviderId,
  type AgentMessage,
  type AgentProviderApi,
} from '@xmcl/runtime-api'
import type {
  AssistantMessage,
  Message,
  Model,
  TextContent,
  ThinkingContent,
  ToolResultMessage,
  Usage,
  UserMessage,
} from '@earendil-works/pi-ai'
import type { AgentMessage as PiAgentMessage } from '@earendil-works/pi-agent-core'
import { COMPACTION_SUMMARY_PREFIX, COMPACTION_SUMMARY_SUFFIX } from '@earendil-works/pi-agent-core'
import { AGENT_PASSIVE_CONTEXT_MESSAGE_NAME } from './context'

export const AGENT_COMPACTION_MESSAGE_NAME = 'compaction'

export function createAgentId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('')
}

export function contentText(content: AssistantMessage['content'] | ToolResultMessage['content']) {
  return content.filter((part): part is TextContent => part.type === 'text').map(part => part.text).join('')
}

export function reasoningText(content: AssistantMessage['content']) {
  return content.filter((part): part is ThinkingContent => part.type === 'thinking' && !part.redacted).map(part => part.thinking).join('')
}

export function fromPiMessage(message: PiAgentMessage): AgentMessage | undefined {
  if (message.role === 'user') {
    const content = typeof message.content === 'string'
      ? message.content
      : message.content.map(part => part.type === 'text'
        ? { type: 'text' as const, text: part.text }
        : { type: 'text' as const, text: `[image:${part.mimeType}]` })
    return { role: 'user', content }
  }
  if (message.role === 'assistant') {
    const text = contentText(message.content)
    const reasoningContent = reasoningText(message.content)
    const toolCalls = message.content
      .filter(part => part.type === 'toolCall')
      .map(part => ({ id: part.id, name: part.name, arguments: part.arguments }))
    return {
      role: 'assistant',
      content: text || null,
      reasoningContent: reasoningContent || undefined,
      toolCalls: toolCalls.length ? toolCalls : undefined,
      contextTokens: getAgentContextTokens(message.usage),
    }
  }
  if (message.role === 'toolResult') {
    return {
      role: 'tool',
      toolCallId: message.toolCallId,
      name: message.toolName,
      content: contentText(message.content),
      isError: message.isError,
    }
  }
}

export function zeroUsage(): Usage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  }
}

export function getAgentContextTokens(usage: Usage) {
  return usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite
}

export function toPiMessage(
  message: AgentMessage,
  provider: string,
  model: string,
  api: AgentProviderApi = DEFAULT_AGENT_API,
): Message | undefined {
  if (message.role === 'system') {
    if (typeof message.content !== 'string') return undefined
    if (message.name === AGENT_PASSIVE_CONTEXT_MESSAGE_NAME) {
      return {
        role: 'user',
        content: [{ type: 'text', text: `<xmcl-passive-context>\n${message.content}\n</xmcl-passive-context>` }],
        timestamp: Date.now(),
      } satisfies UserMessage
    }
    if (message.name !== AGENT_COMPACTION_MESSAGE_NAME) return undefined
    return {
      role: 'user',
      content: [{ type: 'text', text: COMPACTION_SUMMARY_PREFIX + message.content + COMPACTION_SUMMARY_SUFFIX }],
      timestamp: Date.now(),
    } satisfies UserMessage
  }
  if (message.role === 'user') {
    const content = typeof message.content === 'string'
      ? message.content
      : (message.content ?? []).map(part => ({
          type: 'text' as const,
          text: part.type === 'text' ? part.text ?? '' : `[image:${part.image_url?.url ?? ''}]`,
        }))
    return { role: 'user', content, timestamp: Date.now() } satisfies UserMessage
  }
  if (message.role === 'assistant') {
    const content: AssistantMessage['content'] = []
    const text = typeof message.content === 'string'
      ? message.content
      : (message.content ?? []).filter(part => part.type === 'text').map(part => part.text ?? '').join('')
    if (message.reasoningContent) {
      content.push({
        type: 'thinking',
        thinking: message.reasoningContent,
        thinkingSignature: 'reasoning_content',
      })
    }
    if (text) content.push({ type: 'text', text })
    for (const call of message.toolCalls ?? []) {
      content.push({ type: 'toolCall', id: call.id, name: call.name, arguments: call.arguments })
    }
    return {
      role: 'assistant',
      content,
      api,
      provider,
      model,
      usage: zeroUsage(),
      stopReason: message.toolCalls?.length ? 'toolUse' : 'stop',
      timestamp: Date.now(),
    } satisfies AssistantMessage
  }
  return {
    role: 'toolResult',
    toolCallId: message.toolCallId ?? createAgentId(),
    toolName: message.name ?? 'unknown',
    content: [{ type: 'text', text: typeof message.content === 'string' ? message.content : '' }],
    isError: !!message.isError,
    timestamp: Date.now(),
  } satisfies ToolResultMessage
}

/**
 * Resolve the internal transport base URL on `BUILTIN_AGENT_ORIGIN` for a given
 * wire protocol so `@earendil-works/pi-ai` sends requests to the path expected
 * by the runtime interceptor:
 * - `openai-completions`: `https://ai.xmcl.app/v1` -> `/v1/chat/completions`
 * - `openai-responses`: `https://ai.xmcl.app/v1` -> `/v1/responses`
 * - `anthropic-messages`: `https://ai.xmcl.app` -> `/v1/messages` (SDK appends `/v1/messages`)
 * - `google-generative-ai`: `https://ai.xmcl.app/v1beta` -> `/v1beta/models/...`
 */
export function resolveAgentTransportBaseUrl(api: AgentProviderApi = DEFAULT_AGENT_API): string {
  switch (api) {
    case 'anthropic-messages':
      return BUILTIN_AGENT_ORIGIN
    case 'google-generative-ai':
      return `${BUILTIN_AGENT_ORIGIN}/v1beta`
    case 'openai-responses':
    case 'openai-completions':
    default:
      return `${BUILTIN_AGENT_ORIGIN}/v1`
  }
}

export function createAgentModel(
  endpoint: string,
  modelId: string,
  api: AgentProviderApi = DEFAULT_AGENT_API,
): Model<AgentProviderApi> {
  const provider = resolveAgentProviderId(endpoint)
  const base = {
    id: modelId,
    name: modelId,
    api,
    provider,
    baseUrl: normalizeAgentBaseUrl(endpoint),
    reasoning: true,
    input: ['text', 'image'] as ('text' | 'image')[],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: AGENT_MODEL_CONTEXT_WINDOW,
    maxTokens: AGENT_MODEL_MAX_TOKENS,
  }
  if (api === 'openai-completions' && provider === BUILTIN_AGENT_PROVIDER_ID) {
    return {
      ...base,
      api: 'openai-completions',
      compat: {
        supportsDeveloperRole: false,
        supportsUsageInStreaming: true,
        requiresThinkingAsText: false,
      },
    }
  }
  return base
}
