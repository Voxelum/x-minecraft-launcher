import type { AgentUiAction, AgentUiConfirmDecision } from '@xmcl/runtime-api'
import { computed, shallowRef } from 'vue'

export type AgentConfirmation = Extract<AgentUiAction, { action: 'confirm' }>

interface PendingConfirmation {
  id: number
  request: AgentConfirmation
  resolve(value: AgentUiConfirmDecision): void
  permissionScope?: string
  signal?: AbortSignal
  onAbort?: () => void
}

let nextId = 1
const active = shallowRef<PendingConfirmation>()
const queue: PendingConfirmation[] = []
const allowedScopes = new Set<string>()
const registeredScopes = new Set<string>()

function showNext() {
  if (!active.value) active.value = queue.shift()
}

function removeAbortListener(item: PendingConfirmation) {
  if (item.signal && item.onAbort) item.signal.removeEventListener('abort', item.onAbort)
}

function finish(item: PendingConfirmation, decision: AgentUiConfirmDecision) {
  removeAbortListener(item)
  item.resolve(decision)
  if (active.value?.id === item.id) {
    active.value = undefined
  } else {
    const index = queue.findIndex(candidate => candidate.id === item.id)
    if (index >= 0) queue.splice(index, 1)
  }
  showNext()
}

export function requestAgentConfirmationDecision(
  request: AgentConfirmation,
  signal?: AbortSignal,
  permissionScope?: string,
): Promise<AgentUiConfirmDecision> {
  if (signal?.aborted) return Promise.resolve('decline')
  const resolvedScope = permissionScope ?? (registeredScopes.size === 1 ? registeredScopes.values().next().value : undefined)
  if (resolvedScope && allowedScopes.has(resolvedScope) && !request.destructive) return Promise.resolve('allow_all')
  return new Promise<AgentUiConfirmDecision>((resolve) => {
    const item: PendingConfirmation = {
      id: nextId++,
      request,
      resolve,
      permissionScope: resolvedScope,
      signal,
    }
    if (signal) {
      item.onAbort = () => finish(item, 'decline')
      signal.addEventListener('abort', item.onAbort, { once: true })
    }
    queue.push(item)
    showNext()
  })
}

export async function requestAgentConfirmation(request: AgentConfirmation, signal?: AbortSignal, permissionScope?: string): Promise<boolean> {
  const decision = await requestAgentConfirmationDecision(request, signal, permissionScope)
  return decision !== 'decline'
}

/**
 * Prompt the user for confirmation of a (usually destructive/mutating) agent tool
 * action and throw if they decline. Shared by the launcher/management/server tools.
 */
export async function confirmAgentAction(input: {
  title: string
  message: string
  details?: string[]
  presentations?: AgentConfirmation['presentations']
  confirmLabel?: string
  destructive?: boolean
  allowAll?: boolean
}, signal?: AbortSignal, permissionScope?: string) {
  const accepted = await requestAgentConfirmation({
    action: 'confirm',
    title: input.title,
    message: input.message,
    details: input.details,
    presentations: input.presentations,
    confirmLabel: input.confirmLabel,
    destructive: input.destructive,
    allowAll: input.allowAll,
  }, signal, permissionScope)
  if (!accepted) throw new Error('User declined the action')
}

export function clearAgentConfirmationScope(permissionScope: string) {
  allowedScopes.delete(permissionScope)
  registeredScopes.delete(permissionScope)
}

export function registerAgentConfirmationScope(permissionScope: string) {
  registeredScopes.add(permissionScope)
}

export function useAgentConfirmation() {
  return {
    request: computed(() => active.value?.request),
    shown: computed(() => !!active.value),
    accept: () => active.value && finish(active.value, 'accept'),
    allowAll: () => {
      const item = active.value
      if (!item) return
      if (item.permissionScope) allowedScopes.add(item.permissionScope)
      finish(item, 'allow_all')
    },
    decline: () => active.value && finish(active.value, 'decline'),
  }
}
