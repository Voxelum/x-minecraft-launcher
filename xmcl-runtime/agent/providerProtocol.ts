import {
  BUILTIN_AGENT_ORIGIN,
  isLocalAgentEndpoint,
  resolveAgentProviderRequestUrl,
  resolveXmclApiEndpoints,
  XMCL_API_ENVIRONMENT_FLIGHT,
} from '@xmcl/runtime-api'
import type { Handler } from '~/app'
import type { ResolvedAgentProvider } from './AgentService'

const builtinOrigin = new URL(BUILTIN_AGENT_ORIGIN).origin

function parseValidOrigin(value: unknown, allowHttp = false): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const url = new URL(value.trim())
    const protocolOk = url.protocol === 'https:' || (allowHttp && url.protocol === 'http:')
    if (
      !protocolOk ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname.replace(/\/+$/, '') !== ''
    ) {
      return undefined
    }
    return url.origin
  } catch {
    return undefined
  }
}

export function resolveBuiltinAgentOrigin(
  flights?: Record<string, unknown>,
  env: Record<string, string | undefined> = process.env,
): string {
  const fromEnv = parseValidOrigin(env.XMCL_AI_API_BASE_URL, true)
  if (fromEnv) return fromEnv
  const fromAiFlight = parseValidOrigin(flights?.xmclAiApiBaseUrl, false)
  if (fromAiFlight) return fromAiFlight
  const fromApiFlight = resolveXmclApiEndpoints(
    flights?.xmclApiBaseUrl,
    undefined,
    flights?.[XMCL_API_ENVIRONMENT_FLIGHT],
  ).ai
  return fromApiFlight || BUILTIN_AGENT_ORIGIN
}

export interface AgentXmclAuthorization {
  accessToken: string
  accountId: string
  tokenType?: 'DPoP' | 'Bearer'
  dpopProof?: string
}

export interface AgentXmclAuthorizationRequest {
  method: string
  url: string | URL
}

function setHeader(headers: Record<string, any>, name: string, value?: string) {
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name.toLowerCase()) delete headers[key]
  }
  if (value) headers[name] = value
}

function isAgentApiPathname(pathname: string) {
  return pathname === '/v1'
    || pathname.startsWith('/v1/')
    || pathname === '/v1beta'
    || pathname.startsWith('/v1beta/')
}

export function createAgentProtocolHandler(
  resolveProvider: () => Promise<ResolvedAgentProvider>,
  resolveXmclAuthorization: (
    request?: AgentXmclAuthorizationRequest,
  ) => Promise<AgentXmclAuthorization | undefined>,
  resolveBuiltinOrigin?: () => Promise<string> | string,
): Handler {
  return async ({ request, response }) => {
    if (request.url.origin !== builtinOrigin || !isAgentApiPathname(request.url.pathname))
      return

    setHeader(request.headers, 'authorization')
    setHeader(request.headers, 'x-api-key')
    setHeader(request.headers, 'x-goog-api-key')
    setHeader(request.headers, 'DPoP')
    setHeader(request.headers, 'x-xmcl-account-id')
    const provider = await resolveProvider()
    if (provider.mode === 'custom') {
      if (!provider.apiKey && !isLocalAgentEndpoint(provider.endpoint)) {
        response.status = 401
        response.headers = { 'content-type': 'application/json' }
        response.body = JSON.stringify({ error: { message: 'Agent API key is not configured' } })
        response.handled = true
        return
      }
      let endpoint: URL
      try {
        endpoint = resolveAgentProviderRequestUrl(provider.endpoint, request.url.pathname, provider.api)
        if (request.url.search) {
          endpoint.search = request.url.search
        }
      } catch {
        response.status = 400
        response.headers = { 'content-type': 'application/json' }
        response.body = JSON.stringify({ error: { message: 'Invalid custom agent endpoint' } })
        response.handled = true
        return
      }
      request.url = endpoint
      if (provider.apiKey) {
        if (provider.api === 'anthropic-messages') {
          setHeader(request.headers, 'x-api-key', provider.apiKey)
        } else if (provider.api === 'google-generative-ai') {
          setHeader(request.headers, 'x-goog-api-key', provider.apiKey)
        } else {
          setHeader(request.headers, 'authorization', `Bearer ${provider.apiKey}`)
        }
      }
      request.skipRemainingHandlers = true
      return
    }

    if (provider.mode === 'unconfigured') {
      response.status = 401
      response.headers = { 'content-type': 'application/json' }
      response.body = JSON.stringify({ error: { message: 'Custom agent provider is not configured' } })
      response.handled = true
      return
    }

    const resolvedOrigin = (await resolveBuiltinOrigin?.()) || BUILTIN_AGENT_ORIGIN
    const targetUrl = new URL(`${request.url.pathname}${request.url.search}`, resolvedOrigin)
    const authorization = await resolveXmclAuthorization({
      method: request.method,
      url: targetUrl,
    })
    if (!authorization) {
      response.status = 401
      response.headers = { 'content-type': 'application/json' }
      response.body = JSON.stringify({ error: { message: 'XMCL account session is required' } })
      response.handled = true
      return
    }
    const tokenType = authorization.tokenType === 'DPoP' ? 'DPoP' : 'Bearer'
    setHeader(request.headers, 'authorization', `${tokenType} ${authorization.accessToken}`)
    setHeader(request.headers, 'DPoP', authorization.dpopProof)
    setHeader(request.headers, 'x-xmcl-account-id', authorization.accountId)
    request.url = targetUrl
    request.skipRemainingHandlers = true
  }
}
