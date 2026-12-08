import {
  BUILTIN_AGENT_ENDPOINT,
  BUILTIN_AGENT_MODEL,
  BUILTIN_AGENT_ORIGIN,
  type AgentOneShotToolCallOptions,
} from '@xmcl/runtime-api'
import type { AssistantMessage, ProviderStreams } from '@earendil-works/pi-ai'
import { describe, expect, test, vi } from 'vitest'
import { executeOneShotToolCall, resolveCustomAgentBaseUrl } from './llmClient'

function createBaseOptions(overrides: Partial<AgentOneShotToolCallOptions> = {}): AgentOneShotToolCallOptions {
  return {
    agentId: 'modpack-changelog',
    systemPrompt: 'You are a helpful assistant.',
    userPrompt: 'Generate a release changelog.',
    tool: {
      name: 'propose_modpack_release',
      description: 'Submit the proposed release.',
      parameters: {
        type: 'object',
        properties: {
          version: { type: 'string' },
          changelog: { type: 'string' },
        },
        required: ['version', 'changelog'],
      },
    },
    ...overrides,
  }
}

function createAssistantMessage(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    role: 'assistant',
    content: [
      {
        type: 'toolCall',
        id: 'call_1',
        name: 'propose_modpack_release',
        arguments: { version: '1.2.3', changelog: '- Fixed bugs' },
      },
    ],
    api: 'openai-completions',
    provider: 'xmcl',
    model: BUILTIN_AGENT_MODEL,
    usage: {
      input: 10,
      output: 20,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 30,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: 'toolUse',
    timestamp: Date.now(),
    ...overrides,
  }
}

describe('resolveCustomAgentBaseUrl', () => {
  test('normalizes openai-completions endpoints', () => {
    expect(resolveCustomAgentBaseUrl('https://api.openai.com/v1/chat/completions/', 'openai-completions'))
      .toBe('https://api.openai.com/v1')
    expect(resolveCustomAgentBaseUrl('https://api.openai.com/v1/', 'openai-completions'))
      .toBe('https://api.openai.com/v1')
  })

  test('normalizes openai-responses endpoints', () => {
    expect(resolveCustomAgentBaseUrl('https://api.openai.com/v1/responses', 'openai-responses'))
      .toBe('https://api.openai.com/v1')
  })

  test('normalizes anthropic-messages endpoints', () => {
    expect(resolveCustomAgentBaseUrl('https://api.anthropic.com/v1/messages', 'anthropic-messages'))
      .toBe('https://api.anthropic.com')
    expect(resolveCustomAgentBaseUrl('https://api.anthropic.com/v1', 'anthropic-messages'))
      .toBe('https://api.anthropic.com')
  })

  test('normalizes google-generative-ai endpoints', () => {
    expect(resolveCustomAgentBaseUrl('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent', 'google-generative-ai'))
      .toBe('https://generativelanguage.googleapis.com/v1beta')
  })
})

describe('executeOneShotToolCall', () => {
  test('builtin mode attaches XMCL auth headers and xmclAgent payload context', async () => {
    const streamSimple = vi.fn(() => ({
      result: vi.fn().mockResolvedValue(createAssistantMessage()),
    })) as unknown as ProviderStreams['streamSimple']
    const resolveXmclAuth = vi.fn().mockResolvedValue({
      accessToken: 'secret-token',
      accountId: 'acc-42',
      tokenType: 'DPoP' as const,
      dpopProof: 'proof-jwt',
    })

    const builtInContext = { promptVersion: 1, agentType: 'modpack-changelog', locale: 'en' }
    const result = await executeOneShotToolCall<{ version: string; changelog: string }>(
      createBaseOptions({ builtInContext }),
      {
        resolveProvider: async () => ({ mode: 'builtin' }),
        resolveXmclAuth,
        resolveProviderApi: () => ({ stream: streamSimple, streamSimple } as unknown as ProviderStreams),
      },
    )

    expect(result).toEqual({ version: '1.2.3', changelog: '- Fixed bugs' })
    expect(resolveXmclAuth).toHaveBeenCalledWith({
      method: 'POST',
      url: BUILTIN_AGENT_ENDPOINT,
    })

    const [model, context, streamOptions] = (streamSimple as any).mock.calls[0]
    expect(model.api).toBe('openai-completions')
    expect(model.id).toBe(BUILTIN_AGENT_MODEL)
    expect(model.baseUrl).toBe(`${BUILTIN_AGENT_ORIGIN}/v1`)
    expect(model.compat).toEqual({
      supportsDeveloperRole: false,
      supportsUsageInStreaming: true,
    })
    expect(model.headers).toEqual({
      Authorization: 'DPoP secret-token',
      'x-xmcl-account-id': 'acc-42',
      DPoP: 'proof-jwt',
    })
    expect(context.systemPrompt).toBe('You are a helpful assistant.')
    expect(context.tools).toHaveLength(1)
    expect(streamOptions.onPayload).toBeTypeOf('function')
    expect(streamOptions.onPayload({
      model: BUILTIN_AGENT_MODEL,
      messages: [
        { role: 'system', content: 'You are a helpful assistant.' },
        { role: 'developer', content: 'dev prompt' },
        { role: 'user', content: 'Generate a release changelog.' },
      ],
    })).toEqual({
      model: BUILTIN_AGENT_MODEL,
      messages: [{ role: 'user', content: 'Generate a release changelog.' }],
      xmcl: builtInContext,
    })
  })

  test('builtin mode supports custom builtinOrigin and providerOverride', async () => {
    const streamSimple = vi.fn(() => ({
      result: vi.fn().mockResolvedValue(createAssistantMessage()),
    })) as unknown as ProviderStreams['streamSimple']
    const resolveXmclAuth = vi.fn().mockResolvedValue({
      accessToken: 'staging-token',
      accountId: 'acc-99',
      tokenType: 'DPoP' as const,
      dpopProof: 'staging-proof',
    })

    const builtInContext = { promptVersion: 1, agentType: 'modpack-changelog', locale: 'en' }
    await executeOneShotToolCall(createBaseOptions({ builtInContext }), {
      resolveProvider: async () => ({ mode: 'builtin' }),
      resolveXmclAuth,
      resolveProviderApi: () => ({ stream: streamSimple, streamSimple } as unknown as ProviderStreams),
      builtinOrigin: 'https://staging-api.xmcl.app',
      providerOverride: 'deepseek',
    })

    expect(resolveXmclAuth).toHaveBeenCalledWith({
      method: 'POST',
      url: 'https://staging-api.xmcl.app/v1/chat/completions',
    })
    const [model, , streamOptions] = (streamSimple as any).mock.calls[0]
    expect(model.baseUrl).toBe('https://staging-api.xmcl.app/v1')
    expect(model.headers).toEqual({
      Authorization: 'DPoP staging-token',
      'x-xmcl-account-id': 'acc-99',
      DPoP: 'staging-proof',
      'x-xmcl-ai-provider': 'deepseek',
    })
    expect(streamOptions.onPayload({
      model: BUILTIN_AGENT_MODEL,
      messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }],
    })).toEqual({
      model: BUILTIN_AGENT_MODEL,
      messages: [{ role: 'user', content: 'hi' }],
      xmcl: { ...builtInContext, provider: 'deepseek' },
    })
  })

  test('custom mode with OpenAI endpoint passes baseUrl and apiKey', async () => {
    const streamSimple = vi.fn(() => ({
      result: vi.fn().mockResolvedValue(createAssistantMessage()),
    })) as unknown as ProviderStreams['streamSimple']
    const resolveProviderApi = vi.fn(() => ({ stream: streamSimple, streamSimple } as unknown as ProviderStreams))

    const result = await executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        model: 'gpt-4o',
        api: 'openai-completions',
        apiKey: 'sk-test-key',
      }),
      resolveProviderApi,
    })

    expect(result).toEqual({ version: '1.2.3', changelog: '- Fixed bugs' })
    expect(resolveProviderApi).toHaveBeenCalledWith('openai-completions')
    const [model, , streamOptions] = (streamSimple as any).mock.calls[0]
    expect(model.baseUrl).toBe('https://api.openai.com/v1')
    expect(model.id).toBe('gpt-4o')
    expect(streamOptions.apiKey).toBe('sk-test-key')
    expect(streamOptions.onPayload).toBeUndefined()
  })

  test('custom mode with Anthropic endpoint normalizes baseUrl and selects anthropic-messages', async () => {
    const streamSimple = vi.fn(() => ({
      result: vi.fn().mockResolvedValue(createAssistantMessage({ api: 'anthropic-messages' })),
    })) as unknown as ProviderStreams['streamSimple']
    const resolveProviderApi = vi.fn(() => ({ stream: streamSimple, streamSimple } as unknown as ProviderStreams))

    await executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'https://api.anthropic.com/v1/messages',
        model: 'claude-sonnet-4-5',
        api: 'anthropic-messages',
        apiKey: 'sk-ant-test',
      }),
      resolveProviderApi,
    })

    expect(resolveProviderApi).toHaveBeenCalledWith('anthropic-messages')
    const [model, , streamOptions] = (streamSimple as any).mock.calls[0]
    expect(model.baseUrl).toBe('https://api.anthropic.com')
    expect(model.api).toBe('anthropic-messages')
    expect(streamOptions.apiKey).toBe('sk-ant-test')
  })

  test('custom mode with local endpoint without apiKey uses "local" placeholder key', async () => {
    const streamSimple = vi.fn(() => ({
      result: vi.fn().mockResolvedValue(createAssistantMessage()),
    })) as unknown as ProviderStreams['streamSimple']

    await executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'http://localhost:11434/v1',
        model: 'qwen2.5-coder',
        api: 'openai-completions',
        apiKey: '',
      }),
      resolveProviderApi: () => ({ stream: streamSimple, streamSimple } as unknown as ProviderStreams),
    })

    const [model, , streamOptions] = (streamSimple as any).mock.calls[0]
    expect(model.baseUrl).toBe('http://localhost:11434/v1')
    expect(streamOptions.apiKey).toBe('local')
  })

  test('throws AbortError when stream stops with aborted', async () => {
    const streamSimple = vi.fn(() => ({
      result: vi.fn().mockResolvedValue(createAssistantMessage({ stopReason: 'aborted', content: [] })),
    })) as unknown as ProviderStreams['streamSimple']

    await expect(executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'http://localhost:11434/v1',
        model: 'qwen2.5-coder',
        api: 'openai-completions',
        apiKey: '',
      }),
      resolveProviderApi: () => ({ stream: streamSimple, streamSimple } as unknown as ProviderStreams),
    })).rejects.toMatchObject({ name: 'AbortError' })
  })

  test('throws descriptive error when AI does not call the expected tool', async () => {
    const streamSimple = vi.fn(() => ({
      result: vi.fn().mockResolvedValue(createAssistantMessage({
        stopReason: 'stop',
        content: [{ type: 'text', text: 'Here is your changelog.' }],
      })),
    })) as unknown as ProviderStreams['streamSimple']

    await expect(executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'http://localhost:11434/v1',
        model: 'qwen2.5-coder',
        api: 'openai-completions',
        apiKey: '',
      }),
      resolveProviderApi: () => ({ stream: streamSimple, streamSimple } as unknown as ProviderStreams),
    })).rejects.toThrow('The AI did not call propose_modpack_release.')
  })
})
