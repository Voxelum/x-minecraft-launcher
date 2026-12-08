import {
  AgentServiceKey,
  type AgentId,
} from '@xmcl/runtime-api'
import type { Tool } from '@earendil-works/pi-ai'
import { useService } from '../service'
import { buildAgentSystemPrompt, type AgentPromptSessionContext, type XmclBuiltInAgentContext } from './prompt'
import { createAgentId } from './protocol'
import type { useAgentSettings } from './settings'

export interface OneShotToolCallOptions {
  agentId: AgentId
  role: Parameters<typeof buildAgentSystemPrompt>[0]['role']
  locale?: string
  sessionContext?: AgentPromptSessionContext
  tool: Tool
  userPrompt: string
  settings: ReturnType<typeof useAgentSettings>
  signal?: AbortSignal
}

/**
 * Execute a single stateless LLM completion that must invoke `tool`, without
 * creating a full `useLocalAgent` session, persisting conversation history, or
 * running compaction.
 */
export async function runOneShotToolCall<TArgs extends Record<string, unknown> = Record<string, unknown>>(
  options: OneShotToolCallOptions,
): Promise<TArgs> {
  const { settings, signal, tool } = options
  signal?.throwIfAborted()
  await settings.ready
  await settings.flush()
  signal?.throwIfAborted()
  if (!settings.configured.value) {
    throw new Error('Agent: provider is not configured')
  }

  const locale = options.locale ?? 'en'
  const isBuiltin = settings.mode.value === 'builtin'
  const systemPrompt = buildAgentSystemPrompt({
    role: options.role,
    locale,
    tools: [{ name: tool.name }],
    readonly: false,
    sessionContext: options.sessionContext,
  })
  const builtInContext: XmclBuiltInAgentContext | undefined = isBuiltin
    ? {
        promptVersion: 1,
        agentType: options.agentId,
        locale,
        sessionContext: options.sessionContext,
      }
    : undefined

  const agentService = useService(AgentServiceKey)
  const runId = createAgentId()
  const onAbort = () => {
    void agentService.abortOneShotToolCall(runId).catch(() => undefined)
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    return await agentService.runOneShotToolCall<TArgs>({
      agentId: options.agentId,
      systemPrompt,
      userPrompt: options.userPrompt,
      tool: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters as unknown as Record<string, unknown>,
      },
      builtInContext: builtInContext as unknown as Record<string, unknown> | undefined,
      runId,
    })
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}
