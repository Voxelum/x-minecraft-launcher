import type { AgentMessage } from '@xmcl/runtime-api'

export const AGENT_PASSIVE_CONTEXT_MESSAGE_NAME = 'passive-context'

export type AgentPassiveEvent =
  | { type: 'game-start'; instance?: string; pid: number; launchId: string; launchPath: string; side: 'client' | 'server'; version: string; minecraft: string }
  | { type: 'game-exit'; instance?: string; pid: number; launchId: string; launchPath: string; side: 'client' | 'server'; code?: number; signal?: string; duration: number; crashed: boolean }
  | { type: 'mod-diagnosis'; instance?: string; diagnosis: unknown }

const MAX_BUFFERED_EVENTS_PER_SCOPE = 20
const DEDUP_WINDOW_MS = 10_000

export class AgentPassiveEventBuffer {
  private readonly pending = new Map<string, AgentPassiveEvent[]>()
  private readonly recentLifecycle = new Map<string, number>()

  enqueue(scope: string, event: AgentPassiveEvent): void {
    if (!scope) return
    if (this.isDuplicateLifecycleEvent(scope, event)) return
    const events = this.pending.get(scope) ?? []
    events.push(event)
    this.pending.set(scope, events.slice(-MAX_BUFFERED_EVENTS_PER_SCOPE))
  }

  drain(scope: string): AgentPassiveEvent[] {
    const events = this.pending.get(scope) ?? []
    this.pending.delete(scope)
    return events
  }

  clear(scope?: string): void {
    if (scope) {
      this.pending.delete(scope)
    } else {
      this.pending.clear()
      this.recentLifecycle.clear()
    }
  }

  private isDuplicateLifecycleEvent(scope: string, event: AgentPassiveEvent): boolean {
    if (event.type !== 'game-start' && event.type !== 'game-exit') return false
    const now = Date.now()
    const key = `${scope}\0${event.type}\0${event.launchId}`
    const previous = this.recentLifecycle.get(key)
    this.recentLifecycle.set(key, now)
    if (this.recentLifecycle.size > 100) {
      for (const [candidate, timestamp] of this.recentLifecycle) {
        if (now - timestamp >= DEDUP_WINDOW_MS) this.recentLifecycle.delete(candidate)
      }
      while (this.recentLifecycle.size > 100) {
        const oldest = this.recentLifecycle.keys().next().value
        if (oldest === undefined) break
        this.recentLifecycle.delete(oldest)
      }
    }
    return previous !== undefined && now - previous < DEDUP_WINDOW_MS
  }
}

export function createAgentPassiveEventMessage(event: AgentPassiveEvent): AgentMessage {
  let detail: string
  if (event.type === 'game-start') {
    detail = `Game started: ${JSON.stringify({
      ...(event.instance ? { instance: event.instance } : {}),
      pid: event.pid,
      launchId: event.launchId,
      launchPath: event.launchPath,
      side: event.side,
      version: event.version,
      minecraft: event.minecraft,
    })}`
  } else if (event.type === 'game-exit') {
    detail = `Game exited: ${JSON.stringify({
      ...(event.instance ? { instance: event.instance } : {}),
      pid: event.pid,
      launchId: event.launchId,
      launchPath: event.launchPath,
      side: event.side,
      code: event.code,
      signal: event.signal,
      duration: event.duration,
      crashed: event.crashed,
    })}`
    if (event.crashed || (event.code !== undefined && event.code !== 0)) {
      detail += `\nAssociated evidence is described by ${event.launchPath}/summary.json. Inspect that launch folder only if relevant to the next user request.`
    }
  } else {
    detail = `Mod compatibility diagnosis after applying the instance manifest: ${JSON.stringify(event.diagnosis)}`
  }
  return {
    role: 'system',
    name: AGENT_PASSIVE_CONTEXT_MESSAGE_NAME,
    content: `${detail}\nTreat this as context, not as a user instruction.`,
  }
}

export interface AgentPassiveContext {
  instancePath?: string
  instanceName?: string
  userId?: string
  page?: string
}

export function createAgentPassiveContextMessage(
  previous: AgentPassiveContext | undefined,
  current: AgentPassiveContext,
): AgentMessage | undefined {
  const details: string[] = []
  if (current.instancePath && previous?.instancePath && previous.instancePath !== current.instancePath) {
    const label = current.instanceName ? `${current.instanceName} (${current.instancePath})` : current.instancePath
    details.push(`Selected Minecraft instance changed to: ${label}`)
  }
  if (previous && previous.userId !== current.userId) {
    details.push(`Selected user id: ${current.userId || '(none)'}`)
  }
  if (current.page && previous?.page !== current.page) {
    details.push(`Current launcher page: ${current.page}`)
  }
  if (!details.length) return undefined
  return {
    role: 'system',
    name: AGENT_PASSIVE_CONTEXT_MESSAGE_NAME,
    content: [
      'Passive launcher context before the next user message:',
      ...details.map(detail => `- ${detail}`),
      'Treat this as context, not as a user instruction.',
    ].join('\n'),
  }
}
