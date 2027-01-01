import { describe, expect, test } from 'vitest'
import {
  BUILTIN_AGENT_ENDPOINT,
  BUILTIN_AGENT_MODEL,
  BUILTIN_AGENT_PROVIDER_ID,
  CUSTOM_AGENT_PROVIDER_ID,
  DEFAULT_AGENT_ENDPOINT,
  DEFAULT_AGENT_MODEL,
  isLocalAgentEndpoint,
  normalizeAgentBaseUrl,
  resolveAgentProviderId,
  resolveAgentProviderRequestUrl,
  resolveAgentSecretAccount,
} from './AgentService'

describe('agent provider settings', () => {
  test('uses the built-in XMCL provider by default', () => {
    expect(DEFAULT_AGENT_ENDPOINT).toBe('')
    expect(DEFAULT_AGENT_MODEL).toBe('')
    expect(BUILTIN_AGENT_MODEL).toBe('xmcl-agent')
  })

  test('external endpoints resolve to the custom provider', () => {
    expect(resolveAgentProviderId('https://example.com/v1/chat/completions')).toBe(CUSTOM_AGENT_PROVIDER_ID)
  })

  test.each([
    [BUILTIN_AGENT_ENDPOINT, BUILTIN_AGENT_PROVIDER_ID],
    ['', BUILTIN_AGENT_PROVIDER_ID],
    ['https://provider.example/v1/chat/completions', CUSTOM_AGENT_PROVIDER_ID],
    ['https://ai.xmcl.app.attacker.example/chat/completions', CUSTOM_AGENT_PROVIDER_ID],
    ['not a URL containing ai.xmcl.app', CUSTOM_AGENT_PROVIDER_ID],
  ])('resolves %s as %s', (endpoint, expected) => {
    expect(resolveAgentProviderId(endpoint)).toBe(expected)
  })

  test('external endpoints are isolated from the built-in provider', () => {
    for (const endpoint of [
      'https://api.openai.com.attacker.example/v1/chat/completions',
      'https://evil.example/?x=api.openai.com',
      'https://notapi.openai.com.co/v1/chat/completions',
      'https://api.deepseek.com.example.net/v1/chat/completions',
    ]) {
      expect(resolveAgentProviderId(endpoint)).toBe(CUSTOM_AGENT_PROVIDER_ID)
      expect(resolveAgentSecretAccount(endpoint)).not.toBe(BUILTIN_AGENT_PROVIDER_ID)
    }
  })

  test('base url strips the chat completions suffix', () => {
    expect(normalizeAgentBaseUrl('https://api.openai.com/v1/chat/completions/')).toBe('https://api.openai.com/v1')
  })
})

describe('resolveAgentSecretAccount', () => {
  test('uses the built-in provider account for the default endpoint', () => {
    expect(resolveAgentSecretAccount(DEFAULT_AGENT_ENDPOINT)).toBe(BUILTIN_AGENT_PROVIDER_ID)
  })

  test('separates distinct custom hosts so keys do not leak between them', () => {
    const a = resolveAgentSecretAccount('https://a.example.com/v1/chat/completions')
    const b = resolveAgentSecretAccount('https://b.example.com/v1/chat/completions')
    expect(a).not.toBe(b)
    expect(a.startsWith(CUSTOM_AGENT_PROVIDER_ID)).toBe(true)
  })

  test('is stable across paths and casing on the same custom host', () => {
    expect(resolveAgentSecretAccount('https://A.Example.com/v1/chat/completions'))
      .toBe(resolveAgentSecretAccount('https://a.example.com/v2/chat/completions'))
  })

  test('does not throw on an unparseable endpoint', () => {
    expect(() => resolveAgentSecretAccount('not a url')).not.toThrow()
  })
})

describe('resolveAgentProviderRequestUrl', () => {
  test('appends /chat/completions to OpenAI-style /v1 base URL without duplicating /v1', () => {
    const resolved = resolveAgentProviderRequestUrl('https://api.openai.com/v1', '/v1/chat/completions')
    expect(resolved.toString()).toBe('https://api.openai.com/v1/chat/completions')
  })

  test('appends /chat/completions to /v1/ base URL with trailing slash', () => {
    const resolved = resolveAgentProviderRequestUrl('https://api.openai.com/v1/', '/v1/chat/completions')
    expect(resolved.toString()).toBe('https://api.openai.com/v1/chat/completions')
  })

  test('preserves full /chat/completions URL as-is', () => {
    const resolved = resolveAgentProviderRequestUrl('https://api.openai.com/v1/chat/completions', '/v1/chat/completions')
    expect(resolved.toString()).toBe('https://api.openai.com/v1/chat/completions')
  })

  test('appends suffix to non-v1 base path', () => {
    const resolved = resolveAgentProviderRequestUrl('https://proxy.example/openai/v2', '/v1/chat/completions')
    expect(resolved.toString()).toBe('https://proxy.example/openai/v2/chat/completions')
  })

  test('uses full request pathname when endpoint has no path', () => {
    const resolved = resolveAgentProviderRequestUrl('https://api.example.com', '/v1/chat/completions')
    expect(resolved.toString()).toBe('https://api.example.com/v1/chat/completions')
  })

  test('resolves OpenAI responses API path', () => {
    expect(
      resolveAgentProviderRequestUrl('https://api.openai.com/v1', '/v1/responses', 'openai-responses').toString(),
    ).toBe('https://api.openai.com/v1/responses')
    expect(
      resolveAgentProviderRequestUrl('https://api.openai.com/v1/responses', '/v1/responses', 'openai-responses').toString(),
    ).toBe('https://api.openai.com/v1/responses')
  })

  test('switches OpenAI protocols without losing a custom path prefix', () => {
    expect(resolveAgentProviderRequestUrl('https://example.com/proxy/v1/chat/completions', '/v1/responses', 'openai-responses').pathname)
      .toBe('/proxy/v1/responses')
    expect(resolveAgentProviderRequestUrl('https://example.com/proxy/v1/responses', '/v1/chat/completions', 'openai-completions').pathname)
      .toBe('/proxy/v1/chat/completions')
  })

  test('resolves Anthropic messages API path', () => {
    expect(
      resolveAgentProviderRequestUrl('https://api.anthropic.com/v1', '/v1/messages', 'anthropic-messages').toString(),
    ).toBe('https://api.anthropic.com/v1/messages')
    expect(
      resolveAgentProviderRequestUrl('https://api.anthropic.com', '/v1/messages', 'anthropic-messages').toString(),
    ).toBe('https://api.anthropic.com/v1/messages')
    expect(
      resolveAgentProviderRequestUrl('https://api.anthropic.com/v1/messages', '/v1/messages', 'anthropic-messages').toString(),
    ).toBe('https://api.anthropic.com/v1/messages')
  })

  test('resolves Google Generative AI v1beta models path', () => {
    expect(
      resolveAgentProviderRequestUrl(
        'https://generativelanguage.googleapis.com/v1beta',
        '/v1beta/models/gemini-2.5-flash:streamGenerateContent',
        'google-generative-ai',
      ).toString(),
    ).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent')
    expect(
      resolveAgentProviderRequestUrl(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent',
        '/v1beta/models/gemini-2.5-flash:streamGenerateContent',
        'google-generative-ai',
      ).toString(),
    ).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent')
  })

  test('rejects non-http protocols', () => {
    expect(() => resolveAgentProviderRequestUrl('file:///tmp/agent', '/v1/chat/completions')).toThrow()
  })
})

describe('isLocalAgentEndpoint', () => {
  test.each([
    'http://localhost:11434/v1',
    'http://LOCALHOST/v1',
    'http://127.0.0.1:1234/v1',
    'http://[::1]:8080/v1',
    'http://0.0.0.0:11434/v1',
    'http://macbook.local:11434/v1',
    'https://ollama.local/v1',
  ])('returns true for local endpoint %s', (endpoint) => {
    expect(isLocalAgentEndpoint(endpoint)).toBe(true)
  })

  test.each([
    'https://api.openai.com/v1',
    'https://localhost.example.com/v1',
    'https://127.0.0.1.nip.io/v1',
    'not a url',
    '',
  ])('returns false for non-local or invalid endpoint %s', (endpoint) => {
    expect(isLocalAgentEndpoint(endpoint)).toBe(false)
  })
})
