import {
  AgentServiceKey,
  BUILTIN_AGENT_FLIGHT,
  DEFAULT_AGENT_API,
  DEFAULT_AGENT_ENDPOINT,
  DEFAULT_AGENT_MODEL,
  isLocalAgentEndpoint,
  PERSONAL_AGENT_SCOPE,
  type AgentConversationKey,
  type AgentDynamicToolResult,
  type AgentDynamicToolSummary,
  type AgentMessage,
  type AgentOneShotToolCallOptions,
  type AgentProviderApi,
  type AgentProviderSettings,
  type AgentRunStatus,
  type AgentRunTrace,
  type AgentService as IAgentService,
  type AgentStartRunRequest,
  type LegacyConversationImport,
  type UpdateAgentProviderSettings,
} from '@xmcl/runtime-api'
import { randomUUID } from 'crypto'
import { join } from 'path'
import { kAgentControl, type AgentControlHandle } from '~/agentControl/runtime'
import { Inject, LauncherAppKey, type LauncherApp } from '~/app'
import { IS_DEV } from '~/constant'
import { kFlights } from '~/infra'
import { InstanceBlueprintsService } from '~/instance'
import { LaunchService } from '~/launch'
import { kSettings } from '~/settings'
import { AbstractService, ExposeServiceKey } from '~/service'
import { AgentApiKeyStore } from './apiKey'
import { kXmclSessionAuthorization, XmclAccountService } from '~/xmclAccount'
import { sanitizeAgentEndpoint, sanitizeAgentLog } from './debug'
import { AgentArtifactStore } from './artifacts'
import { AgentDocumentStore, kAgentDocumentDirectory } from './documents'
import { invokeTool, listTools } from './dynamicTools'
import { AgentHistoryStore } from './history'
import { executeOneShotToolCall } from './llmClient'
import { AgentPassiveEventBuffer } from './passiveEvents'
import { resolveBuiltinAgentOrigin } from './providerProtocol'
import { AgentRendererBridge } from './rendererBridge'
import { AgentRunManager } from './runner'

export { SECRET_SERVICE as AGENT_SECRET_SERVICE } from './apiKey'

export type ResolvedAgentProvider =
  | { mode: 'builtin' }
  | { mode: 'custom'; endpoint: string; model: string; api?: AgentProviderApi; apiKey: string }
  | { mode: 'unconfigured' }

export const kResolvedAgentProvider = Symbol('resolved-agent-provider')

@ExposeServiceKey(AgentServiceKey)
export class AgentService extends AbstractService implements IAgentService {
  readonly rendererBridge = new AgentRendererBridge(
    (event) => this.emit('agent-ui-request', event),
    {
      onCancel: (requestId) => this.emit('agent-ui-cancel', { requestId }),
    },
  )
  private history = new AgentHistoryStore(join(this.app.appDataPath, 'agent', 'history'), message => this.warn(message))
  private artifacts = new AgentArtifactStore(join(this.app.appDataPath, 'agent', 'artifacts'))
  private documents: AgentDocumentStore
  private agentLogger = this.app.getLogger('Agent', 'agent')
  private oneShotAbortControllers = new Map<string, AbortController>()
  private passiveEvents = new AgentPassiveEventBuffer()
  private runManager: AgentRunManager
  private apiKeys = new AgentApiKeyStore(this.app.secretStorage, async () => {
    const settings = await this.app.registry.get(kSettings)
    return settings.agentEndpoint || DEFAULT_AGENT_ENDPOINT
  })

  constructor(
    @Inject(LauncherAppKey) app: LauncherApp,
    @Inject(kAgentDocumentDirectory) private readonly documentDirectory: string,
  ) {
    super(app)
    this.documents = new AgentDocumentStore(documentDirectory, message => this.warn(message))
    this.runManager = new AgentRunManager({
      history: this.history,
      artifacts: this.artifacts,
      documents: this.documents,
      rendererBridge: this.rendererBridge,
      passiveEvents: this.passiveEvents,
      resolveProvider: () => this[kResolvedAgentProvider](),
      resolveXmclAuth: async (request) => {
        const service = await this.app.registry.getOrCreate(XmclAccountService)
        return service[kXmclSessionAuthorization](request)
      },
      getBuiltinOrigin: async () => {
        const flights = await this.app.registry.get(kFlights).catch(() => undefined)
        return resolveBuiltinAgentOrigin(flights as Record<string, unknown> | undefined)
      },
      getControlDeps: async () => {
        const handle = await this.app.registry.get(kAgentControl) as AgentControlHandle | undefined
        if (!handle) throw new Error('Agent control runtime is not available')
        return handle.getControlDeps()
      },
      emitEvent: (event) => this.emit('agent-run-event', event),
      reportTrace: (trace) => {
        this.app.emit('agent-run-trace', trace)
      },
    })
    void this.attachLaunchPassiveEvents()
  }

  private async attachLaunchPassiveEvents() {
    const launchService = await this.app.registry.getOrCreate(LaunchService).catch(() => undefined)
    if (!launchService) return
    launchService.on('minecraft-start', (event: any) => {
      const instance = typeof event?.instance === 'string' ? event.instance : ''
      if (!instance) return
      const launchId = String(event.pid ?? Date.now())
      const payload = {
        type: 'game-start' as const,
        instance,
        pid: Number(event.pid ?? 0),
        launchId,
        launchPath: `launches/${launchId}`,
        side: event.side === 'server' ? 'server' as const : 'client' as const,
        version: String(event.version ?? ''),
        minecraft: String(event.minecraft ?? ''),
      }
      this.passiveEvents.enqueue(PERSONAL_AGENT_SCOPE, payload)
      this.passiveEvents.enqueue(instance, payload)
    })
    launchService.on('minecraft-exit', (event: any) => {
      const instance = typeof event?.instance === 'string' ? event.instance : ''
      if (!instance) return
      const launchId = String(event.pid ?? Date.now())
      const payload = {
        type: 'game-exit' as const,
        instance,
        pid: Number(event.pid ?? 0),
        launchId,
        launchPath: `launches/${launchId}`,
        side: event.side === 'server' ? 'server' as const : 'client' as const,
        code: typeof event.code === 'number' ? event.code : undefined,
        signal: typeof event.signal === 'string' ? event.signal : undefined,
        duration: Number(event.duration ?? 0),
        crashed: Boolean(event.crashReport || event.crashReportLocation),
      }
      this.passiveEvents.enqueue(PERSONAL_AGENT_SCOPE, payload)
      this.passiveEvents.enqueue(instance, payload)
    })
  }

  async getProviderSettings(): Promise<AgentProviderSettings> {
    const settings = await this.app.registry.get(kSettings)
    const endpoint = settings.agentEndpoint || DEFAULT_AGENT_ENDPOINT
    const provider = await this[kResolvedAgentProvider]()
    const configured = provider.mode === 'custom'
      ? true
      : provider.mode === 'builtin' && !!await this.app.registry.getOrCreate(XmclAccountService)
        .then(service => service[kXmclSessionAuthorization]())
        .catch(() => undefined)
    return {
      endpoint,
      model: settings.agentModel || DEFAULT_AGENT_MODEL,
      api: settings.agentApi || DEFAULT_AGENT_API,
      configured,
      mode: provider.mode,
    }
  }

  async setProviderSettings(input: UpdateAgentProviderSettings) {
    const settings = await this.app.registry.get(kSettings)
    const endpoint = input.endpoint.trim()
    if (input.apiKey !== undefined && !endpoint && input.apiKey.trim()) {
      throw new Error('Enter an Agent URL before saving an API key.')
    }
    if (endpoint) {
      let url: URL
      try { url = new URL(endpoint) } catch { throw new Error('Enter a valid HTTP or HTTPS Agent URL.') }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('Enter a valid HTTP or HTTPS Agent URL without embedded credentials.')
      }
    }
    this.logAgent(`[provider.settings] ${sanitizeAgentLog({
      endpoint: sanitizeAgentEndpoint(endpoint),
      model: input.model,
      hasApiKey: input.apiKey !== undefined,
    })}`)
    // Persist the secret first: it is the only step that can fail (OS keychain
    // errors), and we must not leave the endpoint/model settings committed while
    // the API key write was rejected. The key is scoped to the endpoint being
    // saved, so each provider keeps its own.
    if (input.apiKey !== undefined && endpoint) {
      await this.apiKeys.put(endpoint, input.apiKey)
    }
    settings.agentProviderSet({
      endpoint,
      model: input.model.trim(),
      api: input.api ?? settings.agentApi ?? DEFAULT_AGENT_API,
    })
  }

  async [kResolvedAgentProvider](): Promise<ResolvedAgentProvider> {
    const settings = await this.app.registry.get(kSettings)
    const endpoint = settings.agentEndpoint.trim()
    const model = settings.agentModel.trim()
    const api = settings.agentApi || DEFAULT_AGENT_API
    if (endpoint || model) {
      if (!endpoint || !model) return { mode: 'unconfigured' }
      const apiKey = (await this.apiKeys.get(endpoint)) ?? ''
      if (!apiKey && !isLocalAgentEndpoint(endpoint)) return { mode: 'unconfigured' }
      return { mode: 'custom', endpoint, model, api, apiKey }
    }

    const flights = await this.app.registry.get(kFlights).catch((): Record<string, any> => ({}))
    return flights[BUILTIN_AGENT_FLIGHT] === true ? { mode: 'builtin' } : { mode: 'unconfigured' }
  }

  getConversation(key: AgentConversationKey) {
    return this.history.load(key)
  }

  updateConversationContext(key: AgentConversationKey, context: Record<string, unknown>) {
    return this.history.updateContext(key, context)
  }

  async appendConversationMessages(key: AgentConversationKey, messages: AgentMessage[]) {
    await this.history.appendMessages(key, messages)
  }

  replaceConversationMessages(key: AgentConversationKey, messages: AgentMessage[]) {
    return this.history.replaceMessages(key, messages)
  }

  async startNewConversation(key: AgentConversationKey) {
    const archiveId = randomUUID()
    const historyArchived = await this.history.archive(key, archiveId)
    try {
      const artifactsArchived = await this.artifacts.archive(key, archiveId)
      return historyArchived || artifactsArchived ? archiveId : undefined
    } catch (error) {
      if (historyArchived) await this.history.restoreArchive(key, archiveId)
      throw error
    }
  }

  async resetConversation(key: AgentConversationKey) {
    await Promise.all([this.history.reset(key), this.artifacts.reset(key)])
  }

  writeArtifact(key: AgentConversationKey, input: { content: string; toolName: string }) {
    return this.artifacts.write(key, input.content, input.toolName)
  }

  listArtifacts(key: AgentConversationKey) {
    return this.artifacts.list(key)
  }

  readArtifact(key: AgentConversationKey, input: { path: string; offset?: number; limit?: number }) {
    return this.artifacts.read(key, input.path, input.offset, input.limit)
  }

  grepArtifact(key: AgentConversationKey, input: { path: string; pattern: string; ignoreCase: boolean; offset?: number; limit?: number }) {
    return this.artifacts.grep(key, input.path, input.pattern, input.ignoreCase, input.offset, input.limit)
  }

  listDocuments() {
    return this.documents.list()
  }

  searchDocuments(input: { query: string; limit?: number }) {
    return this.documents.search(input.query, input.limit)
  }

  readDocument(id: string) {
    return this.documents.read(id)
  }

  importLegacyConversation(input: LegacyConversationImport) {
    return this.history.importLegacy(input)
  }

  async reportRunTrace(trace: AgentRunTrace) {
    this.app.emit('agent-run-trace', trace)
  }

  async runOneShotToolCall<TArgs extends Record<string, unknown> = Record<string, unknown>>(
    options: AgentOneShotToolCallOptions,
  ): Promise<TArgs> {
    const runId = options.runId || randomUUID()
    const controller = new AbortController()
    this.oneShotAbortControllers.set(runId, controller)
    try {
      const flights = await this.app.registry.get(kFlights).catch(() => undefined)
      const builtinOrigin = resolveBuiltinAgentOrigin(flights as Record<string, unknown> | undefined)
      return await executeOneShotToolCall<TArgs>(options, {
        resolveProvider: () => this[kResolvedAgentProvider](),
        resolveXmclAuth: async (request) => {
          const service = await this.app.registry.getOrCreate(XmclAccountService)
          return service[kXmclSessionAuthorization](request)
        },
        builtinOrigin,
        signal: controller.signal,
      })
    } finally {
      if (this.oneShotAbortControllers.get(runId) === controller) {
        this.oneShotAbortControllers.delete(runId)
      }
    }
  }

  async abortOneShotToolCall(runId: string): Promise<void> {
    const controller = this.oneShotAbortControllers.get(runId)
    if (controller) {
      controller.abort()
    }
  }

  async resolveUiRequest(requestId: string, result?: unknown, error?: string): Promise<void> {
    this.rendererBridge.resolve(requestId, result, error)
  }

  async listDynamicTools(options?: { includeSchema?: boolean }): Promise<AgentDynamicToolSummary[]> {
    return listTools(options)
  }

  async invokeDynamicTool(
    name: string,
    args: Record<string, unknown>,
    options?: { skipConfirm?: boolean },
  ): Promise<AgentDynamicToolResult> {
    const handle = await this.app.registry.get(kAgentControl) as AgentControlHandle | undefined
    if (!handle) {
      return {
        ok: false,
        error: {
          code: 'unavailable',
          message: 'Agent control runtime is not available',
          retryable: true,
        },
      }
    }
    const deps = await handle.getControlDeps()
    return invokeTool(name, args, {
      deps: {
        ...deps,
        renderModelPreview: deps.renderModelPreview
          ?? (async (payload, signal) => {
            if (payload.kind === 'blueprint') {
              await this.app.registry.getOrCreate(InstanceBlueprintsService).catch(() => undefined)
            }
            return this.rendererBridge.renderPreview(payload, { signal })
          }),
      },
      confirm: (payload) => this.rendererBridge.confirm(payload),
      skipConfirm: options?.skipConfirm,
    })
  }

  startRun(request: AgentStartRunRequest): Promise<{ runId: string }> {
    return this.runManager.startRun(request)
  }

  abortRun(runId: string): Promise<void> {
    return this.runManager.abortRun(runId)
  }

  async getRunState(key: AgentConversationKey): Promise<AgentRunStatus> {
    return this.runManager.getRunState(key)
  }

  private logAgent(message: string) {
    if (!IS_DEV) return
    this.agentLogger.log(message)
    this.log(message)
  }
}
