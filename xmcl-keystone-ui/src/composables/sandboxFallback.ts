import { shallowRef } from 'vue'
import type { SandboxFallbackReason } from '@xmcl/runtime-api'

interface Prompt { id: string; expiresAt: number; reason: SandboxFallbackReason; instance: string }

/** Window-local FIFO: confirmations must neither broadcast nor share decisions. */
export function createSandboxFallbackQueue() {
  const active = shallowRef<Prompt>()
  const pending = new Map<string, { prompt: Prompt; finish(answer: boolean): void }>()

  function ask(prompt: Prompt, signal: AbortSignal): Promise<boolean> {
    const remaining = prompt.expiresAt - Date.now()
    if (signal.aborted || remaining <= 0) return Promise.resolve(false)
    return new Promise(resolve => {
      const abort = () => finish(false)
      const finish = (answer: boolean) => {
        if (!pending.delete(prompt.id)) return
        clearTimeout(expiry)
        signal.removeEventListener('abort', abort)
        if (active.value?.id === prompt.id) active.value = pending.values().next().value?.prompt
        resolve(answer)
      }
      const expiry = setTimeout(abort, remaining)
      pending.set(prompt.id, { prompt, finish })
      signal.addEventListener('abort', abort, { once: true })
      active.value ??= prompt
    })
  }

  function answer(id: string, allow: boolean) {
    if (active.value?.id === id) pending.get(id)?.finish(allow)
  }
  function clear() { for (const waiter of pending.values()) waiter.finish(false) }
  return { active, ask, answer, clear }
}

export const sandboxFallbackQueue = createSandboxFallbackQueue()
