import {
  AGENT_MODEL_CONTEXT_WINDOW,
  asInstanceId,
  PERSONAL_AGENT_SCOPE,
  streamLlmCompletion,
  type AgentBubblePayload,
  type AgentConversationKey,
  type AgentMessage,
  type AgentRunState,
  type AgentRunStatus,
  type AgentRunStreamEvent,
  type AgentRunTrace,
  type AgentStartRunRequest,
  type AgentToolPresentation,
  type AgentUiConfirmDecision,
  type AgentUiConfirmPayload,
  type LlmAssistantMessage,
  type LlmMessage,
} from '@xmcl/runtime-api'
import { randomUUID } from 'node:crypto'
import type { ControlDeps } from '../agentControl/registry'
import type { ResolvedAgentProvider } from './AgentService'
import type { AgentArtifactStore } from './artifacts'
import {
  AGENT_COMPACTION_SYSTEM_PROMPT,
  compactedMessages,
  contentText,
  estimateAgentContextTokens,
  fromLlmMessage,
  prepareAgentCompaction,
  toCompactionInput,
  toLlmMessage,
} from './compaction'
import { createMainAgentTools, type SubagentRunInput, type SubagentRunOutput } from './coreTools'
import type { AgentSkillStore } from './skills'
import type { AgentHistoryStore } from './history'
import { resolveLlmClientConfig, type ExecuteOneShotToolCallDeps } from './llmClient'
import { runAgentLoop } from './loop'
import {
  createAgentPassiveContextMessage,
  createAgentPassiveEventMessage,
  type AgentPassiveContext,
  type AgentPassiveEventBuffer,
} from './passiveEvents'
import {
  agentIdToPromptRole,
  buildAgentSystemPrompt,
  type AgentPromptSessionContext,
  type XmclBuiltInAgentContext,
} from './prompt'
import type { AgentXmclAuthorization, AgentXmclAuthorizationRequest } from './providerProtocol'
import type { AgentRendererBridge } from './rendererBridge'
import { createAgentToolFailureGuard, stringifyAgentToolEventResult } from './toolSupport'

export interface AgentRunManagerDeps {
  history: AgentHistoryStore
  artifacts: AgentArtifactStore
  skills: AgentSkillStore
  rendererBridge: AgentRendererBridge
  passiveEvents: AgentPassiveEventBuffer
  resolveProvider: () => Promise<ResolvedAgentProvider>
  resolveXmclAuth?: (request: AgentXmclAuthorizationRequest) => Promise<AgentXmclAuthorization | undefined>
  getBuiltinOrigin?: () => Promise<string | undefined>
  getControlDeps: () => Promise<ControlDeps>
  emitEvent: (event: AgentRunStreamEvent) => void
  reportTrace?: (trace: AgentRunTrace) => void
  fetch?: typeof globalThis.fetch
  streamFn?: typeof streamLlmCompletion
}

interface ActiveRun {
  runId: string
  key: AgentConversationKey
  controller: AbortController
  allowAll: boolean
}

function conversationKeyId(key: AgentConversationKey): string {
  return `${key.agentId}\0${key.scope}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function buildUserContent(input: string, images?: string[]): string | Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> {
  if (!images || images.length === 0) return input
  const parts: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> = []
  if (input) parts.push({ type: 'text', text: input })
  for (const dataUrl of images) {
    const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl)
    if (match) {
      parts.push({ type: 'image', mimeType: match[1]!, data: match[2]! })
    }
  }
  return parts.length > 0 ? parts : input
}

export class AgentRunManager {
  private readonly activeByKey = new Map<string, ActiveRun>()
  private readonly activeByRunId = new Map<string, ActiveRun>()

  constructor(private readonly deps: AgentRunManagerDeps) {}

  getRunState(key: AgentConversationKey): AgentRunStatus {
    const active = this.activeByKey.get(conversationKeyId(key))
    if (!active) return { running: false }
    return { running: true, runId: active.runId }
  }

  async abortRun(runId: string): Promise<void> {
    const active = this.activeByRunId.get(runId)
    if (active) {
      active.controller.abort()
    }
  }

  async startRun(request: AgentStartRunRequest): Promise<{ runId: string }> {
    const keyId = conversationKeyId(request.key)
    if (this.activeByKey.has(keyId)) {
      throw new Error(`An agent run is already active for ${request.key.agentId}:${request.key.scope}`)
    }

    const runId = randomUUID()
    const controller = new AbortController()
    const active: ActiveRun = {
      runId,
      key: request.key,
      controller,
      allowAll: false,
    }
    this.activeByKey.set(keyId, active)
    this.activeByRunId.set(runId, active)

    void this.executeRun(active, request).finally(() => {
      if (this.activeByKey.get(keyId) === active) this.activeByKey.delete(keyId)
      if (this.activeByRunId.get(runId) === active) this.activeByRunId.delete(runId)
    })

    return { runId }
  }

  private async executeRun(active: ActiveRun, request: AgentStartRunRequest): Promise<void> {
    const { runId, key, controller } = active
    const startedAt = Date.now()
    let seq = 0
    let lastContextTokens = 0
    let turnCount = 0
    let toolCallCount = 0
    let toolFailureCount = 0
    let inputTokens = 0
    let outputTokens = 0
    let cacheReadTokens = 0
    const toolCounts: Record<string, number> = {}
    const toolSuccesses: Record<string, number> = {}
    const toolFailures: Record<string, number> = {}

    const emit = (partial: Omit<AgentRunStreamEvent, 'runId' | 'seq' | 'key'>) => {
      seq += 1
      const used = lastContextTokens
      const limit = AGENT_MODEL_CONTEXT_WINDOW
      this.deps.emitEvent({
        ...partial,
        runId,
        seq,
        key,
        ...(used > 0 ? { contextUsage: { used, limit, ratio: Math.min(1, used / limit) } } : {}),
      })
    }

    let providerId = 'unconfigured'
    let modelId = ''
    let outcome: AgentRunState = 'completed'
    let stopReason = 'stop'

    try {
      emit({ type: 'state', state: 'running' })

      const [conversation, skills, controlDeps, builtinOrigin] = await Promise.all([
        this.deps.history.load(key),
        key.agentId === 'launcher' ? this.deps.skills.list().catch(() => []) : Promise.resolve([]),
        this.deps.getControlDeps(),
        this.deps.getBuiltinOrigin?.() ?? Promise.resolve(undefined),
      ])

      controller.signal.throwIfAborted()

      const storedContext = isRecord(conversation.context) ? conversation.context : {}
      const activeEscalationId = (
        typeof request.escalationId === 'string' && request.escalationId.trim()
          ? request.escalationId.trim()
          : typeof storedContext.escalationId === 'string' && storedContext.escalationId.trim()
            ? storedContext.escalationId.trim()
            : undefined
      )

      // Per-run confirmation wrapper: allow_all auto-approves non-high-risk actions only
      const confirm = async (payload: AgentUiConfirmPayload): Promise<AgentUiConfirmDecision> => {
        if (active.allowAll && payload.risk !== 'high') {
          return 'accept'
        }
        const decision = await this.deps.rendererBridge.confirm(payload, { signal: controller.signal })
        if (decision === 'allow_all' && payload.risk !== 'high') {
          active.allowAll = true
        }
        return decision
      }

      // Build session context
      let sessionContext: AgentPromptSessionContext
      let activeInstancePath: string | undefined
      let activeInstanceName: string | undefined
      let resolvedProfileName = request.profileName?.trim() || undefined
      let resolvedProfileId = request.profileId?.trim() || undefined
      const boundDedicatedServiceId = request.dedicatedServiceId?.trim() || undefined
      const activeServerTarget = request.serverTarget
      if (key.agentId === 'css') {
        sessionContext = { scope: 'global' }
      } else {
        const [instances, accounts] = await Promise.all([
          controlDeps.port.listInstances().catch(() => []),
          (!resolvedProfileName || !resolvedProfileId)
            ? (controlDeps.port.listAccounts?.().catch(() => []) ?? Promise.resolve([]))
            : Promise.resolve([]),
        ])
        if ((!resolvedProfileName || !resolvedProfileId) && accounts.length > 0) {
          const matchedAccount = (
            request.userId
              ? accounts.find(a => a.id === request.userId)
              : undefined
          ) ?? accounts.find(a => a.launchWillUse) ?? accounts[0]
          if (matchedAccount) {
            if (!resolvedProfileName && matchedAccount.profileName) {
              resolvedProfileName = matchedAccount.profileName
            }
            if (!resolvedProfileId && matchedAccount.profileId) {
              resolvedProfileId = matchedAccount.profileId
            }
          }
        }
        const requestedPath = request.instancePath
          || (key.scope !== PERSONAL_AGENT_SCOPE ? key.scope : undefined)
        const current = (requestedPath
          ? instances.find(i => i.id === asInstanceId(requestedPath))
          : undefined) ?? instances[0]
        activeInstancePath = current ? String(current.id) : (requestedPath ?? '')
        activeInstanceName = current?.name ?? (activeInstancePath || '(none)')
        sessionContext = {
          instancePath: activeInstancePath,
          instanceName: activeInstanceName,
          runtime: current
            ? {
                minecraft: current.minecraft,
                fabricLoader: current.fabricLoader,
                forge: current.forge,
                quiltLoader: current.quiltLoader,
                neoForged: current.neoForged,
              }
            : {},
          userId: request.userId,
          ...(resolvedProfileName ? { profileName: resolvedProfileName } : {}),
          ...(resolvedProfileId ? { profileId: resolvedProfileId } : {}),
          ...(boundDedicatedServiceId ? { dedicatedServiceId: boundDedicatedServiceId } : {}),
          ...(activeServerTarget ? { serverTarget: activeServerTarget } : {}),
          page: request.page ?? '/',
        }
      }

      const llmDeps: ExecuteOneShotToolCallDeps = {
        resolveProvider: this.deps.resolveProvider,
        resolveXmclAuth: this.deps.resolveXmclAuth,
        builtinOrigin,
        providerOverride: request.upstreamProvider,
        fetch: this.deps.fetch,
        signal: controller.signal,
      }

      const baseStreamFn = this.deps.streamFn ?? streamLlmCompletion
      let emittedBubbleInRun = false
      const emitBubble = (bubble: AgentBubblePayload) => {
        emittedBubbleInRun = true
        emit({ type: 'bubble', bubble })
      }

      const runSubagent = async (
        subInput: SubagentRunInput,
        subSignal?: AbortSignal,
      ): Promise<SubagentRunOutput> => {
        const childInstancePath = subInput.instancePath || activeInstancePath
        const instances = await controlDeps.port.listInstances().catch(() => [])
        const childInst = childInstancePath
          ? instances.find(i => i.id === asInstanceId(childInstancePath))
          : instances[0]
        const childDedicatedServiceId = childInstancePath === activeInstancePath
          ? boundDedicatedServiceId
          : undefined
        const childServerTarget = childInstancePath === activeInstancePath
          ? activeServerTarget
          : undefined
        const childSessionContext: AgentPromptSessionContext = {
          instancePath: childInst ? String(childInst.id) : (childInstancePath ?? ''),
          instanceName: childInst?.name ?? (childInstancePath || '(none)'),
          runtime: childInst
            ? {
                minecraft: childInst.minecraft,
                fabricLoader: childInst.fabricLoader,
                forge: childInst.forge,
                quiltLoader: childInst.quiltLoader,
                neoForged: childInst.neoForged,
              }
            : {},
          userId: request.userId,
          ...(resolvedProfileName ? { profileName: resolvedProfileName } : {}),
          ...(resolvedProfileId ? { profileId: resolvedProfileId } : {}),
          ...(childDedicatedServiceId ? { dedicatedServiceId: childDedicatedServiceId } : {}),
          ...(childServerTarget ? { serverTarget: childServerTarget } : {}),
          page: request.page ?? '/',
        }

        const childTools = createMainAgentTools({
          key,
          instancePath: childInst ? String(childInst.id) : childInstancePath,
          selectedUserId: request.userId,
          selectedProfileName: resolvedProfileName,
          selectedProfileId: resolvedProfileId,
          dedicatedServiceId: childDedicatedServiceId,
          serverTarget: childServerTarget,
          controlDeps,
          skills: this.deps.skills,
          artifacts: this.deps.artifacts,
          rendererBridge: this.deps.rendererBridge,
          confirm,
          readonly: request.readonly,
          isSubagent: true,
        })

        const roleFocus: Record<NonNullable<SubagentRunInput['role']>, string> = {
          creative: 'You are an isolated XMCL Creative Studio subagent (3D models, voxel blueprints, data packs, player skins). Finish the creative task cleanly, render a 3D inspection sheet if appropriate, and return a concise factual summary.',
          modpack: 'You are an isolated XMCL Modpack & Instance subagent. Research, plan, stage, or configure mods/versions cleanly and return a concise factual summary.',
          troubleshoot: 'You are an isolated XMCL Troubleshooting subagent. Read logs, crash reports, and configs thoroughly and return root cause + concrete fixes.',
          general: 'You are an isolated XMCL task subagent. Complete the assigned task cleanly and return a concise factual summary for the main personal assistant.',
        }
        const childSystemPrompt = [
          buildAgentSystemPrompt({
            role: 'launcher-main',
            locale: request.locale,
            tools: childTools.map(t => ({ name: t.name, readonly: t.executionMode === 'parallel' })),
            readonly: request.readonly === true,
            skills,
            sessionContext: childSessionContext,
          }),
          `## Subagent Assignment\n${roleFocus[subInput.role ?? 'general']}\nDo not ask the user follow-up questions unless blocked; return a concise summary of exact IDs, file paths, renders, and outcomes.`,
        ].join('\n\n')

        const childBuiltInContext: XmclBuiltInAgentContext = {
          promptVersion: 1,
          agentType: 'launcher',
          locale: request.locale,
          ...(request.upstreamProvider ? { provider: request.upstreamProvider } : {}),
          ...(activeEscalationId ? { escalationId: activeEscalationId } : {}),
          ...(skills.length > 0 ? { documents: skills } : {}),
          sessionContext: childSessionContext,
        }
        const childConfig = await resolveLlmClientConfig(llmDeps, childBuiltInContext as unknown as Record<string, unknown>)
        const childStreamFn: typeof streamLlmCompletion = async (model, context, options) => {
          if (model.provider === 'xmcl' && llmDeps.resolveXmclAuth) {
            const fresh = await resolveLlmClientConfig(llmDeps, childBuiltInContext as unknown as Record<string, unknown>)
            return baseStreamFn(fresh.model, context, {
              ...options,
              apiKey: fresh.apiKey,
              onPayload: fresh.onPayload ?? options?.onPayload,
            })
          }
          return baseStreamFn(model, context, options)
        }

        const childGuard = createAgentToolFailureGuard(childTools)
        let childTurns = 0
        let childToolCalls = 0
        let latestPresentation: AgentToolPresentation | undefined

        const childResult = await runAgentLoop({
          model: childConfig.model,
          systemPrompt: childSystemPrompt,
          messages: [],
          prompt: subInput.task,
          tools: childTools,
          maxTurns: Math.max(2, Math.min(24, Math.round(subInput.maxTurns ?? 14))),
          signal: subSignal ?? controller.signal,
          streamFn: childStreamFn,
          streamOptions: {
            apiKey: childConfig.apiKey,
            fetch: this.deps.fetch,
            onPayload: childConfig.onPayload,
          },
          beforeToolCall: childGuard.beforeToolCall,
          afterToolCall: childGuard.afterToolCall,
          onEvent: async (childEvent) => {
            if (childEvent.type === 'message_start' && childEvent.message.role === 'assistant') {
              childGuard.beginToolBatch()
              childTurns += 1
            } else if (childEvent.type === 'tool_execution_start') {
              childToolCalls += 1
            } else if (childEvent.type === 'message_end' && childEvent.message.role === 'toolResult') {
              if (childEvent.message.presentation) {
                latestPresentation = childEvent.message.presentation as AgentToolPresentation
              }
            }
          },
        })

        const summary = childResult.lastAssistantMessage
          ? contentText(childResult.lastAssistantMessage.content).trim()
          : ''
        return {
          summary: summary || 'Subagent finished without a text summary.',
          presentation: latestPresentation,
          turns: childTurns,
          toolCalls: childToolCalls,
          truncated: childResult.lastAssistantMessage?.stopReason === 'length',
        }
      }

      const tools = createMainAgentTools({
        key,
        instancePath: activeInstancePath,
        selectedUserId: request.userId,
        selectedProfileName: resolvedProfileName,
        selectedProfileId: resolvedProfileId,
        dedicatedServiceId: boundDedicatedServiceId,
        serverTarget: activeServerTarget,
        controlDeps,
        skills: this.deps.skills,
        artifacts: this.deps.artifacts,
        rendererBridge: this.deps.rendererBridge,
        confirm,
        readonly: request.readonly,
        emitBubble: key.agentId === 'launcher' ? emitBubble : undefined,
        runSubagent: key.agentId === 'launcher' ? runSubagent : undefined,
      })

      const systemPrompt = buildAgentSystemPrompt({
        role: agentIdToPromptRole(key.agentId),
        locale: request.locale,
        tools: tools.map(t => ({ name: t.name, readonly: t.executionMode === 'parallel' })),
        readonly: request.readonly === true,
        skills,
        sessionContext,
      })

      const builtInContext: XmclBuiltInAgentContext = {
        promptVersion: 1,
        agentType: key.agentId,
        locale: request.locale,
        ...(request.upstreamProvider ? { provider: request.upstreamProvider } : {}),
        ...(activeEscalationId ? { escalationId: activeEscalationId } : {}),
        ...(skills.length > 0 ? { documents: skills } : {}),
        sessionContext,
      }

      const clientConfig = await resolveLlmClientConfig(llmDeps, builtInContext as unknown as Record<string, unknown>)
      providerId = clientConfig.model.provider
      modelId = clientConfig.model.id

      // Drain passive events & passive context changes
      const prevPassive = isRecord(storedContext.passiveContext)
        ? (storedContext.passiveContext as AgentPassiveContext)
        : undefined
      const currentPassive: AgentPassiveContext = {
        instancePath: activeInstancePath,
        instanceName: activeInstanceName,
        userId: request.userId,
        page: request.page,
      }
      const passiveMessages: AgentMessage[] = []
      const passiveCtxMsg = createAgentPassiveContextMessage(prevPassive, currentPassive)
      if (passiveCtxMsg) passiveMessages.push(passiveCtxMsg)
      for (const evt of this.deps.passiveEvents.drain(key.scope)) {
        passiveMessages.push(createAgentPassiveEventMessage(evt))
      }

      let historyMessages = [...conversation.messages, ...passiveMessages]

      // Context window compaction if needed
      const estimatedTokens = estimateAgentContextTokens(
        historyMessages,
        systemPrompt,
        request.input,
        providerId,
        modelId,
      )
      lastContextTokens = estimatedTokens

      const compactionPrep = prepareAgentCompaction(historyMessages, estimatedTokens, providerId, modelId)
      if (compactionPrep) {
        const streamFn = this.deps.streamFn ?? streamLlmCompletion
        const compactionConfig = await resolveLlmClientConfig(llmDeps, {
          promptVersion: 1,
          agentType: 'compaction',
          locale: request.locale,
          ...(activeEscalationId ? { escalationId: activeEscalationId } : {}),
        })
        const summaryMsg = await streamFn(
          compactionConfig.model,
          {
            systemPrompt: AGENT_COMPACTION_SYSTEM_PROMPT,
            messages: toCompactionInput(compactionPrep.messagesToSummarize, providerId, modelId),
          },
          {
            apiKey: compactionConfig.apiKey,
            signal: controller.signal,
            fetch: this.deps.fetch,
            onPayload: compactionConfig.onPayload,
          },
        )
        const summaryText = contentText(summaryMsg.content).trim()
        if (summaryText) {
          historyMessages = compactedMessages(compactionPrep, summaryText)
          await this.deps.history.replaceMessages(key, historyMessages)
        }
      } else if (passiveMessages.length > 0) {
        await this.deps.history.appendMessages(key, passiveMessages)
      }

      await this.deps.history.updateContext(key, {
        ...storedContext,
        systemPrompt,
        passiveContext: currentPassive,
        ...(activeEscalationId ? { escalationId: activeEscalationId } : {}),
      })

      const priorLlmMessages: LlmMessage[] = historyMessages
        .map(m => toLlmMessage(m, providerId, modelId, clientConfig.model.api))
        .filter((m): m is LlmMessage => !!m)

      const failureGuard = createAgentToolFailureGuard(tools)
      const persistedNewMessages: AgentMessage[] = []
      let streamedTextSoFar = ''

      // Refresh per-request DPoP / XMCL session authorization headers on every LLM turn
      // so single-use DPoP proofs are never replayed across multi-turn tool-calling runs.
      const streamFn: typeof streamLlmCompletion = async (model, context, options) => {
        if (model.provider === 'xmcl' && llmDeps.resolveXmclAuth) {
          const fresh = await resolveLlmClientConfig(llmDeps, builtInContext as unknown as Record<string, unknown>)
          return baseStreamFn(fresh.model, context, {
            ...options,
            apiKey: fresh.apiKey,
            onPayload: fresh.onPayload ?? options?.onPayload,
          })
        }
        return baseStreamFn(model, context, options)
      }

      const loopResult = await runAgentLoop({
        model: clientConfig.model,
        systemPrompt,
        messages: priorLlmMessages,
        prompt: buildUserContent(request.input, request.images),
        tools,
        signal: controller.signal,
        streamFn,
        streamOptions: {
          apiKey: clientConfig.apiKey,
          fetch: this.deps.fetch,
          onPayload: clientConfig.onPayload,
        },
        beforeToolCall: failureGuard.beforeToolCall,
        afterToolCall: failureGuard.afterToolCall,
        onEvent: async (event) => {
          if (event.type === 'message_start' && event.message.role === 'assistant') {
            failureGuard.beginToolBatch()
            streamedTextSoFar = ''
            turnCount += 1
          } else if (event.type === 'message_update') {
            const currentText = contentText(event.message.content)
            if (currentText.length > streamedTextSoFar.length) {
              const delta = currentText.slice(streamedTextSoFar.length)
              streamedTextSoFar = currentText
              emit({ type: 'message_delta', delta })
            }
          } else if (event.type === 'message_end') {
            if (event.message.role === 'assistant') {
              const assistantMsg = event.message as LlmAssistantMessage
              inputTokens += assistantMsg.usage.input
              outputTokens += assistantMsg.usage.output
              cacheReadTokens += assistantMsg.usage.cacheRead
              const total = assistantMsg.usage.totalTokens || (assistantMsg.usage.input + assistantMsg.usage.output)
              if (total > 0) lastContextTokens = total
              stopReason = assistantMsg.stopReason
            }
            const converted = fromLlmMessage(event.message)
            if (converted) {
              persistedNewMessages.push(converted)
              emit({ type: 'message_end', message: converted })
            }
          } else if (event.type === 'tool_execution_start') {
            toolCallCount += 1
            toolCounts[event.toolName] = (toolCounts[event.toolName] ?? 0) + 1
            emit({
              type: 'tool_start',
              toolCall: {
                id: event.toolCallId,
                name: event.toolName,
                arguments: event.args,
              },
            })
          } else if (event.type === 'tool_execution_end') {
            if (event.isError) {
              toolFailureCount += 1
              toolFailures[event.toolName] = (toolFailures[event.toolName] ?? 0) + 1
            } else {
              toolSuccesses[event.toolName] = (toolSuccesses[event.toolName] ?? 0) + 1
            }
            emit({
              type: 'tool_end',
              toolResult: {
                id: event.toolCallId,
                name: event.toolName,
                result: stringifyAgentToolEventResult(event.result),
                isError: event.isError,
              },
            })
          }
        },
      })

      if (persistedNewMessages.length > 0) {
        await this.deps.history.appendMessages(key, persistedNewMessages)
      }

      if (controller.signal.aborted || loopResult.lastAssistantMessage?.stopReason === 'aborted') {
        outcome = 'aborted'
        stopReason = 'aborted'
        emit({ type: 'state', state: 'aborted' })
        emit({ type: 'complete', state: 'aborted' })
      } else if (loopResult.lastAssistantMessage?.stopReason === 'error') {
        outcome = 'failed'
        stopReason = 'error'
        const errMsg = loopResult.lastAssistantMessage.errorMessage || 'Agent run failed'
        emit({ type: 'error', error: errMsg, state: 'failed' })
        emit({ type: 'state', state: 'failed' })
      } else {
        // Always emit a concise final reply bubble for the personal launcher agent when it finishes
        // (UI suppresses bubbles automatically when the full chat dialog is open).
        if (key.agentId === 'launcher' && !emittedBubbleInRun && loopResult.lastAssistantMessage) {
          const finalRaw = contentText(loopResult.lastAssistantMessage.content)
            .replace(/```[\s\S]*?```/g, '')
            .replace(/[#*_`>[\]]+/g, '')
            .replace(/\s+/g, ' ')
            .trim()
          if (finalRaw) {
            const snippet = finalRaw.length > 160 ? `${finalRaw.slice(0, 157).trimEnd()}…` : finalRaw
            // Attach latest rendered preview thumbnail if one was produced in this run
            let imageSrc: string | undefined
            for (let i = persistedNewMessages.length - 1; i >= 0; i--) {
              const pres = persistedNewMessages[i]?.presentation
              if (pres?.type === 'image-preview' && pres.images[0]?.src) {
                imageSrc = pres.images[0].src
                break
              }
            }
            emit({
              type: 'bubble',
              bubble: {
                id: randomUUID(),
                text: snippet,
                tone: 'chat',
                ...(imageSrc ? { imageSrc } : {}),
                durationMs: 9000,
                timestamp: Date.now(),
              },
            })
          }
        }
        outcome = 'completed'
        emit({ type: 'state', state: 'completed' })
        emit({ type: 'complete', state: 'completed' })
      }
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
        outcome = 'aborted'
        stopReason = 'aborted'
        emit({ type: 'state', state: 'aborted' })
        emit({ type: 'complete', state: 'aborted' })
      } else {
        outcome = 'failed'
        stopReason = 'error'
        const message = error instanceof Error ? error.message : String(error)
        emit({ type: 'error', error: message, state: 'failed' })
        emit({ type: 'state', state: 'failed' })
      }
    } finally {
      this.deps.reportTrace?.({
        runId,
        agentId: key.agentId,
        provider: providerId,
        model: modelId,
        outcome,
        stopReason,
        tools: toolCounts,
        toolSuccesses,
        toolFailures,
        turnCount,
        toolCallCount,
        toolFailureCount,
        providerRequestCount: turnCount,
        providerResponseCount: turnCount,
        providerStatusClass: outcome === 'completed' ? '2xx' : 'other',
        firstResponseDurationMs: -1,
        firstToolDurationMs: -1,
        documentCount: 0,
        failureStage: outcome === 'failed' ? 'provider_response' : 'none',
        failureCode: outcome === 'failed' ? 'unknown' : 'none',
        inputTokens,
        outputTokens,
        cacheReadTokens,
        durationMs: Math.max(0, Date.now() - startedAt),
      })
    }
  }
}
