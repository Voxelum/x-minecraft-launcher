import { randomUUID } from 'crypto'
import type {
  AgentUiConfirmDecision,
  AgentUiConfirmPayload,
  AgentUiRenderPreviewPayload,
  AgentUiRenderPreviewResult,
  AgentUiRequestEvent,
  AgentUiRequestKind,
} from '@xmcl/runtime-api'

export interface AgentRendererBridgeOptions {
  defaultTimeoutMs?: number
  confirmTimeoutMs?: number
  onCancel?: (requestId: string) => void
}

interface PendingUiRequest {
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  timer?: ReturnType<typeof setTimeout>
  cleanupAbort?: () => void
}

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_CONFIRM_TIMEOUT_MS = 60_000

export class AgentRendererBridge {
  private readonly pending = new Map<string, PendingUiRequest>()
  private readonly defaultTimeoutMs: number
  private readonly confirmTimeoutMs: number
  private readonly onCancel?: (requestId: string) => void

  constructor(
    private readonly emit: (event: AgentUiRequestEvent) => void,
    options?: AgentRendererBridgeOptions,
  ) {
    this.defaultTimeoutMs = options?.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS
    this.confirmTimeoutMs = options?.confirmTimeoutMs ?? options?.defaultTimeoutMs ?? DEFAULT_CONFIRM_TIMEOUT_MS
    this.onCancel = options?.onCancel
  }

  request<T>(
    kind: AgentUiRequestKind,
    payload: Record<string, unknown>,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<T> {
    if (options?.signal?.aborted) {
      return Promise.reject(new Error(`Agent UI request "${kind}" aborted`))
    }

    const requestId = randomUUID()
    const timeoutMs = options?.timeoutMs ?? (kind === 'confirm' ? this.confirmTimeoutMs : this.defaultTimeoutMs)

    return new Promise<T>((resolve, reject) => {
      const entry: PendingUiRequest = {
        resolve: resolve as (value: unknown) => void,
        reject,
      }

      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          if (this.settle(requestId, undefined, `Agent UI request "${kind}" timed out after ${timeoutMs}ms`)) {
            this.onCancel?.(requestId)
          }
        }, timeoutMs)
      }

      if (options?.signal) {
        const onAbort = () => {
          if (this.settle(requestId, undefined, `Agent UI request "${kind}" aborted`)) {
            this.onCancel?.(requestId)
          }
        }
        options.signal.addEventListener('abort', onAbort, { once: true })
        entry.cleanupAbort = () => options.signal?.removeEventListener('abort', onAbort)
      }

      this.pending.set(requestId, entry)

      try {
        this.emit({ requestId, kind, payload })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        this.settle(requestId, undefined, message)
      }
    })
  }

  resolve(requestId: string, result?: unknown, error?: string): boolean {
    return this.settle(requestId, result, error)
  }

  async confirm(
    payload: AgentUiConfirmPayload,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<AgentUiConfirmDecision> {
    try {
      const decision = await this.request<AgentUiConfirmDecision>(
        'confirm',
        payload as unknown as Record<string, unknown>,
        options,
      )
      if (decision === 'accept' || decision === 'allow_all' || decision === 'decline') {
        return decision
      }
      return 'decline'
    } catch {
      return 'decline'
    }
  }

  navigate(path: string, options?: { timeoutMs?: number }): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>('navigate', { path }, options)
  }

  inspectDom(
    op: 'query_dom' | 'get_computed_style' | 'get_dom_outline',
    args: Record<string, unknown>,
    options?: { timeoutMs?: number },
  ): Promise<unknown> {
    return this.request<unknown>('inspect-dom', { op, ...args }, options)
  }

  selectInstance(path: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>('select-instance', { path })
  }

  selectAccount(accountId: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>('select-account', { accountId })
  }

  renderPreview(
    payload: AgentUiRenderPreviewPayload,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<AgentUiRenderPreviewResult> {
    return this.request<AgentUiRenderPreviewResult>(
      'render-preview',
      payload as unknown as Record<string, unknown>,
      { timeoutMs: options?.timeoutMs ?? 20_000, signal: options?.signal },
    )
  }

  dispose(): void {
    for (const requestId of Array.from(this.pending.keys())) {
      if (this.settle(requestId, undefined, 'AgentRendererBridge disposed')) {
        this.onCancel?.(requestId)
      }
    }
  }

  private settle(requestId: string, result?: unknown, error?: string): boolean {
    const entry = this.pending.get(requestId)
    if (!entry) return false
    this.pending.delete(requestId)
    if (entry.timer !== undefined) clearTimeout(entry.timer)
    entry.cleanupAbort?.()
    if (error !== undefined) {
      entry.reject(new Error(error))
    } else {
      entry.resolve(result)
    }
    return true
  }
}
