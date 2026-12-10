import {
  AGENT_MODEL_CONTEXT_WINDOW,
  DEFAULT_AGENT_API,
  type AgentMessage,
  type AgentProviderApi,
  type LlmAssistantMessage,
  type LlmMessage,
  type LlmTextPart,
  type LlmThinkingPart,
  type LlmToolResultMessage,
  type LlmUsage,
  type LlmUserMessage,
} from '@xmcl/runtime-api'
import { AGENT_PASSIVE_CONTEXT_MESSAGE_NAME } from './passiveEvents'

export const AGENT_COMPACTION_MESSAGE_NAME = 'compaction'
export const COMPACTION_SUMMARY_PREFIX = 'The conversation history before this point was compacted into the following summary:\n\n<summary>\n'
export const COMPACTION_SUMMARY_SUFFIX = '\n</summary>'

export const DEFAULT_COMPACTION_SETTINGS = {
  keepRecentTokens: 20_000,
} as const

export const AGENT_COMPACTION_SYSTEM_PROMPT = 'You summarize conversation context for another agent. Do not continue the conversation or answer its questions. Return only a concise checkpoint summary.'

export function contentText(content: ReadonlyArray<LlmAssistantMessage['content'][number] | LlmToolResultMessage['content'][number]>) {
  return content.filter((part): part is LlmTextPart => part.type === 'text').map(part => part.text).join('')
}

export function reasoningText(content: LlmAssistantMessage['content']) {
  return content.filter((part): part is LlmThinkingPart => part.type === 'thinking' && !part.redacted).map(part => part.thinking).join('')
}

export function getAgentContextTokens(usage: LlmUsage) {
  return usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite
}

export function fromLlmMessage(message: LlmMessage): AgentMessage | undefined {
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
      ...(message.presentation !== undefined ? { presentation: message.presentation as AgentMessage['presentation'] } : {}),
    }
  }
}

export function toLlmMessage(
  message: AgentMessage,
  provider: string,
  model: string,
  api: AgentProviderApi = DEFAULT_AGENT_API,
): LlmMessage | undefined {
  if (message.role === 'system') {
    if (typeof message.content !== 'string') return undefined
    if (message.name === AGENT_PASSIVE_CONTEXT_MESSAGE_NAME) {
      return {
        role: 'user',
        content: [{ type: 'text', text: `<xmcl-passive-context>\n${message.content}\n</xmcl-passive-context>` }],
        timestamp: Date.now(),
      } satisfies LlmUserMessage
    }
    if (message.name !== AGENT_COMPACTION_MESSAGE_NAME) return undefined
    return {
      role: 'user',
      content: [{ type: 'text', text: COMPACTION_SUMMARY_PREFIX + message.content + COMPACTION_SUMMARY_SUFFIX }],
      timestamp: Date.now(),
    } satisfies LlmUserMessage
  }
  if (message.role === 'user') {
    const content = typeof message.content === 'string'
      ? message.content
      : (message.content ?? []).map(part => ({
          type: 'text' as const,
          text: part.type === 'text' ? part.text ?? '' : `[image:${part.image_url?.url ?? ''}]`,
        }))
    return { role: 'user', content, timestamp: Date.now() } satisfies LlmUserMessage
  }
  if (message.role === 'assistant') {
    const content: LlmAssistantMessage['content'] = []
    const text = typeof message.content === 'string'
      ? message.content
      : Array.isArray(message.content)
        ? message.content.map(part => part.type === 'text' ? part.text ?? '' : '').join('')
        : ''
    if (message.reasoningContent) {
      content.push({ type: 'thinking', thinking: message.reasoningContent })
    }
    if (text) {
      content.push({ type: 'text', text })
    }
    if (message.toolCalls?.length) {
      for (const call of message.toolCalls) {
        content.push({ type: 'toolCall', id: call.id, name: call.name, arguments: call.arguments })
      }
    }
    return {
      role: 'assistant',
      content,
      api,
      provider,
      model,
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: message.contextTokens ?? 0 },
      stopReason: message.toolCalls?.length ? 'toolUse' : 'stop',
      timestamp: Date.now(),
    } satisfies LlmAssistantMessage
  }
  if (message.role === 'tool') {
    return {
      role: 'toolResult',
      toolCallId: message.toolCallId ?? '',
      toolName: message.name ?? 'tool',
      content: [{ type: 'text', text: typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? '') }],
      isError: message.isError ?? false,
      timestamp: Date.now(),
    } satisfies LlmToolResultMessage
  }
  return undefined
}

export function estimateTokens(message: LlmMessage): number {
  let chars = 0
  if (message.role === 'user') {
    if (typeof message.content === 'string') {
      chars += message.content.length
    } else {
      for (const part of message.content) {
        if (part.type === 'text') chars += part.text.length
        else chars += 4800
      }
    }
  } else if (message.role === 'assistant') {
    for (const part of message.content) {
      if (part.type === 'text') chars += part.text.length
      else if (part.type === 'thinking') chars += part.thinking.length
      else if (part.type === 'toolCall') chars += part.name.length + JSON.stringify(part.arguments ?? {}).length
    }
  } else if (message.role === 'toolResult') {
    for (const part of message.content) {
      if (part.type === 'text') chars += part.text.length
      else chars += 4800
    }
  }
  return Math.ceil(chars / 4)
}

export interface AgentCompactionPreparation {
  messagesToSummarize: AgentMessage[]
  retainedMessages: AgentMessage[]
  tokensBefore: number
}

function messageTokens(message: AgentMessage, provider: string, model: string) {
  const converted = toLlmMessage(message, provider, model)
  return converted ? estimateTokens(converted) : 0
}

export function estimateAgentContextTokens(
  messages: AgentMessage[],
  systemPrompt: string,
  pendingInput: string,
  provider: string,
  model: string,
) {
  const lastUsageIndex = messages.findLastIndex(message => message.role === 'assistant' && !!message.contextTokens)
  if (lastUsageIndex >= 0) {
    return messages[lastUsageIndex].contextTokens!
      + Math.ceil(pendingInput.length / 4)
      + messages.slice(lastUsageIndex + 1).reduce((total, message) => total + messageTokens(message, provider, model), 0)
  }
  return Math.ceil((systemPrompt.length + pendingInput.length) / 4)
    + messages.reduce((total, message) => total + messageTokens(message, provider, model), 0)
}

export function prepareAgentCompaction(
  messages: AgentMessage[],
  contextTokens: number,
  provider: string,
  model: string,
): AgentCompactionPreparation | undefined {
  if (contextTokens <= AGENT_MODEL_CONTEXT_WINDOW) return undefined

  let retainedTokens = 0
  let retainedStart = 0
  for (let index = messages.length - 1; index >= 0; index--) {
    retainedTokens += messageTokens(messages[index], provider, model)
    if (retainedTokens >= DEFAULT_COMPACTION_SETTINGS.keepRecentTokens) {
      retainedStart = index
      break
    }
  }

  while (retainedStart > 0 && messages[retainedStart]?.role !== 'user') retainedStart--
  if (retainedStart <= 0) return undefined

  return {
    messagesToSummarize: messages.slice(0, retainedStart),
    retainedMessages: messages.slice(retainedStart),
    tokensBefore: contextTokens,
  }
}

export function createAgentCompactionMessage(summary: string, tokensBefore: number): AgentMessage {
  return {
    role: 'system',
    name: AGENT_COMPACTION_MESSAGE_NAME,
    content: summary,
    compaction: { tokensBefore },
  }
}

export function compactedMessages(preparation: AgentCompactionPreparation, summary: string) {
  return [
    createAgentCompactionMessage(summary, preparation.tokensBefore),
    ...preparation.retainedMessages.map(message => message.role === 'assistant'
      ? { ...message, contextTokens: undefined }
      : message),
  ]
}

export function toCompactionInput(messages: AgentMessage[], provider: string, model: string): LlmMessage[] {
  return messages
    .map(message => toLlmMessage(message, provider, model))
    .filter((message): message is LlmMessage => !!message)
}
