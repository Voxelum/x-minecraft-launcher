/// <reference path="./pi-ai-subpaths.d.ts" />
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
  type AgentOneShotToolCallOptions,
  type AgentProviderApi,
  type BuiltinAgentUpstreamProvider,
} from '@xmcl/runtime-api'
import type { Context, Model, ProviderStreams, Tool } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'
import { googleGenerativeAIApi } from '@earendil-works/pi-ai/api/google-generative-ai.lazy'
import type { ResolvedAgentProvider } from './AgentService'
import type { AgentXmclAuthorization, AgentXmclAuthorizationRequest } from './providerProtocol'

const providerApiCache = new Map<AgentProviderApi, ProviderStreams>()

export function resolveMainAgentProviderApi(api: AgentProviderApi = DEFAULT_AGENT_API): ProviderStreams {
  const cached = providerApiCache.get(api)
  if (cached) return cached
  let streams: ProviderStreams
  switch (api) {
    case 'openai-responses':
      streams = openAIResponsesApi()
      break
    case 'anthropic-messages':
      streams = anthropicMessagesApi()
      break
    case 'google-generative-ai':
      streams = googleGenerativeAIApi()
      break
    case 'openai-completions':
    default:
      streams = openAICompletionsApi()
      break
  }
  providerApiCache.set(api, streams)
  return streams
}

/**
 * Normalize a custom provider endpoint to the base URL expected by `@earendil-works/pi-ai`:
 * - `openai-completions`: strips trailing `/chat/completions`
 * - `openai-responses`: strips trailing `/responses`
 * - `anthropic-messages`: strips trailing `/v1/messages`, `/messages`, or `/v1` (Anthropic SDK appends `/v1/messages`)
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
  resolveProviderApi?: (api: AgentProviderApi) => ProviderStreams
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

  let api: AgentProviderApi
  let model: Model<AgentProviderApi>
  let apiKey: string | undefined
  let onPayload: ((payload: unknown) => unknown) | undefined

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

    api = 'openai-completions'
    model = {
      id: BUILTIN_AGENT_MODEL,
      name: BUILTIN_AGENT_MODEL,
      api,
      provider: resolveAgentProviderId(BUILTIN_AGENT_ENDPOINT),
      baseUrl: `${resolvedOrigin}/v1`,
      headers,
      compat: {
        supportsDeveloperRole: false,
        supportsUsageInStreaming: true,
      },
      reasoning: true,
      input: ['text', 'image'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: AGENT_MODEL_CONTEXT_WINDOW,
      maxTokens: AGENT_MODEL_MAX_TOKENS,
    }
    if (options.builtInContext) {
      const builtInContext = deps.providerOverride
        ? { ...options.builtInContext, provider: deps.providerOverride }
        : options.builtInContext
      onPayload = (payload) => {
        if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
          const body = payload as Record<string, unknown>
          const messages = Array.isArray(body.messages)
            ? body.messages.filter(message => !isSystemLikeMessage(message))
            : body.messages
          return { ...body, messages, xmcl: builtInContext }
        }
        return payload
      }
    }
  } else {
    api = provider.api ?? DEFAULT_AGENT_API
    const baseUrl = resolveCustomAgentBaseUrl(provider.endpoint, api)
    apiKey = provider.apiKey || (isLocalAgentEndpoint(provider.endpoint) ? 'local' : '')
    model = {
      id: provider.model,
      name: provider.model,
      api,
      provider: resolveAgentProviderId(provider.endpoint),
      baseUrl,
      reasoning: true,
      input: ['text', 'image'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: AGENT_MODEL_CONTEXT_WINDOW,
      maxTokens: AGENT_MODEL_MAX_TOKENS,
    }
  }

  const providerApi = (deps.resolveProviderApi ?? resolveMainAgentProviderApi)(api)
  const tool: Tool = {
    name: options.tool.name,
    description: options.tool.description,
    parameters: options.tool.parameters as Tool['parameters'],
  }

  const context: Context = {
    systemPrompt: options.systemPrompt,
    messages: [{ role: 'user', content: options.userPrompt, timestamp: Date.now() }],
    tools: [tool],
  }

  const stream = providerApi.streamSimple(model, context, {
    apiKey,
    signal,
    onPayload,
  })

  const message = await stream.result()
  if (signal?.aborted || message.stopReason === 'aborted') {
    throw createAbortError()
  }
  if (message.stopReason === 'error') {
    throw new Error(message.errorMessage || 'Agent request failed')
  }

  const toolCall = message.content.find(
    (part): part is Extract<(typeof message.content)[number], { type: 'toolCall' }> =>
      part.type === 'toolCall' && part.name === options.tool.name,
  )
  if (!toolCall) {
    throw new Error(`The AI did not call ${options.tool.name}.`)
  }
  return toolCall.arguments as TArgs
}
