import {
  AgentServiceKey,
  type AgentUiAction,
  type AgentUiConfirmDecision,
  type AgentUiConfirmPayload,
  type AgentUiRenderPreviewPayload,
  type AgentUiRenderPreviewResult,
  type AgentUiRequestEvent,
} from '@xmcl/runtime-api'
import { inject, onScopeDispose } from 'vue'
import { useRouter } from 'vue-router'
import { renderBlueprintPreviewPng } from '@/util/blueprintOffscreenRenderer'
import { renderMcModelPreviewPng } from '@/util/mcModelRenderer'
import { renderSkinPreviewPng } from '@/util/skinOffscreenRenderer'
import { kInstances } from '../instances'
import { useService } from '../service'
import { kUserContext } from '../user'
import { requestAgentConfirmationDecision } from './confirm'
import { openRouteFromAgent } from './routeReturn'
import { createAgentUiHandler } from './ui'

export interface AgentRendererBridgeDeps {
  agentService: {
    on(channel: 'agent-ui-request', listener: (event: AgentUiRequestEvent) => void): unknown
    removeListener(channel: 'agent-ui-request', listener: (event: AgentUiRequestEvent) => void): unknown
    resolveUiRequest(requestId: string, result?: unknown, error?: string): Promise<void>
  }
  router?: ReturnType<typeof useRouter>
  selectInstance?: (path: string) => boolean
  selectAccount?: (accountId: string) => boolean
  inspectDom?: (action: Extract<AgentUiAction, { action: 'query_dom' | 'get_computed_style' | 'get_dom_outline' }>) => Promise<unknown>
  confirm?: (payload: AgentUiConfirmPayload, signal?: AbortSignal) => Promise<AgentUiConfirmDecision>
  renderPreview?: (payload: AgentUiRenderPreviewPayload) => Promise<AgentUiRenderPreviewResult>
}

async function defaultConfirm(payload: AgentUiConfirmPayload, signal?: AbortSignal): Promise<AgentUiConfirmDecision> {
  return await requestAgentConfirmationDecision({
    action: 'confirm',
    title: payload.title,
    message: payload.description || payload.title,
    details: payload.details,
    confirmLabel: payload.confirmLabel,
    destructive: payload.risk === 'high',
    allowAll: payload.risk !== 'high',
  }, signal)
}

export function createAgentRendererBridgeHandler(deps: AgentRendererBridgeDeps) {
  const pendingConfirmAborts = new Map<string, AbortController>()

  const cancel = (event: { requestId: string }) => {
    pendingConfirmAborts.get(event.requestId)?.abort()
  }

  const handle = async (event: AgentUiRequestEvent): Promise<void> => {
    const { requestId, kind, payload } = event
    try {
      let result: unknown
      switch (kind) {
        case 'confirm': {
          const confirmPayload = payload as unknown as AgentUiConfirmPayload
          const confirmFn = deps.confirm ?? defaultConfirm
          const controller = new AbortController()
          pendingConfirmAborts.set(requestId, controller)
          try {
            result = await confirmFn(confirmPayload, controller.signal)
          } finally {
            pendingConfirmAborts.delete(requestId)
          }
          break
        }
        case 'navigate': {
          const path = typeof payload.path === 'string' ? payload.path.trim() : ''
          if (!path) throw new Error('"path" is required for navigate')
          if (!deps.router) throw new Error('Router is unavailable')
          await openRouteFromAgent(deps.router, path, path)
          result = { ok: true }
          break
        }
        case 'inspect-dom': {
          const op = payload.op
          if (op !== 'query_dom' && op !== 'get_computed_style' && op !== 'get_dom_outline') {
            throw new Error(`Unsupported DOM inspection op: ${String(op)}`)
          }
          const action = { ...payload, action: op } as Extract<
            AgentUiAction,
            { action: 'query_dom' | 'get_computed_style' | 'get_dom_outline' }
          >
          if (deps.inspectDom) {
            result = await deps.inspectDom(action)
          } else {
            const uiHandler = createAgentUiHandler({
              router: deps.router as any,
              selectedInstance: { value: '' } as any,
              instances: { value: [] } as any,
              selectAccount: () => {},
            })
            result = await uiHandler(action)
          }
          break
        }
        case 'select-instance': {
          const path = typeof payload.path === 'string' ? payload.path.trim() : ''
          const ok = !!path && !!deps.selectInstance?.(path)
          result = { ok }
          break
        }
        case 'select-account': {
          const accountId = typeof payload.accountId === 'string' ? payload.accountId.trim() : ''
          const ok = !!accountId && !!deps.selectAccount?.(accountId)
          result = { ok }
          break
        }
        case 'render-preview': {
          const previewPayload = payload as unknown as AgentUiRenderPreviewPayload
          if (deps.renderPreview) {
            result = await deps.renderPreview(previewPayload)
          } else if (previewPayload?.kind === 'model') {
            result = await renderMcModelPreviewPng(previewPayload)
          } else if (previewPayload?.kind === 'blueprint') {
            result = await renderBlueprintPreviewPng(previewPayload)
          } else if (previewPayload?.kind === 'skin') {
            result = await renderSkinPreviewPng(previewPayload)
          } else {
            throw new Error(`Unsupported render-preview kind: ${String((payload as any)?.kind)}`)
          }
          break
        }
        default: {
          throw new Error(`Unknown agent UI request kind: ${String(kind)}`)
        }
      }
      await deps.agentService.resolveUiRequest(requestId, result)
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err)
      await deps.agentService.resolveUiRequest(requestId, undefined, errorMessage)
    }
  }

  return Object.assign(handle, { cancel })
}

export function useAgentRendererBridge() {
  const agentService = useService(AgentServiceKey)
  const router = useRouter()
  const instancesContext = inject(kInstances, undefined)
  const userContext = inject(kUserContext, undefined)

  const handler = createAgentRendererBridgeHandler({
    agentService,
    router,
    selectInstance: instancesContext
      ? (path: string) => {
          const exact = instancesContext.allInstances.value.find(instance => instance.path === path)
          const named = instancesContext.allInstances.value.filter(instance => instance.name === path)
          const instance = exact ?? (named.length === 1 ? named[0] : undefined)
          if (!instance) return false
          instancesContext.selectedInstance.value = instance.path
          return true
        }
      : undefined,
    selectAccount: userContext
      ? (accountId: string) => {
          userContext.select(accountId)
          return true
        }
      : undefined,
  })

  agentService.on('agent-ui-request', handler)
  agentService.on('agent-ui-cancel', handler.cancel)
  onScopeDispose(() => {
    agentService.removeListener('agent-ui-request', handler)
    agentService.removeListener('agent-ui-cancel', handler.cancel)
  })
}
