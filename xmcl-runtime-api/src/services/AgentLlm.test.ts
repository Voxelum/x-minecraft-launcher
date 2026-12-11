import { describe, expect, test, vi } from 'vitest'
import {
  parseSseStream,
  streamLlmCompletion,
  type LlmAssistantMessage,
  type LlmModelConfig,
  type LlmRequestContext,
  type LlmResponseMeta,
} from './AgentLlm'

function createSseResponse(
  chunks: string[],
  init: { status?: number; headers?: Record<string, string> } = {},
): Response {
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
    status: init.status ?? 200,
    headers: {
      'content-type': 'text/event-stream',
      ...init.headers,
    },
  })
}

describe('parseSseStream', () => {
  test('handles CRLF, chunk boundaries, multi-line data, and [DONE]', async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('event: custom\r\ndata: line1\r\n'))
        controller.enqueue(encoder.encode('data: line2\r\n\r\ndata: second'))
        controller.enqueue(encoder.encode('\n\ndata: [DONE]\n\ndata: ignored\n\n'))
        controller.close()
      },
    })

    const events: Array<{ event?: string; data: string }> = []
    await parseSseStream(stream, event => events.push(event))

    expect(events).toEqual([
      { event: 'custom', data: 'line1\nline2' },
      { event: undefined, data: 'second' },
    ])
  })
})

describe('streamLlmCompletion', () => {
  test('openai-completions streams reasoning_content, content, chunked tool_calls, trailing usage, onResponse and onPayload', async () => {
    const sseChunks = [
      `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'Thinking...' }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello ' }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'world!' }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({
        choices: [{
          delta: {
            tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'search_mods', arguments: '{"query":' } }],
          },
          finish_reason: null,
        }],
      })}\n\n`,
      `data: ${JSON.stringify({
        choices: [{
          delta: {
            tool_calls: [{ index: 0, function: { arguments: '"sodium"}' } }],
          },
          finish_reason: 'tool_calls',
        }],
      })}\n\n`,
      `data: ${JSON.stringify({
        choices: [],
        usage: {
          prompt_tokens: 120,
          completion_tokens: 30,
          prompt_tokens_details: { cached_tokens: 40 },
        },
      })}\n\n`,
      'data: [DONE]\n\n',
    ]

    let capturedUrl = ''
    let capturedBody: Record<string, unknown> = {}
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedBody = JSON.parse(String(init?.body ?? '{}'))
      return createSseResponse(sseChunks, {
        headers: {
          'X-XMCL-AI-Provider': 'deepseek',
          'X-XMCL-AI-Model': 'deepseek-chat',
        },
      })
    }) as unknown as typeof globalThis.fetch

    const updates: LlmAssistantMessage[] = []
    let responseMeta: LlmResponseMeta | undefined

    const model: LlmModelConfig = {
      id: 'xmcl-agent',
      api: 'openai-completions',
      provider: 'xmcl',
      baseUrl: 'https://ai.xmcl.app/v1',
      headers: { Authorization: 'DPoP token-123' },
    }
    const context: LlmRequestContext = {
      systemPrompt: 'System prompt to strip',
      messages: [{ role: 'user', content: 'Find sodium', timestamp: 1 }],
      tools: [{
        name: 'search_mods',
        description: 'Search mods',
        parameters: { type: 'object', properties: { query: { type: 'string' } } },
      }],
    }

    const result = await streamLlmCompletion(model, context, {
      fetch: fetchMock,
      onPayload: (payload) => {
        const messages = Array.isArray(payload.messages)
          ? payload.messages.filter((m: any) => m.role !== 'system')
          : payload.messages
        return { ...payload, messages, xmcl: { promptVersion: 1, agentType: 'chat' } }
      },
      onResponse: (meta) => {
        responseMeta = meta
      },
      onUpdate: partial => updates.push(partial),
    })

    expect(capturedUrl).toBe('https://ai.xmcl.app/v1/chat/completions')
    expect(capturedBody.xmcl).toEqual({ promptVersion: 1, agentType: 'chat' })
    expect(capturedBody.messages).toEqual([{ role: 'user', content: 'Find sodium' }])
    expect(responseMeta).toEqual({
      status: 200,
      headers: {
        'content-type': 'text/event-stream',
        'x-xmcl-ai-provider': 'deepseek',
        'x-xmcl-ai-model': 'deepseek-chat',
      },
    })
    expect(updates.length).toBeGreaterThanOrEqual(4)
    expect(result.stopReason).toBe('toolUse')
    expect(result.content).toEqual([
      { type: 'thinking', thinking: 'Thinking...' },
      { type: 'text', text: 'Hello world!' },
      { type: 'toolCall', id: 'call_1', name: 'search_mods', arguments: { query: 'sodium' } },
    ])
    expect(result.usage).toEqual({
      input: 80,
      output: 30,
      cacheRead: 40,
      cacheWrite: 0,
      totalTokens: 150,
    })
  })

  test('openai-completions falls back to non-SSE JSON response', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      choices: [{
        message: {
          content: 'Direct JSON reply',
          tool_calls: [{
            id: 'call_json',
            type: 'function',
            function: { name: 'ping', arguments: '{"ok":true}' },
          }],
        },
        finish_reason: 'tool_calls',
      }],
      usage: { prompt_tokens: 50, completion_tokens: 10 },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as unknown as typeof globalThis.fetch

    const result = await streamLlmCompletion(
      { id: 'gpt-4o', api: 'openai-completions', provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      { fetch: fetchMock, apiKey: 'sk-test' },
    )

    expect(result.stopReason).toBe('toolUse')
    expect(result.content).toEqual([
      { type: 'text', text: 'Direct JSON reply' },
      { type: 'toolCall', id: 'call_json', name: 'ping', arguments: { ok: true } },
    ])
    expect(result.usage).toEqual({
      input: 50,
      output: 10,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 60,
    })
  })

  test('openai-responses streams output_text.delta and function call', async () => {
    const sseChunks = [
      `event: response.reasoning_summary_text.delta\ndata: ${JSON.stringify({ type: 'response.reasoning_summary_text.delta', delta: 'Plan' })}\n\n`,
      `event: response.output_text.delta\ndata: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'Done!' })}\n\n`,
      `event: response.output_item.added\ndata: ${JSON.stringify({
        type: 'response.output_item.added',
        output_index: 1,
        item: { type: 'function_call', id: 'fc_1', call_id: 'call_resp_1', name: 'run_check', arguments: '' },
      })}\n\n`,
      `event: response.function_call_arguments.delta\ndata: ${JSON.stringify({
        type: 'response.function_call_arguments.delta',
        item_id: 'fc_1',
        delta: '{"target":"mc"}',
      })}\n\n`,
      `event: response.function_call_arguments.done\ndata: ${JSON.stringify({
        type: 'response.function_call_arguments.done',
        item_id: 'fc_1',
        arguments: '{"target":"mc"}',
      })}\n\n`,
      `event: response.completed\ndata: ${JSON.stringify({
        type: 'response.completed',
        response: { usage: { input_tokens: 100, output_tokens: 25, input_tokens_details: { cached_tokens: 20 } } },
      })}\n\n`,
    ]

    const fetchMock = vi.fn(async () => createSseResponse(sseChunks)) as unknown as typeof globalThis.fetch

    const result = await streamLlmCompletion(
      { id: 'gpt-4.1', api: 'openai-responses', provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
      { systemPrompt: 'Be concise', messages: [{ role: 'user', content: 'Check', timestamp: 1 }] },
      { fetch: fetchMock, apiKey: 'sk-resp' },
    )

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.openai.com/v1/responses',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(result.stopReason).toBe('toolUse')
    expect(result.content).toEqual([
      { type: 'thinking', thinking: 'Plan' },
      { type: 'text', text: 'Done!' },
      { type: 'toolCall', id: 'call_resp_1', name: 'run_check', arguments: { target: 'mc' } },
    ])
    expect(result.usage).toEqual({
      input: 80,
      output: 25,
      cacheRead: 20,
      cacheWrite: 0,
      totalTokens: 125,
    })
  })

  test('anthropic-messages streams thinking_delta, text_delta, input_json_delta and avoids /v1 duplication', async () => {
    const sseChunks = [
      `event: message_start\ndata: ${JSON.stringify({
        type: 'message_start',
        message: { usage: { input_tokens: 60, cache_read_input_tokens: 10, cache_creation_input_tokens: 5 } },
      })}\n\n`,
      `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Reasoning' } })}\n\n`,
      `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`,
      `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Answer' } })}\n\n`,
      `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 1 })}\n\n`,
      `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'edit_file', input: {} } })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"path":' } })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '"a.txt"}' } })}\n\n`,
      `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 2 })}\n\n`,
      `event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 40 } })}\n\n`,
    ]

    let capturedUrl = ''
    let capturedHeaders: Record<string, string> = {}
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      return createSseResponse(sseChunks)
    }) as unknown as typeof globalThis.fetch

    const result = await streamLlmCompletion(
      { id: 'claude-sonnet-4-5', api: 'anthropic-messages', provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1' },
      { systemPrompt: 'Sys', messages: [{ role: 'user', content: 'Edit', timestamp: 1 }] },
      { fetch: fetchMock, apiKey: 'sk-ant-1' },
    )

    expect(capturedUrl).toBe('https://api.anthropic.com/v1/messages')
    expect(capturedHeaders['x-api-key']).toBe('sk-ant-1')
    expect(capturedHeaders['anthropic-version']).toBe('2023-06-01')
    expect(result.stopReason).toBe('toolUse')
    expect(result.content).toEqual([
      { type: 'thinking', thinking: 'Reasoning' },
      { type: 'text', text: 'Answer' },
      { type: 'toolCall', id: 'toolu_1', name: 'edit_file', arguments: { path: 'a.txt' } },
    ])
    expect(result.usage).toEqual({
      input: 60,
      output: 40,
      cacheRead: 10,
      cacheWrite: 5,
      totalTokens: 115,
    })
  })

  test('google-generative-ai streams text, functionCall, and usageMetadata', async () => {
    const sseChunks = [
      `data: ${JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'Checking ' }] } }],
      })}\n\n`,
      `data: ${JSON.stringify({
        candidates: [{
          content: {
            parts: [{ functionCall: { name: 'list_mods', args: { loader: 'fabric' } } }],
          },
          finishReason: 'STOP',
        }],
        usageMetadata: {
          promptTokenCount: 70,
          candidatesTokenCount: 15,
          cachedContentTokenCount: 10,
          totalTokenCount: 85,
        },
      })}\n\n`,
    ]

    let capturedUrl = ''
    let capturedHeaders: Record<string, string> = {}
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      return createSseResponse(sseChunks)
    }) as unknown as typeof globalThis.fetch

    const result = await streamLlmCompletion(
      { id: 'gemini-2.5-flash', api: 'google-generative-ai', provider: 'google', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
      { messages: [{ role: 'user', content: 'List mods', timestamp: 1 }] },
      { fetch: fetchMock, apiKey: 'goog-key' },
    )

    expect(capturedUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse')
    expect(capturedHeaders['x-goog-api-key']).toBe('goog-key')
    expect(result.stopReason).toBe('toolUse')
    expect(result.content).toEqual([
      { type: 'text', text: 'Checking ' },
      { type: 'toolCall', id: 'call_1', name: 'list_mods', arguments: { loader: 'fabric' } },
    ])
    expect(result.usage).toEqual({
      input: 60,
      output: 15,
      cacheRead: 10,
      cacheWrite: 0,
      totalTokens: 85,
    })
  })

  test('returns error message and still invokes onResponse on non-2xx HTTP status', async () => {
    let responseMeta: LlmResponseMeta | undefined
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Rate limited' } }), {
      status: 429,
      headers: { 'Retry-After': '5' },
    })) as unknown as typeof globalThis.fetch

    const result = await streamLlmCompletion(
      { id: 'gpt-4o', api: 'openai-completions', provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      {
        fetch: fetchMock,
        onResponse: meta => { responseMeta = meta },
      },
    )

    expect(responseMeta).toEqual({
      status: 429,
      headers: { 'retry-after': '5', 'content-type': 'text/plain;charset=UTF-8' },
    })
    expect(result.stopReason).toBe('error')
    expect(result.errorMessage).toBe('HTTP 429: Rate limited')
  })

  test('returns aborted when AbortSignal is aborted', async () => {
    const controller = new AbortController()
    controller.abort()

    const fetchMock = vi.fn() as unknown as typeof globalThis.fetch
    const result = await streamLlmCompletion(
      { id: 'gpt-4o', api: 'openai-completions', provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      { fetch: fetchMock, signal: controller.signal },
    )

    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.stopReason).toBe('aborted')
  })

  test('anthropic-messages captures signature_delta, replays signed thinking, skips unsigned thinking and empty assistant, and merges consecutive user messages', async () => {
    const sseChunks = [
      `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 10 } } })}\n\n`,
      `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Step 1' } })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig_' } })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'abc123' } })}\n\n`,
      `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`,
      `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: 'Done' } })}\n\n`,
      `event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } })}\n\n`,
    ]

    let capturedBody: Record<string, unknown> = {}
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'))
      return createSseResponse(sseChunks)
    }) as unknown as typeof globalThis.fetch

    const model: LlmModelConfig = {
      id: 'claude-sonnet-4-20250514',
      api: 'anthropic-messages',
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
    }

    const first = await streamLlmCompletion(
      model,
      {
        messages: [
          { role: 'user', content: 'first', timestamp: 1 },
          { role: 'user', content: 'second', timestamp: 2 },
          {
            role: 'assistant',
            content: [
              { type: 'thinking', thinking: 'unsigned thought' },
            ],
            api: 'anthropic-messages',
            provider: 'anthropic',
            model: model.id,
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
            stopReason: 'stop',
            timestamp: 3,
          },
          {
            role: 'assistant',
            content: [
              { type: 'thinking', thinking: 'signed thought', signature: 'sig_prev' },
              { type: 'toolCall', id: 'toolu_1', name: 'list_mods', arguments: {} },
            ],
            api: 'anthropic-messages',
            provider: 'anthropic',
            model: model.id,
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
            stopReason: 'toolUse',
            timestamp: 4,
          },
          {
            role: 'toolResult',
            toolCallId: 'toolu_1',
            toolName: 'list_mods',
            content: [{ type: 'text', text: '[]' }],
            isError: false,
            timestamp: 5,
          },
          { role: 'user', content: 'follow up', timestamp: 6 },
        ],
      },
      { fetch: fetchMock, apiKey: 'ant-key' },
    )

    expect(first.content).toEqual([
      { type: 'thinking', thinking: 'Step 1', signature: 'sig_abc123' },
      { type: 'text', text: 'Done' },
    ])
    expect(capturedBody.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'first' },
          { type: 'text', text: 'second' },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'signed thought', signature: 'sig_prev' },
          { type: 'tool_use', id: 'toolu_1', name: 'list_mods', input: {} },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_1', content: '[]' },
          { type: 'text', text: 'follow up' },
        ],
      },
    ])
  })

  test('handles in-band HTTP 200 SSE error chunks across OpenAI Completions, Anthropic Messages, and OpenAI Responses', async () => {
    const completionsFetch = vi.fn(async () => createSseResponse([
      `data: ${JSON.stringify({ error: { message: 'Overloaded completions' } })}\n\n`,
    ])) as unknown as typeof globalThis.fetch
    const completionsResult = await streamLlmCompletion(
      { id: 'gpt-4o', api: 'openai-completions', provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      { fetch: completionsFetch },
    )
    expect(completionsResult.stopReason).toBe('error')
    expect(completionsResult.errorMessage).toBe('Overloaded completions')

    const anthropicFetch = vi.fn(async () => createSseResponse([
      `event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded anthropic' } })}\n\n`,
    ])) as unknown as typeof globalThis.fetch
    const anthropicResult = await streamLlmCompletion(
      { id: 'claude-sonnet-4-20250514', api: 'anthropic-messages', provider: 'anthropic', baseUrl: 'https://api.anthropic.com' },
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      { fetch: anthropicFetch },
    )
    expect(anthropicResult.stopReason).toBe('error')
    expect(anthropicResult.errorMessage).toBe('Overloaded anthropic')

    const responsesFetch = vi.fn(async () => createSseResponse([
      `event: response.failed\ndata: ${JSON.stringify({ type: 'response.failed', response: { error: { message: 'Responses failed' } } })}\n\n`,
    ])) as unknown as typeof globalThis.fetch
    const responsesResult = await streamLlmCompletion(
      { id: 'gpt-5', api: 'openai-responses', provider: 'openai', baseUrl: 'https://api.openai.com/v1' },
      { messages: [{ role: 'user', content: 'hi', timestamp: 1 }] },
      { fetch: responsesFetch },
    )
    expect(responsesResult.stopReason).toBe('error')
    expect(responsesResult.errorMessage).toBe('Responses failed')
  })

  test('serializes multimodal image parts in toolResult messages across all 4 provider APIs', async () => {
    const context: LlmRequestContext = {
      messages: [
        { role: 'user', content: 'render sword', timestamp: 1 },
        {
          role: 'assistant',
          content: [{ type: 'toolCall', id: 'call_img', name: 'model_render', arguments: { id: 'sword' } }],
          api: 'openai-completions',
          provider: 'test',
          model: 'test',
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
          stopReason: 'toolUse',
          timestamp: 2,
        },
        {
          role: 'toolResult',
          toolCallId: 'call_img',
          toolName: 'model_render',
          content: [
            { type: 'text', text: '{"ok":true}' },
            { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' },
          ],
          isError: false,
          timestamp: 3,
        },
      ],
    }

    const capturePayload = async (api: LlmModelConfig['api'], sse: string[]) => {
      let body: Record<string, unknown> = {}
      const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        body = JSON.parse(String(init?.body ?? '{}'))
        return createSseResponse(sse)
      }) as unknown as typeof globalThis.fetch
      await streamLlmCompletion(
        { id: 'test-model', api, provider: 'test', baseUrl: 'https://example.com/v1' },
        context,
        { fetch: fetchMock, apiKey: 'k' },
      )
      return body
    }

    // 1. OpenAI Completions: emits tool message + synthetic user image_url message
    const oaiComp = await capturePayload('openai-completions', ['data: [DONE]\n\n'])
    const oaiMsgs = oaiComp.messages as Array<Record<string, unknown>>
    expect(oaiMsgs[2]).toMatchObject({ role: 'tool', tool_call_id: 'call_img', content: '{"ok":true}' })
    expect(oaiMsgs[3]).toMatchObject({
      role: 'user',
      content: [
        { type: 'text', text: '[Visual output from tool "model_render" (call_img)]' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' } },
      ],
    })

    // 2. OpenAI Responses: emits array output with input_text + input_image
    const oaiResp = await capturePayload('openai-responses', ['event: response.completed\ndata: {"type":"response.completed","response":{}}\n\n'])
    const respInput = oaiResp.input as Array<Record<string, unknown>>
    expect(respInput[2]).toEqual({
      type: 'function_call_output',
      call_id: 'call_img',
      output: [
        { type: 'input_text', text: '{"ok":true}' },
        { type: 'input_image', image_url: 'data:image/png;base64,iVBORw0KGgo=' },
      ],
    })

    // 3. Anthropic Messages: native tool_result content array with text + base64 image block
    const ant = await capturePayload('anthropic-messages', ['event: message_stop\ndata: {"type":"message_stop"}\n\n'])
    const antMsgs = ant.messages as Array<Record<string, unknown>>
    expect(antMsgs[2]).toEqual({
      role: 'user',
      content: [{
        type: 'tool_result',
        tool_use_id: 'call_img',
        content: [
          { type: 'text', text: '{"ok":true}' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } },
        ],
      }],
    })

    // 4. Google Generative AI: functionResponse + inlineData part
    const goog = await capturePayload('google-generative-ai', ['data: {"candidates":[]}\n\n'])
    const googContents = goog.contents as Array<Record<string, unknown>>
    expect(googContents[2]).toEqual({
      role: 'user',
      parts: [
        { functionResponse: { name: 'model_render', response: { result: '{"ok":true}' } } },
        { inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } },
      ],
    })
  })

  test('openai-completions keeps parallel tool results contiguous before flushing combined visual user message', async () => {
    let capturedBody: Record<string, unknown> = {}
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'))
      return createSseResponse(['data: [DONE]\n\n'])
    }) as unknown as typeof globalThis.fetch

    await streamLlmCompletion(
      { id: 'xmcl-agent', api: 'openai-completions', provider: 'xmcl', baseUrl: 'https://ai.xmcl.app/v1' },
      {
        messages: [
          { role: 'user', content: 'render both', timestamp: 1 },
          {
            role: 'assistant',
            content: [
              { type: 'toolCall', id: 'call_1', name: 'invoke_tool', arguments: { name: 'model_render' } },
              { type: 'toolCall', id: 'call_2', name: 'invoke_tool', arguments: { name: 'blueprint_render' } },
            ],
            api: 'openai-completions',
            provider: 'xmcl',
            model: 'xmcl-agent',
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
            stopReason: 'toolUse',
            timestamp: 2,
          },
          {
            role: 'toolResult',
            toolCallId: 'call_1',
            toolName: 'invoke_tool',
            content: [
              { type: 'text', text: '{"ok":true,"id":"m1"}' },
              { type: 'image', mimeType: 'image/png', data: 'AAA=' },
            ],
            isError: false,
            timestamp: 3,
          },
          {
            role: 'toolResult',
            toolCallId: 'call_2',
            toolName: 'invoke_tool',
            content: [
              { type: 'text', text: '{"ok":true,"id":"bp1"}' },
              { type: 'image', mimeType: 'image/png', data: 'BBB=' },
            ],
            isError: false,
            timestamp: 4,
          },
        ],
      },
      { fetch: fetchMock },
    )

    const msgs = capturedBody.messages as Array<Record<string, unknown>>
    expect(msgs.map(m => m.role)).toEqual(['user', 'assistant', 'tool', 'tool', 'user'])
    expect(msgs[2]).toMatchObject({ role: 'tool', tool_call_id: 'call_1' })
    expect(msgs[3]).toMatchObject({ role: 'tool', tool_call_id: 'call_2' })
    expect(msgs[4]).toMatchObject({
      role: 'user',
      content: [
        { type: 'text', text: '[Visual output from tool "invoke_tool" (call_1)]' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA=' } },
        { type: 'text', text: '[Visual output from tool "invoke_tool" (call_2)]' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,BBB=' } },
      ],
    })
  })
})
