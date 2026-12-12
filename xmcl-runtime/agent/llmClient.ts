import {
  AGENT_MODEL_CONTEXT_WINDOW,
  AGENT_MODEL_MAX_TOKENS,
  BUILTIN_AGENT_ENDPOINT,
  BUILTIN_AGENT_MODEL,
  BUILTIN_AGENT_ORIGIN,
  DEFAULT_AGENT_API,
  isLocalAgentEndpoint,
  normalizeAgentBaseUrl,
  resolveAgentProviderId,
  streamLlmCompletion,
  type AgentOneShotToolCallOptions,
  type AgentProviderApi,
  type BuiltinAgentUpstreamProvider,
  type LlmAssistantMessage,
  type LlmModelConfig,
  type LlmRequestContext,
  type LlmStreamOptions,
  type LlmToolCallPart,
} from '@xmcl/runtime-api'
import type { ResolvedAgentProvider } from './AgentService'
import type { AgentXmclAuthorization, AgentXmclAuthorizationRequest } from './providerProtocol'

/**
 * Normalize a custom provider endpoint to the base URL expected by `streamLlmCompletion`:
 * - `openai-completions`: strips trailing `/chat/completions`
 * - `openai-responses`: strips trailing `/responses`
 * - `anthropic-messages`: strips trailing `/v1/messages`, `/messages`, or `/v1`
 * - `google-generative-ai`: strips trailing `/models/...:generateContent` or `:streamGenerateContent`
 */
export function resolveCustomAgentBaseUrl(endpoint: string, api: AgentProviderApi = DEFAULT_AGENT_API): string {
  const trimmed = endpoint.trim().replace(/\/+$/, '')
  switch (api) {
    case 'openai-responses':
      return trimmed.replace(/\/responses$/i, '').replace(/\/+$/, '')
    case 'anthropic-messages':
      return trimmed
        .replace(/\/v1\/messages$/i, '')
        .replace(/\/messages$/i, '')
        .replace(/\/v1$/i, '')
        .replace(/\/+$/, '')
    case 'google-generative-ai':
      return trimmed
        .replace(/\/models\/[^/]+:(?:generatecontent|streamgeneratecontent)$/i, '')
        .replace(/\/+$/, '')
    case 'openai-completions':
    default:
      return normalizeAgentBaseUrl(trimmed)
  }
}

export interface ExecuteOneShotToolCallDeps {
  resolveProvider: () => Promise<ResolvedAgentProvider>
  resolveXmclAuth?: (request: AgentXmclAuthorizationRequest) => Promise<AgentXmclAuthorization | undefined>
  fetch?: typeof globalThis.fetch
  builtinOrigin?: string
  providerOverride?: BuiltinAgentUpstreamProvider
  signal?: AbortSignal
}

export interface ResolvedLlmClientConfig {
  model: LlmModelConfig
  apiKey?: string
  onPayload?: (payload: Record<string, unknown>) => Record<string, unknown>
}

function isSystemLikeMessage(message: unknown) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return false
  const role = (message as Record<string, unknown>).role
  return role === 'system' || role === 'developer'
}

function createAbortError(): Error {
  const error = new Error('Request aborted')
  error.name = 'AbortError'
  return error
}

export async function resolveLlmClientConfig(
  deps: ExecuteOneShotToolCallDeps,
  builtInContext?: Record<string, unknown>,
): Promise<ResolvedLlmClientConfig> {
  const { signal } = deps
  signal?.throwIfAborted()

  const provider = await deps.resolveProvider()
  signal?.throwIfAborted()

  if (provider.mode === 'unconfigured') {
    throw new Error('Agent: provider is not configured')
  }

  if (provider.mode === 'builtin') {
    const resolvedOrigin = (deps.builtinOrigin || BUILTIN_AGENT_ORIGIN).replace(/\/+$/, '')
    const targetEndpoint = `${resolvedOrigin}/v1/chat/completions`
    const authorization = await deps.resolveXmclAuth?.({
      method: 'POST',
      url: targetEndpoint,
    })
    signal?.throwIfAborted()
    if (!authorization) {
      throw new Error('XMCL account session is required')
    }

    const tokenType = authorization.tokenType === 'DPoP' ? 'DPoP' : 'Bearer'
    const headers: Record<string, string> = {
      Authorization: `${tokenType} ${authorization.accessToken}`,
      'x-xmcl-account-id': authorization.accountId,
    }
    if (authorization.dpopProof) {
      headers.DPoP = authorization.dpopProof
    }
    if (deps.providerOverride) {
      headers['x-xmcl-ai-provider'] = deps.providerOverride
    }
    const escalationId = typeof builtInContext?.escalationId === 'string' && builtInContext.escalationId.trim()
      ? builtInContext.escalationId.trim()
      : undefined
    if (escalationId) {
      headers['x-xmcl-ai-escalation-id'] = escalationId
    }

    const model: LlmModelConfig = {
      id: BUILTIN_AGENT_MODEL,
      api: 'openai-completions',
      provider: resolveAgentProviderId(BUILTIN_AGENT_ENDPOINT),
      baseUrl: `${resolvedOrigin}/v1`,
      headers,
      contextWindow: AGENT_MODEL_CONTEXT_WINDOW,
      maxTokens: AGENT_MODEL_MAX_TOKENS,
    }

    let onPayload: ((payload: Record<string, unknown>) => Record<string, unknown>) | undefined
    if (builtInContext) {
      const mergedContext = deps.providerOverride
        ? { ...builtInContext, provider: deps.providerOverride }
        : builtInContext
      onPayload = (payload) => {
        const messages = Array.isArray(payload.messages)
          ? payload.messages.filter(message => !isSystemLikeMessage(message))
          : payload.messages
        return { ...payload, messages, xmcl: mergedContext }
      }
    }

    return { model, onPayload }
  }

  const api = provider.api ?? DEFAULT_AGENT_API
  const baseUrl = resolveCustomAgentBaseUrl(provider.endpoint, api)
  const apiKey = provider.apiKey || (isLocalAgentEndpoint(provider.endpoint) ? 'local' : '')
  const model: LlmModelConfig = {
    id: provider.model,
    api,
    provider: resolveAgentProviderId(provider.endpoint),
    baseUrl,
    contextWindow: AGENT_MODEL_CONTEXT_WINDOW,
    maxTokens: AGENT_MODEL_MAX_TOKENS,
  }
  return { model, apiKey }
}

export async function executeStreamingCompletion(
  context: LlmRequestContext,
  deps: ExecuteOneShotToolCallDeps,
  options?: {
    builtInContext?: Record<string, unknown>
    onUpdate?: LlmStreamOptions['onUpdate']
  },
): Promise<LlmAssistantMessage> {
  const { model, apiKey, onPayload } = await resolveLlmClientConfig(deps, options?.builtInContext)
  return streamLlmCompletion(model, context, {
    apiKey,
    signal: deps.signal,
    fetch: deps.fetch,
    onPayload,
    onUpdate: options?.onUpdate,
  })
}

export async function executeOneShotToolCall<TArgs extends Record<string, unknown> = Record<string, unknown>>(
  options: AgentOneShotToolCallOptions,
  deps: ExecuteOneShotToolCallDeps,
): Promise<TArgs> {
  const { signal } = deps
  const resolvedTaskId = options.taskId ?? options.agentId
  const builtInContext = options.builtInContext
    ? {
        ...options.builtInContext,
        ...(resolvedTaskId && !('agentType' in options.builtInContext) ? { agentType: resolvedTaskId } : {}),
      }
    : undefined

  const { model, apiKey, onPayload } = await resolveLlmClientConfig(deps, builtInContext)

  const context: LlmRequestContext = {
    systemPrompt: options.systemPrompt,
    messages: [{ role: 'user', content: options.userPrompt, timestamp: Date.now() }],
    tools: [{
      name: options.tool.name,
      description: options.tool.description,
      parameters: options.tool.parameters,
    }],
  }

  const message = await streamLlmCompletion(model, context, {
    apiKey,
    signal,
    fetch: deps.fetch,
    onPayload,
  })

  if (signal?.aborted || message.stopReason === 'aborted') {
    throw createAbortError()
  }
  if (message.stopReason === 'error') {
    throw new Error(message.errorMessage || 'Agent request failed')
  }

  const toolCall = message.content.find(
    (part): part is LlmToolCallPart =>
      part.type === 'toolCall' && part.name === options.tool.name,
  )
  if (!toolCall) {
    throw new Error(`The AI did not call ${options.tool.name}.`)
  }
  return toolCall.arguments as TArgs
}
