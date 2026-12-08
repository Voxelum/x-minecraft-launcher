import type { LlmAssistantMessage, LlmModelConfig, LlmRequestContext, LlmStreamOptions } from '@xmcl/runtime-api'
import { describe, expect, it, vi } from 'vitest'
import { runAgentLoop, type AgentLoopEvent, type AgentTool } from './loop'

const testModel: LlmModelConfig = {
  id: 'test-model',
  api: 'openai-completions',
  provider: 'test',
  baseUrl: 'https://example.test/v1',
}

function makeAssistantMessage(
  content: LlmAssistantMessage['content'],
  stopReason: LlmAssistantMessage['stopReason'] = 'stop',
  errorMessage?: string,
): LlmAssistantMessage {
  return {
    role: 'assistant',
    content,
    api: testModel.api,
    provider: testModel.provider,
    model: testModel.id,
    usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15 },
    stopReason,
    errorMessage,
    timestamp: Date.now(),
  }
}

describe('runAgentLoop', () => {
  it('runs a multi-turn tool call loop and emits events in order', async () => {
    const events: AgentLoopEvent[] = []
    let turn = 0
    const streamFn = vi.fn(async (_model: LlmModelConfig, context: LlmRequestContext, options?: LlmStreamOptions) => {
      turn++
      if (turn === 1) {
        const partial = makeAssistantMessage([{ type: 'text', text: 'Checking...' }], 'toolUse')
        options?.onUpdate?.(partial)
        return makeAssistantMessage(
          [
            { type: 'text', text: 'Checking...' },
            { type: 'toolCall', id: 'call_1', name: 'echo', arguments: { value: 'hello' } },
          ],
          'toolUse',
        )
      }
      expect(context.messages.some(m => m.role === 'toolResult' && m.toolCallId === 'call_1')).toBe(true)
      return makeAssistantMessage([{ type: 'text', text: 'Done: hello' }], 'stop')
    })

    const echoTool: AgentTool<{ value: string }> = {
      name: 'echo',
      description: 'Echo value',
      parameters: { type: 'object', properties: { value: { type: 'string' } } },
      execute: async (_id, args) => ({ content: [{ type: 'text', text: `echo:${args.value}` }] }),
    }

    const result = await runAgentLoop({
      model: testModel,
      systemPrompt: 'Be helpful.',
      prompt: 'Say hello',
      tools: [echoTool],
      streamFn,
      onEvent: (event) => { events.push(event) },
    })

    expect(streamFn).toHaveBeenCalledTimes(2)
    expect(result.lastAssistantMessage?.content).toEqual([{ type: 'text', text: 'Done: hello' }])
    expect(result.messages.map(m => m.role)).toEqual(['user', 'assistant', 'toolResult', 'assistant'])
    expect(events.map(e => e.type)).toEqual([
      'message_start',
      'message_end',
      'message_start',
      'message_update',
      'message_end',
      'tool_execution_start',
      'tool_execution_end',
      'message_start',
      'message_end',
      'message_start',
      'message_end',
    ])
  })

  it('executes parallel tools concurrently and sequential tools in order', async () => {
    const timeline: string[] = []
    let turn = 0
    const streamFn = vi.fn(async () => {
      turn++
      if (turn === 1) {
        return makeAssistantMessage(
          [
            { type: 'toolCall', id: 'p1', name: 'read_fast', arguments: { id: '1' } },
            { type: 'toolCall', id: 'p2', name: 'read_fast', arguments: { id: '2' } },
            { type: 'toolCall', id: 's1', name: 'write_seq', arguments: { id: '3' } },
          ],
          'toolUse',
        )
      }
      return makeAssistantMessage([{ type: 'text', text: 'all done' }], 'stop')
    })

    const readTool: AgentTool<{ id: string }> = {
      name: 'read_fast',
      description: 'Read',
      parameters: { type: 'object' },
      executionMode: 'parallel',
      execute: async (_id, args) => {
        timeline.push(`start:p${args.id}`)
        await new Promise(resolve => setTimeout(resolve, 20))
        timeline.push(`end:p${args.id}`)
        return { content: [{ type: 'text', text: `p${args.id}` }] }
      },
    }

    const writeTool: AgentTool<{ id: string }> = {
      name: 'write_seq',
      description: 'Write',
      parameters: { type: 'object' },
      executionMode: 'sequential',
      execute: async (_id, args) => {
        timeline.push(`start:s${args.id}`)
        timeline.push(`end:s${args.id}`)
        return { content: [{ type: 'text', text: `s${args.id}` }] }
      },
    }

    await runAgentLoop({
      model: testModel,
      prompt: 'run tools',
      tools: [readTool, writeTool],
      streamFn,
    })

    // Both parallel tools should start before either finishes, and sequential tool runs after both end.
    expect(timeline.slice(0, 2)).toEqual(['start:p1', 'start:p2'])
    expect(timeline.indexOf('start:s3')).toBeGreaterThan(timeline.indexOf('end:p1'))
    expect(timeline.indexOf('start:s3')).toBeGreaterThan(timeline.indexOf('end:p2'))
  })

  it('supports beforeToolCall blocking and afterToolCall transformation', async () => {
    let turn = 0
    const streamFn = vi.fn(async () => {
      turn++
      if (turn === 1) {
        return makeAssistantMessage(
          [
            { type: 'toolCall', id: 'c1', name: 'blocked_tool', arguments: {} },
            { type: 'toolCall', id: 'c2', name: 'ok_tool', arguments: {} },
          ],
          'toolUse',
        )
      }
      return makeAssistantMessage([{ type: 'text', text: 'finished' }], 'stop')
    })

    const blockedExec = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'should not run' }] }))
    const okExec = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'raw' }] }))

    const result = await runAgentLoop({
      model: testModel,
      prompt: 'test hooks',
      tools: [
        { name: 'blocked_tool', description: 'b', parameters: {}, execute: blockedExec },
        { name: 'ok_tool', description: 'o', parameters: {}, execute: okExec },
      ],
      streamFn,
      beforeToolCall: ({ toolCall }) => {
        if (toolCall.name === 'blocked_tool') {
          return { block: true, reason: 'Blocked by policy' }
        }
      },
      afterToolCall: ({ toolCall }) => {
        if (toolCall.name === 'ok_tool') {
          return { content: [{ type: 'text', text: 'transformed' }], isError: true }
        }
      },
    })

    expect(blockedExec).not.toHaveBeenCalled()
    expect(okExec).toHaveBeenCalledTimes(1)
    const toolResults = result.messages.filter(m => m.role === 'toolResult')
    expect(toolResults).toHaveLength(2)
    expect(toolResults[0]).toMatchObject({
      toolCallId: 'c1',
      isError: true,
      content: [{ type: 'text', text: 'Blocked by policy' }],
    })
    expect(toolResults[1]).toMatchObject({
      toolCallId: 'c2',
      isError: true,
      content: [{ type: 'text', text: 'transformed' }],
    })
  })

  it('stops on assistant error and catches tool execution errors', async () => {
    let turn = 0
    const streamFn = vi.fn(async () => {
      turn++
      if (turn === 1) {
        return makeAssistantMessage(
          [{ type: 'toolCall', id: 'c1', name: 'boom', arguments: {} }],
          'toolUse',
        )
      }
      return makeAssistantMessage([], 'error', 'upstream 500')
    })

    const result = await runAgentLoop({
      model: testModel,
      prompt: 'trigger error',
      tools: [
        {
          name: 'boom',
          description: 'throws',
          parameters: {},
          execute: async () => { throw new Error('kaboom') },
        },
      ],
      streamFn,
    })

    const toolResult = result.messages.find(m => m.role === 'toolResult')
    expect(toolResult).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'kaboom' }],
    })
    expect(result.lastAssistantMessage?.stopReason).toBe('error')
    expect(result.lastAssistantMessage?.errorMessage).toBe('upstream 500')
  })

  it('stops immediately when signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const streamFn = vi.fn()

    const result = await runAgentLoop({
      model: testModel,
      prompt: 'aborted',
      signal: controller.signal,
      streamFn,
    })

    expect(streamFn).not.toHaveBeenCalled()
    expect(result.lastAssistantMessage).toBeUndefined()
  })
})
