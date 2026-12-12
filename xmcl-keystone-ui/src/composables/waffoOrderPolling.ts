import { useService } from '@/composables'
import { isWaffoCheckoutUrl } from '@/util/multiplayerTogether'
import { useEventListener } from '@vueuse/core'
import { XmclAccountServiceKey, type XmclTogetherOrder } from '@xmcl/runtime-api'

export type PendingWaffoOrderKind = 'top_up' | 'together_home' | 'dedicated_starter_pack'

export interface StoredPendingWaffoOrder {
  orderId: string
  kind: PendingWaffoOrderKind
  startedAt: number
  approvalUrl?: string
  metadata?: Record<string, string>
}

const STORAGE_KEY = 'xmcl.pendingWaffoOrder.v1'
const POLL_INTERVAL_MS = 3000
const MAX_POLL_DURATION_MS = 15 * 60 * 1000

export function readStoredPendingWaffoOrder(): StoredPendingWaffoOrder | undefined {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as StoredPendingWaffoOrder
    if (!parsed || typeof parsed.orderId !== 'string' || !parsed.orderId) return undefined
    if (Date.now() - (parsed.startedAt || 0) > MAX_POLL_DURATION_MS) {
      sessionStorage.removeItem(STORAGE_KEY)
      return undefined
    }
    return parsed
  } catch {
    return undefined
  }
}

export function writeStoredPendingWaffoOrder(value: StoredPendingWaffoOrder | undefined): void {
  try {
    if (!value) {
      sessionStorage.removeItem(STORAGE_KEY)
    } else {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    }
  } catch {
    // sessionStorage unavailable
  }
}

export function openValidatedWaffoCheckout(approvalUrl: string | undefined): void {
  if (!approvalUrl || !isWaffoCheckoutUrl(approvalUrl)) {
    throw new Error('Invalid Waffo checkout URL')
  }
  window.open(approvalUrl, '_blank')
}

export function useWaffoOrderPolling(options?: {
  onSettled?: (order: XmclTogetherOrder, pending: StoredPendingWaffoOrder) => void | Promise<void>
  onTick?: (order: XmclTogetherOrder, pending: StoredPendingWaffoOrder) => void | Promise<void>
}) {
  const accountService = useService(XmclAccountServiceKey)
  const order = shallowRef<XmclTogetherOrder>()
  const pendingMeta = shallowRef<StoredPendingWaffoOrder | undefined>(readStoredPendingWaffoOrder())
  const polling = ref(false)
  let timer: ReturnType<typeof setInterval> | undefined
  let checking = false

  function stopPolling() {
    if (timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
    polling.value = false
  }

  function clearPending() {
    stopPolling()
    pendingMeta.value = undefined
    writeStoredPendingWaffoOrder(undefined)
  }

  async function checkNow(): Promise<XmclTogetherOrder | undefined> {
    const current = pendingMeta.value
    if (!current || checking) return order.value
    if (Date.now() - current.startedAt > MAX_POLL_DURATION_MS) {
      clearPending()
      return order.value
    }
    checking = true
    try {
      const latest = await accountService.getTogetherOrder(current.orderId)
      order.value = latest
      await options?.onTick?.(latest, current)
      const isStarterPackStillFulfilling =
        current.kind === 'dedicated_starter_pack' &&
        latest.status === 'completed' &&
        !latest.fulfillment
      if (latest.status !== 'pending' && !isStarterPackStillFulfilling) {
        clearPending()
        await options?.onSettled?.(latest, current)
      }
      return latest
    } catch {
      return order.value
    } finally {
      checking = false
    }
  }

  function startPolling() {
    if (timer !== undefined || !pendingMeta.value) return
    polling.value = true
    timer = setInterval(() => {
      void checkNow()
    }, POLL_INTERVAL_MS)
  }

  function trackOrder(
    newOrder: XmclTogetherOrder,
    kind: PendingWaffoOrderKind,
    metadata?: Record<string, string>,
  ) {
    order.value = newOrder
    if (newOrder.status === 'pending') {
      const stored: StoredPendingWaffoOrder = {
        orderId: newOrder.orderId,
        kind,
        startedAt: Date.now(),
        approvalUrl: newOrder.approvalUrl,
        metadata,
      }
      pendingMeta.value = stored
      writeStoredPendingWaffoOrder(stored)
      startPolling()
    } else {
      clearPending()
    }
  }

  function reopenCheckout() {
    const url = order.value?.approvalUrl || pendingMeta.value?.approvalUrl
    if (url) {
      openValidatedWaffoCheckout(url)
    }
  }

  useEventListener(window, 'focus', () => {
    if (pendingMeta.value) void checkNow()
  })

  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible' && pendingMeta.value) {
      void checkNow()
    }
  })

  onMounted(() => {
    if (pendingMeta.value) {
      startPolling()
      void checkNow()
    }
  })

  onUnmounted(() => {
    stopPolling()
  })

  return {
    order,
    pendingMeta,
    polling,
    trackOrder,
    checkNow,
    clearPending,
    reopenCheckout,
  }
}
