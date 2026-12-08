import { describe, expect, it } from 'vitest'
import { createAgentModel, resolveAgentTransportBaseUrl, toPiMessage } from './protocol'

describe('agent protocol multi-API support', () => {
  it('defaults createAgentModel to openai-completions with reasoning enabled', () => {
    const model = createAgentModel('https://api.example.com/v1/chat/completions', 'gpt-4o')
    expect(model.api).toBe('openai-completions')
    expect(model.baseUrl).toBe('https://api.example.com/v1')
    expect(model.reasoning).toBe(true)
  })

  it('creates models for each supported AgentProviderApi', () => {
    expect(createAgentModel('https://api.anthropic.com', 'claude-sonnet-4', 'anthropic-messages').api).toBe('anthropic-messages')
    expect(createAgentModel('https://api.openai.com/v1', 'o3', 'openai-responses').api).toBe('openai-responses')
    expect(createAgentModel('https://generativelanguage.googleapis.com/v1beta', 'gemini-2.5-pro', 'google-generative-ai').api).toBe('google-generative-ai')
  })

  it('resolves transport base URLs for each protocol on BUILTIN_AGENT_ORIGIN', () => {
    expect(resolveAgentTransportBaseUrl('openai-completions')).toBe('https://ai.xmcl.app/v1')
    expect(resolveAgentTransportBaseUrl('openai-responses')).toBe('https://ai.xmcl.app/v1')
    expect(resolveAgentTransportBaseUrl('anthropic-messages')).toBe('https://ai.xmcl.app')
    expect(resolveAgentTransportBaseUrl('google-generative-ai')).toBe('https://ai.xmcl.app/v1beta')
  })

  it('propagates api to reconstructed assistant messages in toPiMessage', () => {
    const msg = toPiMessage({ role: 'assistant', content: 'hello' }, 'custom-openai', 'claude-sonnet-4', 'anthropic-messages')
    expect(msg?.role).toBe('assistant')
    if (msg?.role === 'assistant') {
      expect(msg.api).toBe('anthropic-messages')
    }
  })
})
