import {
  BUILTIN_AGENT_ENDPOINT,
  BUILTIN_AGENT_MODEL,
  type AgentOneShotToolCallOptions,
} from '@xmcl/runtime-api'
import { describe, expect, test, vi } from 'vitest'
import { executeOneShotToolCall, resolveCustomAgentBaseUrl } from './llmClient'

function createBaseOptions(overrides: Partial<AgentOneShotToolCallOptions> = {}): AgentOneShotToolCallOptions {
  return {
    taskId: 'modpack-changelog',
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

function createSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })
}

function createOpenAIToolCallResponse(
  name = 'propose_modpack_release',
  args: Record<string, unknown> = { version: '1.2.3', changelog: '- Fixed bugs' },
): Response {
  return createSseResponse([
    `data: ${JSON.stringify({
      choices: [{
        delta: {
          tool_calls: [{
            index: 0,
            id: 'call_1',
            type: 'function',
            function: { name, arguments: JSON.stringify(args) },
          }],
        },
        finish_reason: 'tool_calls',
      }],
    })}\n\n`,
    'data: [DONE]\n\n',
  ])
}

function createAnthropicToolCallResponse(
  name = 'propose_modpack_release',
  args: Record<string, unknown> = { version: '1.2.3', changelog: '- Fixed bugs' },
): Response {
  return createSseResponse([
    `event: content_block_start\ndata: ${JSON.stringify({
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id: 'toolu_1', name, input: {} },
    })}\n\n`,
    `event: content_block_delta\ndata: ${JSON.stringify({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(args) },
    })}\n\n`,
    `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`,
    `event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 20 } })}\n\n`,
  ])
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
    let capturedUrl = ''
    let capturedHeaders: Record<string, string> = {}
    let capturedBody: Record<string, unknown> = {}
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      capturedBody = JSON.parse(String(init?.body ?? '{}'))
      return createOpenAIToolCallResponse()
    }) as unknown as typeof globalThis.fetch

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
        fetch: fetchMock,
      },
    )

    expect(result).toEqual({ version: '1.2.3', changelog: '- Fixed bugs' })
    expect(resolveXmclAuth).toHaveBeenCalledWith({
      method: 'POST',
      url: BUILTIN_AGENT_ENDPOINT,
    })
    expect(capturedUrl).toBe(BUILTIN_AGENT_ENDPOINT)
    expect(capturedHeaders).toMatchObject({
      Authorization: 'DPoP secret-token',
      'x-xmcl-account-id': 'acc-42',
      DPoP: 'proof-jwt',
    })
    expect(capturedBody.model).toBe(BUILTIN_AGENT_MODEL)
    expect(capturedBody.messages).toEqual([{ role: 'user', content: 'Generate a release changelog.' }])
    expect(capturedBody.xmcl).toEqual(builtInContext)
  })

  test('builtin mode supports custom builtinOrigin and providerOverride', async () => {
    let capturedUrl = ''
    let capturedHeaders: Record<string, string> = {}
    let capturedBody: Record<string, unknown> = {}
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      capturedBody = JSON.parse(String(init?.body ?? '{}'))
      return createOpenAIToolCallResponse()
    }) as unknown as typeof globalThis.fetch

    const resolveXmclAuth = vi.fn().mockResolvedValue({
      accessToken: 'staging-token',
      accountId: 'acc-99',
      tokenType: 'DPoP' as const,
      dpopProof: 'staging-proof',
    })

    const builtInContext = {
      promptVersion: 1,
      agentType: 'modpack-changelog',
      locale: 'en',
      escalationId: 'esc_test123456',
    }
    await executeOneShotToolCall(createBaseOptions({ builtInContext }), {
      resolveProvider: async () => ({ mode: 'builtin' }),
      resolveXmclAuth,
      fetch: fetchMock,
      builtinOrigin: 'https://staging-api.xmcl.app',
      providerOverride: 'deepseek',
    })

    expect(resolveXmclAuth).toHaveBeenCalledWith({
      method: 'POST',
      url: 'https://staging-api.xmcl.app/v1/chat/completions',
    })
    expect(capturedUrl).toBe('https://staging-api.xmcl.app/v1/chat/completions')
    expect(capturedHeaders).toMatchObject({
      Authorization: 'DPoP staging-token',
      'x-xmcl-account-id': 'acc-99',
      DPoP: 'staging-proof',
      'x-xmcl-ai-provider': 'deepseek',
      'x-xmcl-ai-escalation-id': 'esc_test123456',
    })
    expect(capturedBody.xmcl).toEqual({ ...builtInContext, provider: 'deepseek' })
  })

  test('custom mode with OpenAI endpoint passes baseUrl and apiKey', async () => {
    let capturedUrl = ''
    let capturedHeaders: Record<string, string> = {}
    let capturedBody: Record<string, unknown> = {}
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      capturedBody = JSON.parse(String(init?.body ?? '{}'))
      return createOpenAIToolCallResponse()
    }) as unknown as typeof globalThis.fetch

    const result = await executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        model: 'gpt-4o',
        api: 'openai-completions',
        apiKey: 'sk-test-key',
      }),
      fetch: fetchMock,
    })

    expect(result).toEqual({ version: '1.2.3', changelog: '- Fixed bugs' })
    expect(capturedUrl).toBe('https://api.openai.com/v1/chat/completions')
    expect(capturedHeaders.authorization).toBe('Bearer sk-test-key')
    expect(capturedBody.model).toBe('gpt-4o')
    expect(capturedBody.xmcl).toBeUndefined()
  })

  test('switches a custom Chat Completions URL to Responses and reads streamed tool arguments', async () => {
    const args = { version: '1.2.3', changelog: 'Updated' }
    const result = await executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom', endpoint: 'https://proxy.test/openai/v1/chat/completions/',
        model: 'gpt-4.1', api: 'openai-responses', apiKey: 'test-key',
      }),
      fetch: async (input, init) => {
        expect(String(input)).toBe('https://proxy.test/openai/v1/responses')
        const body = JSON.parse(String(init?.body))
        expect(body.input).toEqual([{ role: 'user', content: createBaseOptions().userPrompt }])
        expect(body.messages).toBeUndefined()
        expect(body.tools[0]).toMatchObject({ type: 'function', name: 'propose_modpack_release', strict: false })
        return createSseResponse([
          { type: 'response.output_item.added', item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'propose_modpack_release' } },
          { type: 'response.function_call_arguments.done', item_id: 'fc_1', arguments: JSON.stringify(args) },
          { type: 'response.completed', response: {} },
        ].map(event => `data: ${JSON.stringify(event)}\n\n`))
      },
    })
    expect(result).toEqual(args)
  })

  test('custom mode with Anthropic endpoint normalizes baseUrl and selects anthropic-messages', async () => {
    let capturedUrl = ''
    let capturedHeaders: Record<string, string> = {}
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      return createAnthropicToolCallResponse()
    }) as unknown as typeof globalThis.fetch

    const result = await executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'https://api.anthropic.com/v1/messages',
        model: 'claude-sonnet-4-5',
        api: 'anthropic-messages',
        apiKey: 'sk-ant-test',
      }),
      fetch: fetchMock,
    })

    expect(result).toEqual({ version: '1.2.3', changelog: '- Fixed bugs' })
    expect(capturedUrl).toBe('https://api.anthropic.com/v1/messages')
    expect(capturedHeaders['x-api-key']).toBe('sk-ant-test')
    expect(capturedHeaders['anthropic-version']).toBe('2023-06-01')
  })

  test('custom mode with local endpoint without apiKey uses "local" placeholder key', async () => {
    let capturedHeaders: Record<string, string> = {}
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      return createOpenAIToolCallResponse()
    }) as unknown as typeof globalThis.fetch

    await executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'http://localhost:11434/v1',
        model: 'qwen2.5-coder',
        api: 'openai-completions',
        apiKey: '',
      }),
      fetch: fetchMock,
    })

    expect(capturedHeaders.authorization).toBe('Bearer local')
  })

  test('throws AbortError when signal is aborted', async () => {
    const controller = new AbortController()
    const fetchMock = vi.fn(async () => {
      controller.abort()
      const err = new Error('Aborted')
      err.name = 'AbortError'
      throw err
    }) as unknown as typeof globalThis.fetch

    await expect(executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'http://localhost:11434/v1',
        model: 'qwen2.5-coder',
        api: 'openai-completions',
        apiKey: '',
      }),
      fetch: fetchMock,
      signal: controller.signal,
    })).rejects.toMatchObject({ name: 'AbortError' })
  })

  test('throws descriptive error when AI does not call the expected tool', async () => {
    const fetchMock = vi.fn(async () => createSseResponse([
      `data: ${JSON.stringify({
        choices: [{ delta: { content: 'Here is your changelog.' }, finish_reason: 'stop' }],
      })}\n\n`,
      'data: [DONE]\n\n',
    ])) as unknown as typeof globalThis.fetch

    await expect(executeOneShotToolCall(createBaseOptions(), {
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'http://localhost:11434/v1',
        model: 'qwen2.5-coder',
        api: 'openai-completions',
        apiKey: '',
      }),
      fetch: fetchMock,
    })).rejects.toThrow('The AI did not call propose_modpack_release.')
  })
})
