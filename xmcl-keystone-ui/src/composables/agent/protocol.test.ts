import {
  BUILTIN_AGENT_ENDPOINT,
  BUILTIN_AGENT_MODEL,
  BUILTIN_AGENT_PROVIDER_ID,
} from '@xmcl/runtime-api'
import { describe, expect, it } from 'vitest'
import { createXmclBuiltInPayload } from './prompt'
import { createAgentModel, resolveAgentTransportBaseUrl, toPiMessage } from './protocol'

describe('agent protocol multi-API support', () => {
  it('defaults createAgentModel to openai-completions with reasoning enabled', () => {
    const model = createAgentModel('https://api.example.com/v1/chat/completions', 'gpt-4o')
    expect(model.api).toBe('openai-completions')
    expect(model.baseUrl).toBe('https://api.example.com/v1')
    expect(model.reasoning).toBe(true)
  })

  it('sets openai-completions compat flags for built-in XMCL agent model', () => {
    const model = createAgentModel(BUILTIN_AGENT_ENDPOINT, BUILTIN_AGENT_MODEL)
    expect(model.provider).toBe(BUILTIN_AGENT_PROVIDER_ID)
    expect(model.api).toBe('openai-completions')
    expect(model.reasoning).toBe(true)
    expect((model as any).compat).toEqual({
      supportsDeveloperRole: false,
      supportsUsageInStreaming: true,
      requiresThinkingAsText: false,
    })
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

  it('preserves thinkingSignature as reasoning_content in toPiMessage', () => {
    const msg = toPiMessage(
      { role: 'assistant', content: 'answer', reasoningContent: 'step by step' },
      BUILTIN_AGENT_PROVIDER_ID,
      BUILTIN_AGENT_MODEL,
    )
    expect(msg?.role).toBe('assistant')
    if (msg?.role === 'assistant') {
      expect(msg.content[0]).toEqual({
        type: 'thinking',
        thinking: 'step by step',
        thinkingSignature: 'reasoning_content',
      })
    }
  })

  it('strips system or developer prompt and attaches xmcl context in createXmclBuiltInPayload', () => {
    const context = {
      promptVersion: 1 as const,
      agentType: 'launcher' as const,
      locale: 'en',
      provider: 'deepseek' as const,
    }
    const fromSystem = createXmclBuiltInPayload({
      model: BUILTIN_AGENT_MODEL,
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hello' },
        { role: 'tool', tool_call_id: 'c1', content: 'ok' },
      ],
    }, context)
    expect(fromSystem.messages).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
      { role: 'tool', tool_call_id: 'c1', content: 'ok' },
    ])
    expect(fromSystem.xmcl).toEqual(context)

    const fromDeveloper = createXmclBuiltInPayload({
      model: BUILTIN_AGENT_MODEL,
      messages: [
        { role: 'developer', content: 'dev' },
        { role: 'user', content: 'hi' },
      ],
    }, context)
    expect(fromDeveloper.messages).toEqual([{ role: 'user', content: 'hi' }])
    expect(fromDeveloper.xmcl).toEqual(context)
  })
})
