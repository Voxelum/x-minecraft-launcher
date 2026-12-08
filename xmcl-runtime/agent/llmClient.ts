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
  type LlmModelConfig,
  type LlmRequestContext,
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

export async function executeOneShotToolCall<TArgs extends Record<string, unknown> = Record<string, unknown>>(
  options: AgentOneShotToolCallOptions,
  deps: ExecuteOneShotToolCallDeps,
): Promise<TArgs> {
  const { signal } = deps
  signal?.throwIfAborted()

  const provider = await deps.resolveProvider()
  signal?.throwIfAborted()

  if (provider.mode === 'unconfigured') {
    throw new Error('Agent: provider is not configured')
  }

  let model: LlmModelConfig
  let apiKey: string | undefined
  let onPayload: ((payload: Record<string, unknown>) => Record<string, unknown>) | undefined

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

    model = {
      id: BUILTIN_AGENT_MODEL,
      api: 'openai-completions',
      provider: resolveAgentProviderId(BUILTIN_AGENT_ENDPOINT),
      baseUrl: `${resolvedOrigin}/v1`,
      headers,
      contextWindow: AGENT_MODEL_CONTEXT_WINDOW,
      maxTokens: AGENT_MODEL_MAX_TOKENS,
    }
    if (options.builtInContext) {
      const builtInContext = deps.providerOverride
        ? { ...options.builtInContext, provider: deps.providerOverride }
        : options.builtInContext
      onPayload = (payload) => {
        const messages = Array.isArray(payload.messages)
          ? payload.messages.filter(message => !isSystemLikeMessage(message))
          : payload.messages
        return { ...payload, messages, xmcl: builtInContext }
      }
    }
  } else {
    const api = provider.api ?? DEFAULT_AGENT_API
    const baseUrl = resolveCustomAgentBaseUrl(provider.endpoint, api)
    apiKey = provider.apiKey || (isLocalAgentEndpoint(provider.endpoint) ? 'local' : '')
    model = {
      id: provider.model,
      api,
      provider: resolveAgentProviderId(provider.endpoint),
      baseUrl,
      contextWindow: AGENT_MODEL_CONTEXT_WINDOW,
      maxTokens: AGENT_MODEL_MAX_TOKENS,
    }
  }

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
