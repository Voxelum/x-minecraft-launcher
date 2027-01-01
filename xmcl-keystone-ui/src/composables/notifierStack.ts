import type { LocalNotification } from './notifier'

/** Visible stack window size; older entries collapse into the "+N more" chip. */
export const NOTIFIER_STACK_CAP = 3

export type NotifierStackSlice = {
  /** Newest-first view window of the queue. */
  visible: LocalNotification[]
  /** Entries older than the window, collapsed behind the overflow chip. */
  hiddenCount: number
}

/**
 * Project the notification queue onto the visible stack window (newest first,
 * matching the old one-at-a-time "newest wins" semantics) plus the count of
 * older entries collapsed behind the overflow chip. Pure so the renderer and
 * the tests share one rule; the queue stays the single source of truth.
 */
export function visibleSlice(queue: LocalNotification[], cap = NOTIFIER_STACK_CAP): NotifierStackSlice {
  const visible = queue.slice(-Math.max(1, cap)).reverse()
  return { visible, hiddenCount: Math.max(0, queue.length - visible.length) }
}