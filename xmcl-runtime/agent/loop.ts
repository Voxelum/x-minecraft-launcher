import {
  streamLlmCompletion,
  type LlmAssistantMessage,
  type LlmMessage,
  type LlmModelConfig,
  type LlmStreamOptions,
  type LlmToolCallPart,
  type LlmToolDefinition,
  type LlmToolResultContentPart,
  type LlmToolResultMessage,
  type LlmUserMessage,
} from '@xmcl/runtime-api'

export interface AgentToolResult<TDetails = unknown> {
  content: LlmToolResultContentPart[]
  details?: TDetails
  /** Optional UI presentation preserved across spill/compaction and attached to the persisted AgentMessage. */
  presentation?: unknown
}

export interface AgentTool<TArgs = any, TDetails = unknown> {
  name: string
  label?: string
  description: string
  parameters: Record<string, unknown>
  executionMode?: 'parallel' | 'sequential'
  execute: (
    toolCallId: string,
    args: TArgs,
    signal?: AbortSignal,
    onUpdate?: (partial: AgentToolResult<TDetails>) => void,
  ) => Promise<AgentToolResult<TDetails>>
}

export interface BeforeToolCallContext {
  assistantMessage: LlmAssistantMessage
  toolCall: LlmToolCallPart
  args: Record<string, unknown>
}

export interface BeforeToolCallResult {
  block?: boolean
  reason?: string
}

export interface AfterToolCallContext {
  assistantMessage: LlmAssistantMessage
  toolCall: LlmToolCallPart
  args: Record<string, unknown>
  result: AgentToolResult
  isError: boolean
}

export interface AfterToolCallResult {
  content?: LlmToolResultContentPart[]
  isError?: boolean
}

export type AgentLoopEvent =
  | { type: 'message_start'; message: LlmMessage }
  | { type: 'message_update'; message: LlmAssistantMessage }
  | { type: 'message_end'; message: LlmMessage }
  | { type: 'tool_execution_start'; toolCallId: string; toolName: string; args: Record<string, unknown> }
  | { type: 'tool_execution_end'; toolCallId: string; toolName: string; result: AgentToolResult; isError: boolean }

export interface RunAgentLoopOptions {
  model: LlmModelConfig
  systemPrompt?: string
  messages?: LlmMessage[]
  prompt: string | LlmUserMessage['content']
  tools?: AgentTool[]
  toolExecution?: 'parallel' | 'sequential'
  maxTurns?: number
  signal?: AbortSignal
  streamOptions?: Omit<LlmStreamOptions, 'signal' | 'onUpdate'>
  streamFn?: typeof streamLlmCompletion
  beforeToolCall?: (context: BeforeToolCallContext) => Promise<BeforeToolCallResult | undefined> | BeforeToolCallResult | undefined
  afterToolCall?: (context: AfterToolCallContext) => Promise<AfterToolCallResult | undefined> | AfterToolCallResult | undefined
  drainSteeringMessages?: () => LlmMessage[]
  onEvent?: (event: AgentLoopEvent) => Promise<void> | void
}

export interface RunAgentLoopResult {
  messages: LlmMessage[]
  lastAssistantMessage?: LlmAssistantMessage
}

function createAssistantPlaceholder(model: LlmModelConfig): LlmAssistantMessage {
  return {
    role: 'assistant',
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 },
    stopReason: 'stop',
    timestamp: Date.now(),
  }
}

export async function runAgentLoop(options: RunAgentLoopOptions): Promise<RunAgentLoopResult> {
  const {
    model,
    systemPrompt,
    tools = [],
    toolExecution = 'parallel',
    maxTurns = 40,
    signal,
    streamOptions,
    streamFn = streamLlmCompletion,
    beforeToolCall,
    afterToolCall,
    drainSteeringMessages,
    onEvent,
  } = options

  const emit = async (event: AgentLoopEvent) => {
    await onEvent?.(event)
  }

  const messages: LlmMessage[] = [...(options.messages ?? [])]
  const toolMap = new Map<string, AgentTool>(tools.map(t => [t.name, t]))
  const toolDefs: LlmToolDefinition[] = tools.map(t => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }))

  const userMessage: LlmUserMessage = {
    role: 'user',
    content: options.prompt,
    timestamp: Date.now(),
  }
  messages.push(userMessage)
  await emit({ type: 'message_start', message: userMessage })
  await emit({ type: 'message_end', message: userMessage })

  let lastAssistantMessage: LlmAssistantMessage | undefined

  const executeSingleToolCall = async (
    assistantMessage: LlmAssistantMessage,
    toolCall: LlmToolCallPart,
  ): Promise<LlmToolResultMessage> => {
    const args = toolCall.arguments ?? {}
    await emit({
      type: 'tool_execution_start',
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      args,
    })

    let result: AgentToolResult
    let isError = false

    const beforeResult = beforeToolCall
      ? await beforeToolCall({ assistantMessage, toolCall, args })
      : undefined

    if (beforeResult?.block) {
      isError = true
      result = {
        content: [{ type: 'text', text: beforeResult.reason || `Tool "${toolCall.name}" was blocked.` }],
      }
    } else {
      const tool = toolMap.get(toolCall.name)
      if (!tool) {
        isError = true
        result = {
          content: [{ type: 'text', text: `Unknown tool: ${toolCall.name}` }],
        }
      } else {
        try {
          result = await tool.execute(toolCall.id, args, signal)
        } catch (error) {
          isError = true
          const message = error instanceof Error ? error.message : String(error)
          result = {
            content: [{ type: 'text', text: message }],
          }
        }
      }
    }

    if (afterToolCall) {
      const afterResult = await afterToolCall({
        assistantMessage,
        toolCall,
        args,
        result,
        isError,
      })
      if (afterResult) {
        if (afterResult.content !== undefined) {
          result = { ...result, content: afterResult.content }
        }
        if (afterResult.isError !== undefined) {
          isError = afterResult.isError
        }
      }
    }

    await emit({
      type: 'tool_execution_end',
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      result,
      isError,
    })

    return {
      role: 'toolResult',
      toolCallId: toolCall.id,
      toolName: toolCall.name,
      content: result.content,
      isError,
      ...(result.presentation !== undefined ? { presentation: result.presentation } : {}),
      timestamp: Date.now(),
    }
  }

  for (let turn = 0; turn < maxTurns; turn++) {
    if (signal?.aborted) break

    if (drainSteeringMessages) {
      const steering = drainSteeringMessages()
      for (const msg of steering) {
        messages.push(msg)
      }
    }

    const placeholder = createAssistantPlaceholder(model)
    await emit({ type: 'message_start', message: placeholder })

    let updateChain = Promise.resolve()
    const assistantMessage = await streamFn(
      model,
      {
        systemPrompt,
        messages,
        tools: toolDefs.length > 0 ? toolDefs : undefined,
      },
      {
        ...streamOptions,
        signal,
        onUpdate: (partial) => {
          updateChain = updateChain.then(() => emit({ type: 'message_update', message: partial }))
        },
      },
    )
    await updateChain

    messages.push(assistantMessage)
    lastAssistantMessage = assistantMessage
    await emit({ type: 'message_end', message: assistantMessage })

    if (assistantMessage.stopReason === 'error' || assistantMessage.stopReason === 'aborted') {
      break
    }

    const toolCalls = assistantMessage.content.filter(
      (part): part is LlmToolCallPart => part.type === 'toolCall',
    )
    if (toolCalls.length === 0) {
      // If a thinking model hit the output token limit before emitting any visible text or
      // tool calls, prompt it once to continue immediately with its next concrete tool call
      // instead of ending the turn with an empty bubble.
      const hasVisibleText = assistantMessage.content.some(
        part => part.type === 'text' && part.text.trim().length > 0,
      )
      if (assistantMessage.stopReason === 'length' && !hasVisibleText && turn + 1 < maxTurns) {
        messages.push({
          role: 'user',
          content: 'Your previous reasoning hit the output token limit before emitting a tool call or response. Keep reasoning brief and execute the next concrete tool call now (one project/step at a time).',
          timestamp: Date.now(),
        })
        continue
      }
      break
    }

    const canRunParallel = (call: LlmToolCallPart) => {
      if (toolExecution === 'sequential') return false
      const tool = toolMap.get(call.name)
      return tool?.executionMode === 'parallel'
    }

    let index = 0
    while (index < toolCalls.length) {
      if (signal?.aborted) break
      if (canRunParallel(toolCalls[index])) {
        const batch: LlmToolCallPart[] = []
        while (index < toolCalls.length && canRunParallel(toolCalls[index])) {
          batch.push(toolCalls[index++])
        }
        const results = await Promise.all(
          batch.map(call => executeSingleToolCall(assistantMessage, call)),
        )
        for (const toolResultMessage of results) {
          messages.push(toolResultMessage)
          await emit({ type: 'message_start', message: toolResultMessage })
          await emit({ type: 'message_end', message: toolResultMessage })
        }
      } else {
        const call = toolCalls[index++]
        const toolResultMessage = await executeSingleToolCall(assistantMessage, call)
        messages.push(toolResultMessage)
        await emit({ type: 'message_start', message: toolResultMessage })
        await emit({ type: 'message_end', message: toolResultMessage })
      }
    }
  }

  return {
    messages,
    lastAssistantMessage,
  }
}
