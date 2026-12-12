import {
  AGENT_MODEL_CONTEXT_WINDOW,
  AgentServiceKey,
  type AgentBubblePayload,
  type AgentConversationKey,
  type AgentId,
  type AgentMessage,
  type AgentRunEvent,
  type AgentRunStreamEvent,
  type BuiltinAgentUpstreamProvider,
} from '@xmcl/runtime-api'
import { computed, onScopeDispose, ref, shallowRef, type Ref } from 'vue'
import { useService } from '../service'
import { registerAgentRunning } from '../agentChat'
import { useAgentSettings } from './settings'

export interface AgentSendOptions {
  signal?: AbortSignal
  escalationId?: string
}

export interface LocalAgentSession {
  readonly available: Readonly<Ref<boolean>>
  readonly running: Ref<boolean>
  readonly runError: Ref<string>
  readonly messages: Ref<AgentMessage[]>
  readonly events: Ref<AgentRunEvent[]>
  readonly contextUsage: Readonly<Ref<AgentContextUsage>>
  readonly providerOverride: Ref<BuiltinAgentUpstreamProvider | undefined>
  load(scope?: string): Promise<void>
  replaceMessages(messages: AgentMessage[]): Promise<void>
  send(userInput: string, options?: AbortSignal | AgentSendOptions): Promise<void>
  reset(): Promise<void>
  abort(): void
}

export interface AgentContextUsage {
  usedTokens: number
  contextWindow: number
}

export interface LocalAgentOptions {
  agentId: AgentId
  getScope(): string
  /** Optional currently selected instance path (when conversation scope is global/personal). */
  getInstancePath?(): string | undefined
  getLocale(): string
  getUserId?(): string | undefined
  getProfileName?(): string | undefined
  getProfileId?(): string | undefined
  getDedicatedServiceId?(): string | undefined
  getServerTarget?(): 'local' | 'together' | 'remote' | undefined
  getPage?(): string | undefined
  onBubble?(bubble: AgentBubblePayload): void
}

export function useLocalAgent(options: LocalAgentOptions): LocalAgentSession {
  const service = useService(AgentServiceKey)
  const settings = useAgentSettings()
  const running = ref(false)
  registerAgentRunning(running)
  const runError = ref('')
  const messages = shallowRef<AgentMessage[]>([])
  const events = shallowRef<AgentRunEvent[]>([])
  const contextUsage = ref<AgentContextUsage>({ usedTokens: 0, contextWindow: AGENT_MODEL_CONTEXT_WINDOW })
  const providerOverride = ref<BuiltinAgentUpstreamProvider | undefined>(undefined)

  let currentScope = options.getScope()
  let activeRunId: string | undefined
  let streamingIndex = -1
  let streamingText = ''
  let loadVersion = 0
  let runCompletionResolve: (() => void) | undefined

  const key = (scope = currentScope): AgentConversationKey => ({ agentId: options.agentId, scope })

  function resolvePendingRun() {
    const resolve = runCompletionResolve
    runCompletionResolve = undefined
    resolve?.()
  }

  async function syncConversationFromMain(scope: string) {
    const version = loadVersion
    const conversation = await service.getConversation(key(scope)).catch(() => undefined)
    if (!conversation || version !== loadVersion || scope !== currentScope) return
    messages.value = conversation.messages
  }

  function onRunEvent(event: AgentRunStreamEvent) {
    if (event.key.agentId !== options.agentId || event.key.scope !== currentScope) return

    if (event.contextUsage) {
      contextUsage.value = {
        usedTokens: event.contextUsage.used,
        contextWindow: event.contextUsage.limit,
      }
    }

    if (event.type === 'bubble' && event.bubble) {
      options.onBubble?.(event.bubble)
      return
    }

    if (event.type === 'state') {
      if (event.state === 'running') {
        activeRunId = event.runId
        running.value = true
      } else if (event.state === 'completed' || event.state === 'failed' || event.state === 'aborted') {
        if (!activeRunId || activeRunId === event.runId) {
          activeRunId = undefined
          running.value = false
        }
      }
      return
    }

    if (event.type === 'message_delta') {
      streamingText += event.delta ?? ''
      const streamingMessage: AgentMessage = {
        role: 'assistant',
        content: streamingText,
      }
      if (streamingIndex < 0) {
        streamingIndex = messages.value.length
        messages.value = [...messages.value, streamingMessage]
      } else {
        const next = messages.value.slice()
        next[streamingIndex] = streamingMessage
        messages.value = next
      }
      const last = events.value[events.value.length - 1]
      if (last?.type === 'message_delta' && last.runId === event.runId) {
        const next = events.value.slice()
        next[next.length - 1] = { ...event, message: streamingMessage, delta: streamingText }
        events.value = next
      } else {
        events.value = [...events.value, { ...event, message: streamingMessage, delta: streamingText }]
      }
      return
    }

    if (event.type === 'message_end') {
      streamingText = ''
      const message = event.message
      if (message) {
        const isEmptyAssistant =
          message.role === 'assistant' &&
          !message.content &&
          !message.reasoningContent &&
          !(message.toolCalls && message.toolCalls.length > 0)
        if (isEmptyAssistant) {
          if (streamingIndex >= 0) {
            const next = messages.value.slice()
            next.splice(streamingIndex, 1)
            messages.value = next
            streamingIndex = -1
          }
          return
        }
        if (streamingIndex >= 0 && message.role === 'assistant') {
          const next = messages.value.slice()
          next[streamingIndex] = message
          messages.value = next
          streamingIndex = -1
        } else {
          messages.value = [...messages.value, message]
        }
      }
      events.value = [...events.value, event]
      return
    }

    if (event.type === 'tool_start' || event.type === 'tool_end') {
      events.value = [...events.value, event]
      return
    }

    if (event.type === 'error') {
      streamingIndex = -1
      streamingText = ''
      runError.value = event.error || 'Agent request failed'
      events.value = [...events.value, event]
      if (!activeRunId || activeRunId === event.runId) {
        activeRunId = undefined
        running.value = false
      }
      resolvePendingRun()
      void syncConversationFromMain(currentScope)
      return
    }

    if (event.type === 'complete') {
      streamingIndex = -1
      streamingText = ''
      events.value = [...events.value, event]
      if (!activeRunId || activeRunId === event.runId) {
        activeRunId = undefined
        running.value = false
      }
      resolvePendingRun()
      void syncConversationFromMain(currentScope)
    }
  }

  service.on('agent-run-event', onRunEvent)
  onScopeDispose(() => {
    service.removeListener('agent-run-event', onRunEvent)
    resolvePendingRun()
  })

  async function load(scope = options.getScope()) {
    const version = ++loadVersion
    const [conversation, runState] = await Promise.all([
      service.getConversation(key(scope)),
      service.getRunState(key(scope)).catch(() => ({ running: false, runId: undefined })),
    ])
    if (version !== loadVersion) return
    currentScope = scope
    streamingIndex = -1
    streamingText = ''
    events.value = []
    contextUsage.value = { usedTokens: 0, contextWindow: AGENT_MODEL_CONTEXT_WINDOW }
    runError.value = ''
    messages.value = conversation.messages
    running.value = runState.running
    activeRunId = runState.runId
  }

  async function send(input: string, signalOrOptions?: AbortSignal | AgentSendOptions) {
    const signal = signalOrOptions instanceof AbortSignal ? signalOrOptions : signalOrOptions?.signal
    const escalationId = signalOrOptions instanceof AbortSignal ? undefined : signalOrOptions?.escalationId
    signal?.throwIfAborted()
    await settings.ready
    await settings.flush()
    signal?.throwIfAborted()
    if (running.value) throw new Error('Agent: a request is already in flight')
    if (!settings.configured.value) throw new Error('Agent: provider is not configured')

    const scope = options.getScope()
    if (scope !== currentScope) await load(scope)

    streamingIndex = -1
    streamingText = ''
    events.value = []
    runError.value = ''
    running.value = true

    const completion = new Promise<void>((resolve) => {
      runCompletionResolve = resolve
    })

    const onExternalAbort = () => abort()
    signal?.addEventListener('abort', onExternalAbort, { once: true })

    try {
      const { runId } = await service.startRun({
        key: key(scope),
        input,
        locale: options.getLocale(),
        instancePath: options.getInstancePath?.(),
        page: options.getPage?.(),
        userId: options.getUserId?.(),
        profileName: options.getProfileName?.(),
        profileId: options.getProfileId?.(),
        dedicatedServiceId: options.getDedicatedServiceId?.(),
        serverTarget: options.getServerTarget?.(),
        upstreamProvider: settings.mode.value === 'builtin' ? providerOverride.value : undefined,
        ...(escalationId ? { escalationId } : {}),
      })
      activeRunId = runId
      await completion
    } catch (error) {
      running.value = false
      activeRunId = undefined
      resolvePendingRun()
      runError.value = error instanceof Error ? error.message : String(error)
      throw error
    } finally {
      signal?.removeEventListener('abort', onExternalAbort)
    }
  }

  async function reset() {
    abort()
    await service.startNewConversation(key())
    activeRunId = undefined
    streamingIndex = -1
    streamingText = ''
    messages.value = []
    events.value = []
    contextUsage.value = { usedTokens: 0, contextWindow: AGENT_MODEL_CONTEXT_WINDOW }
    runError.value = ''
    running.value = false
    resolvePendingRun()
  }

  async function replaceMessages(nextMessages: AgentMessage[]) {
    abort()
    await service.resetConversation(key())
    if (nextMessages.length) await service.appendConversationMessages(key(), nextMessages)
    activeRunId = undefined
    streamingIndex = -1
    streamingText = ''
    messages.value = nextMessages
    events.value = []
    contextUsage.value = { usedTokens: 0, contextWindow: AGENT_MODEL_CONTEXT_WINDOW }
    runError.value = ''
    running.value = false
    resolvePendingRun()
  }

  function abort() {
    const runId = activeRunId
    if (runId) {
      void service.abortRun(runId).catch(() => undefined)
    }
  }

  return {
    available: computed(() => settings.configured.value),
    running,
    runError,
    messages,
    events,
    contextUsage,
    providerOverride,
    load,
    replaceMessages,
    send,
    reset,
    abort,
  }
}
