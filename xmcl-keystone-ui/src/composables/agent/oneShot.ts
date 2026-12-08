import {
  DEFAULT_AGENT_API,
  type AgentId,
  type AgentProviderApi,
} from '@xmcl/runtime-api'
import type { Context, Tool } from '@earendil-works/pi-ai'
import { buildAgentSystemPrompt, createXmclBuiltInPayload, type AgentPromptSessionContext, type XmclBuiltInAgentContext } from './prompt'
import { createAgentModel, resolveAgentTransportBaseUrl } from './protocol'
import { resolveAgentProviderApi } from './local'
import type { useAgentSettings } from './settings'

export interface OneShotToolCallOptions {
  agentId: AgentId
  role: Parameters<typeof buildAgentSystemPrompt>[0]['role']
  locale?: string
  sessionContext?: AgentPromptSessionContext
  tool: Tool
  userPrompt: string
  settings: ReturnType<typeof useAgentSettings>
  signal?: AbortSignal
}

/**
 * Execute a single stateless LLM completion that must invoke `tool`, without
 * creating a full `useLocalAgent` session, persisting conversation history, or
 * running compaction.
 */
export async function runOneShotToolCall<TArgs extends Record<string, unknown> = Record<string, unknown>>(
  options: OneShotToolCallOptions,
): Promise<TArgs> {
  const { settings, signal, tool } = options
  signal?.throwIfAborted()
  await settings.ready
  await settings.flush()
  signal?.throwIfAborted()
  if (!settings.configured.value) {
    throw new Error('Agent: provider is not configured')
  }

  const locale = options.locale ?? 'en'
  const isBuiltin = settings.mode.value === 'builtin'
  const api: AgentProviderApi = isBuiltin ? DEFAULT_AGENT_API : settings.resolvedApi.value
  const providerApi = resolveAgentProviderApi(api)
  const transportModel = createAgentModel(resolveAgentTransportBaseUrl(api), settings.resolvedModel.value, api)

  const systemPrompt = buildAgentSystemPrompt({
    role: options.role,
    locale,
    tools: [{ name: tool.name }],
    readonly: false,
    sessionContext: options.sessionContext,
  })
  const builtInContext: XmclBuiltInAgentContext = {
    promptVersion: 1,
    agentType: options.agentId,
    locale,
    sessionContext: options.sessionContext,
  }

  const context: Context = {
    systemPrompt,
    messages: [{ role: 'user', content: options.userPrompt, timestamp: Date.now() }],
    tools: [tool],
  }

  const stream = providerApi.streamSimple(transportModel, context, {
    apiKey: 'runtime-managed',
    signal,
    onPayload: isBuiltin
      ? payload => createXmclBuiltInPayload(payload, builtInContext)
      : undefined,
  })

  const message = await stream.result()
  if (signal?.aborted || message.stopReason === 'aborted') {
    const error = new Error('Request aborted')
    error.name = 'AbortError'
    throw error
  }
  if (message.stopReason === 'error') {
    throw new Error(message.errorMessage || 'Agent request failed')
  }

  const toolCall = message.content.find(
    (part): part is Extract<(typeof message.content)[number], { type: 'toolCall' }> =>
      part.type === 'toolCall' && part.name === tool.name,
  )
  if (!toolCall) {
    throw new Error(`The AI did not call ${tool.name}.`)
  }
  return toolCall.arguments as TArgs
}
