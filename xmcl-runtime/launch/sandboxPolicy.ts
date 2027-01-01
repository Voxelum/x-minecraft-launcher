import { randomUUID } from 'node:crypto'
import type { LaunchOption } from '@xmcl/core'
import type { LauncherApp } from '../app/LauncherApp'
import { kSettings } from '../settings/settings'
import type { LaunchOptions, SandboxFallbackReason, SandboxFallbackRequest } from '@xmcl/runtime-api'
import type { Client } from '../app/Client'

type Spawn = NonNullable<LaunchOption['spawn']>
export interface SandboxExecutor {
  /** The original prepend this executor consumed, if any. */
  command?: string
  spawn: (options: Readonly<LaunchOption>, ...args: Parameters<Spawn>) => ReturnType<Spawn>
}
type SandboxProvider = (input: LaunchOptions) => Promise<SandboxExecutor | SandboxFallbackReason>
const providers = new WeakMap<LauncherApp, SandboxProvider>()

/** Host-only capability registration; never an IPC method on the shared LaunchService. */
export function registerSandboxProvider(app: LauncherApp, provider: SandboxProvider) {
  providers.set(app, provider)
}

export async function inspectLaunchSandbox(app: LauncherApp, options: LaunchOptions) {
  if (options.side === 'server') return
  const settings = await app.registry.get(kSettings)
  if (!settings.enableSandbox) return
  const provider = providers.get(app)
  if (!provider) return 'host-unsupported' as const
  const plan = await provider(options)
  if (typeof plan !== 'string' && (typeof plan?.spawn !== 'function' || plan.command !== (options.prependCommand?.trim() || undefined))) {
    throw new Error('Invalid sandbox executor for this launch')
  }
  return plan
}

/** Only a fallback needs a continuation. Never hold a Java/restore lock while waiting for UI. */
export class SandboxRequests {
  #pending = new Map<string, { owner: Client; expiresAt: number; reason: SandboxFallbackReason; options: LaunchOptions; cleanup(): void }>()

  offer(owner: Client, options: LaunchOptions, reason: SandboxFallbackReason): SandboxFallbackRequest {
    if (owner.isDestroyed()) throw new Error('Launch window closed')
    const id = randomUUID()
    const snapshot = structuredClone(options)
    const ttl = 5 * 60_000
    const expiresAt = Date.now() + ttl
    const cleanup = () => {
      this.#pending.delete(id)
      clearTimeout(timer)
      owner.removeListener('destroyed', cleanup)
      owner.removeListener('renderer-disconnected', cleanup)
    }
    const timer = setTimeout(cleanup, ttl)
    timer.unref()
    this.#pending.set(id, { owner, expiresAt, options: snapshot, reason, cleanup })
    owner.on('destroyed', cleanup)
    owner.on('renderer-disconnected', cleanup)
    return { requestId: id, expiresAt, reason }
  }

  take(owner: Client | undefined, id: string) {
    const request = this.#pending.get(id)
    if (!request || request.owner !== owner) return
    request.cleanup() // Consume before the first await, including on cancellation.
    if (!owner.isDestroyed() && Date.now() < request.expiresAt) return request
  }
}
