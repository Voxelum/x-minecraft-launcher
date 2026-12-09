import { BUILTIN_AGENT_ENDPOINT } from '@xmcl/runtime-api'
import { describe, expect, test, vi } from 'vitest'
import type { Context } from '~/app'
import { createAgentProtocolHandler, resolveBuiltinAgentOrigin } from './providerProtocol'

function context(url = BUILTIN_AGENT_ENDPOINT, headers: Record<string, any> = {}): Context {
  return {
    request: {
      method: 'POST',
      url: new URL(url),
      headers,
      body: '{}',
    },
    response: { headers: {} },
    handle: vi.fn(),
  }
}

describe('agent protocol', () => {
  test('routes custom mode to its endpoint with its stored key', async () => {
    const handler = createAgentProtocolHandler(
      async () => ({
        mode: 'custom',
        endpoint: 'https://provider.example/v1/chat/completions',
        model: 'custom-model',
        apiKey: 'custom-key',
      }),
      async () => ({ accessToken: 'xmcl-token', accountId: 'account-id' }),
    )
    const ctx = context(BUILTIN_AGENT_ENDPOINT, {
      Authorization: 'Bearer renderer-value',
      'X-XMCL-Account-ID': 'renderer-account',
    })

    await handler(ctx)

    expect(ctx.request.url.toString()).toBe('https://provider.example/v1/chat/completions')
    expect(ctx.request.headers).toEqual({ authorization: 'Bearer custom-key' })
    expect(ctx.request.skipRemainingHandlers).toBe(true)
  })

  test('authenticates builtin mode with the XMCL session and account', async () => {
    const handler = createAgentProtocolHandler(
      async () => ({ mode: 'builtin' }),
      async () => ({ accessToken: 'xmcl-token', accountId: 'account-id' }),
    )
    const ctx = context(BUILTIN_AGENT_ENDPOINT, { authorization: 'Bearer renderer-value' })

    await handler(ctx)

    expect(ctx.request.url.toString()).toBe('https://ai.xmcl.app/v1/chat/completions')
    expect(ctx.request.headers).toEqual({
      authorization: 'Bearer xmcl-token',
      'x-xmcl-account-id': 'account-id',
    })
    expect(ctx.request.skipRemainingHandlers).toBe(true)
  })

  test('authenticates builtin mode with a URL-specific DPoP proof', async () => {
    const resolveXmclAuthorization = vi.fn(async () => ({
      accessToken: 'xmcl-token',
      accountId: 'account-id',
      tokenType: 'DPoP' as const,
      dpopProof: 'proof-for-final-url',
    }))
    const handler = createAgentProtocolHandler(
      async () => ({ mode: 'builtin' }),
      resolveXmclAuthorization,
    )
    const ctx = context(BUILTIN_AGENT_ENDPOINT, { authorization: 'stale' })

    await handler(ctx)

    expect(resolveXmclAuthorization).toHaveBeenCalledWith({
      method: 'POST',
      url: new URL('https://ai.xmcl.app/v1/chat/completions'),
    })
    expect(ctx.request.headers).toMatchObject({
      authorization: 'DPoP xmcl-token',
      DPoP: 'proof-for-final-url',
      'x-xmcl-account-id': 'account-id',
    })
  })

  test('rejects builtin mode without an XMCL session', async () => {
    const handler = createAgentProtocolHandler(
      async () => ({ mode: 'builtin' }),
      async () => undefined,
    )
    const ctx = context()

    await handler(ctx)

    expect(ctx.response.status).toBe(401)
    expect(ctx.response.headers).toEqual({ 'content-type': 'application/json' })
    expect(ctx.response.handled).toBe(true)
  })

  test('rejects unconfigured mode without resolving XMCL authorization', async () => {
    const resolveXmclAuthorization = vi.fn(async () => ({
      accessToken: 'xmcl-token',
      accountId: 'account-id',
    }))
    const handler = createAgentProtocolHandler(
      async () => ({ mode: 'unconfigured' }),
      resolveXmclAuthorization,
    )
    const ctx = context()

    await handler(ctx)

    expect(ctx.response.status).toBe(401)
    expect(ctx.response.handled).toBe(true)
    expect(ctx.request.url.toString()).toBe(BUILTIN_AGENT_ENDPOINT)
    expect(resolveXmclAuthorization).not.toHaveBeenCalled()
  })

  test('routes custom base URL for /v1/chat/completions and /v1/responses without duplicating /v1', async () => {
    const completionsHandler = createAgentProtocolHandler(
      async () => ({
        mode: 'custom',
        endpoint: 'https://api.openai.com/v1',
        model: 'gpt-4.1',
        api: 'openai-completions',
        apiKey: 'openai-key',
      }),
      async () => undefined,
    )
    const completionsCtx = context('https://ai.xmcl.app/v1/chat/completions')
    await completionsHandler(completionsCtx)
    expect(completionsCtx.request.url.toString()).toBe('https://api.openai.com/v1/chat/completions')
    expect(completionsCtx.request.headers).toEqual({ authorization: 'Bearer openai-key' })
    expect(completionsCtx.request.skipRemainingHandlers).toBe(true)

    const responsesHandler = createAgentProtocolHandler(
      async () => ({
        mode: 'custom',
        endpoint: 'https://api.openai.com/v1',
        model: 'gpt-4.1',
        api: 'openai-responses',
        apiKey: 'openai-key',
      }),
      async () => undefined,
    )
    const responsesCtx = context('https://ai.xmcl.app/v1/responses')
    await responsesHandler(responsesCtx)
    expect(responsesCtx.request.url.toString()).toBe('https://api.openai.com/v1/responses')
    expect(responsesCtx.request.headers).toEqual({ authorization: 'Bearer openai-key' })
    expect(responsesCtx.request.skipRemainingHandlers).toBe(true)
  })

  test('allows local endpoint without API key and omits Authorization header', async () => {
    const handler = createAgentProtocolHandler(
      async () => ({
        mode: 'custom',
        endpoint: 'http://localhost:11434/v1',
        model: 'qwen2.5-coder',
        api: 'openai-completions',
        apiKey: '',
      }),
      async () => undefined,
    )
    const ctx = context('https://ai.xmcl.app/v1/chat/completions', {
      authorization: 'Bearer stale-renderer-token',
    })

    await handler(ctx)

    expect(ctx.response.status).toBeUndefined()
    expect(ctx.request.url.toString()).toBe('http://localhost:11434/v1/chat/completions')
    expect(ctx.request.headers).toEqual({})
    expect(ctx.request.skipRemainingHandlers).toBe(true)
  })

  test('routes anthropic-messages with x-api-key header and strips authorization', async () => {
    const handler = createAgentProtocolHandler(
      async () => ({
        mode: 'custom',
        endpoint: 'https://api.anthropic.com/v1',
        model: 'claude-sonnet-4-5',
        api: 'anthropic-messages',
        apiKey: 'anthropic-key',
      }),
      async () => undefined,
    )
    const ctx = context('https://ai.xmcl.app/v1/messages', {
      authorization: 'Bearer renderer-value',
    })

    await handler(ctx)

    expect(ctx.request.url.toString()).toBe('https://api.anthropic.com/v1/messages')
    expect(ctx.request.headers).toEqual({ 'x-api-key': 'anthropic-key' })
    expect(ctx.request.skipRemainingHandlers).toBe(true)
  })

  test('routes google-generative-ai with x-goog-api-key and preserves query string', async () => {
    const handler = createAgentProtocolHandler(
      async () => ({
        mode: 'custom',
        endpoint: 'https://generativelanguage.googleapis.com/v1beta',
        model: 'gemini-2.5-flash',
        api: 'google-generative-ai',
        apiKey: 'google-key',
      }),
      async () => undefined,
    )
    const ctx = context('https://ai.xmcl.app/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse', {
      authorization: 'Bearer renderer-value',
    })

    await handler(ctx)

    expect(ctx.request.url.toString()).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse')
    expect(ctx.request.headers).toEqual({ 'x-goog-api-key': 'google-key' })
    expect(ctx.request.skipRemainingHandlers).toBe(true)
  })

  test('rewrites builtin requests to resolved staging origin, signs DPoP against it, and preserves x-xmcl-ai-provider', async () => {
    const resolveXmclAuthorization = vi.fn(async () => ({
      accessToken: 'staging-token',
      accountId: 'account-id',
      tokenType: 'DPoP' as const,
      dpopProof: 'staging-dpop',
    }))
    const handler = createAgentProtocolHandler(
      async () => ({ mode: 'builtin' }),
      resolveXmclAuthorization,
      async () => 'https://staging-ai.xmcl.app',
    )
    const ctx = context(BUILTIN_AGENT_ENDPOINT, {
      authorization: 'Bearer renderer-value',
      'x-xmcl-ai-provider': 'agnes',
    })

    await handler(ctx)

    expect(resolveXmclAuthorization).toHaveBeenCalledWith({
      method: 'POST',
      url: new URL('https://staging-ai.xmcl.app/v1/chat/completions'),
    })
    expect(ctx.request.url.toString()).toBe('https://staging-ai.xmcl.app/v1/chat/completions')
    expect(ctx.request.headers).toEqual({
      authorization: 'DPoP staging-token',
      DPoP: 'staging-dpop',
      'x-xmcl-account-id': 'account-id',
      'x-xmcl-ai-provider': 'agnes',
    })
  })

  test('resolveBuiltinAgentOrigin follows env > xmclAiApiBaseUrl > xmclApiBaseUrl > apiEnvironment > default priority', () => {
    expect(resolveBuiltinAgentOrigin(
      { xmclAiApiBaseUrl: 'https://flight-ai.xmcl.app', xmclApiBaseUrl: 'https://flight-api.xmcl.app' },
      { XMCL_AI_API_BASE_URL: 'http://127.0.0.1:8787/' },
    )).toBe('http://127.0.0.1:8787')
    expect(resolveBuiltinAgentOrigin(
      { xmclAiApiBaseUrl: 'https://flight-ai.xmcl.app', xmclApiBaseUrl: 'https://flight-api.xmcl.app' },
      {},
    )).toBe('https://flight-ai.xmcl.app')
    expect(resolveBuiltinAgentOrigin(
      { xmclApiBaseUrl: 'https://flight-api.xmcl.app' },
      {},
    )).toBe('https://flight-api.xmcl.app')
    expect(resolveBuiltinAgentOrigin(
      { xmclApiEnvironment: 'staging' },
      {},
    )).toBe('https://ai-staging.xmcl.app')
    expect(resolveBuiltinAgentOrigin({}, {})).toBe('https://ai.xmcl.app')
  })
  test('ignores unrelated requests', async () => {
    const resolveProvider = vi.fn(async () => ({ mode: 'builtin' as const }))
    const handler = createAgentProtocolHandler(resolveProvider, async () => undefined)
    const ctx = context('https://api.xmcl.api/other')

    await handler(ctx)

    expect(resolveProvider).not.toHaveBeenCalled()
    expect(ctx.response.status).toBeUndefined()
  })
})