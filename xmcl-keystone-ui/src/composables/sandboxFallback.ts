import type { SandboxFallbackReason } from '@xmcl/runtime-api'

export interface SandboxFallbackPromptPayload {
  id: number
  reason?: SandboxFallbackReason
}

type PromptWaiter = {
  resolve(allowUnsandboxed: boolean): void
  signal: AbortSignal
  onAbort(): void
}

let nextPromptId = 0
const promptWaiters = new Map<number, PromptWaiter>()

/** Deliver a dialog decision to the launch waiting for this prompt. */
export function resolveSandboxFallbackPrompt(id: number, allowUnsandboxed: boolean) {
  const waiter = promptWaiters.get(id)
  if (!waiter) return
  promptWaiters.delete(id)
  waiter.signal.removeEventListener('abort', waiter.onAbort)
  waiter.resolve(allowUnsandboxed)
}

/**
 * Ask the user whether to continue launching without the process sandbox when
 * the sandbox is enabled but cannot be used. Resolves false if the launch is
 * cancelled.
 */
export function promptSandboxFallback(
  show: (payload: SandboxFallbackPromptPayload) => void,
  hide: () => void,
  reason: SandboxFallbackReason | undefined,
  signal: AbortSignal,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (signal.aborted) {
      resolve(false)
      return
    }

    const id = ++nextPromptId
    const onAbort = () => {
      resolveSandboxFallbackPrompt(id, false)
      hide()
    }
    promptWaiters.set(id, { resolve, signal, onAbort })
    signal.addEventListener('abort', onAbort, { once: true })

    if (signal.aborted) {
      onAbort()
      return
    }
    show({ id, reason })
  })
}
