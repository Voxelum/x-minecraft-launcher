import { useDebounceFn } from '@vueuse/core'

const isShown = ref(false)
const stack = shallowRef([] as SharedTooltipData[])
const blocked = ref(false)
const pending = [undefined as boolean | undefined]
const _setValue = useDebounceFn(() => {
  if (pending[0] === undefined) return
  isShown.value = pending[0]
  pending[0] = undefined
}, 100)
const setValue = (v: boolean) => {
  pending[0] = v
  _setValue()
}

export interface SharedTooltipData {
  text: string
  direction: 'top' | 'bottom' | 'left' | 'right'
  x: number
  y: number
  color: string
  items: Array<{ text: string; icon: string }> | undefined
  list: Array<string> | undefined
  el: WeakRef<HTMLElement> | undefined
}

/**
 * Drop entries whose owning element has been garbage-collected or detached
 * from the DOM. Without this prune, the v-shared-tooltip directive can leave
 * "zombie" entries on the stack — once they bubble to the top the tooltip
 * stays visible even though the user is no longer hovering anything.
 */
export function pruneTooltipStack() {
  const next: SharedTooltipData[] = []
  let changed = false
  for (const item of stack.value) {
    const el = item.el?.deref()
    if (el && el.isConnected) {
      next.push(item)
    } else {
      changed = true
    }
  }
  if (changed) {
    stack.value = next
  }
  return next
}

export function useSharedTooltipData() {
  return {
    isShown,
    stack,
    setValue,
    blocked,
    pruneStack: pruneTooltipStack,
  }
}

export function useBlockSharedTooltip() {
  const start = () => {
    blocked.value = true
    isShown.value = false
    stack.value = []
  }
  const end = () => {
    blocked.value = false
    isShown.value = false
    stack.value = []
  }
  return {
    start,
    end,
  }
}

/**
 * Grace period after the window is reactivated. Chromium may re-fire hover
 * on the element under the cursor when the window regains focus, popping the
 * tooltip back without the user hovering anything; a genuine hover arrives
 * with pointer motion, which cannot happen within this window.
 */
const REACTIVATION_GRACE_MS = 250
let suppressShowsUntil = 0

/**
 * Whether a hover-driven show may display the tooltip right now.
 *
 * Tooltips belong to the focused window: pointer events are delivered to
 * background windows too, so showing on a hover there would leave the
 * tooltip lingering forever when the user leaves via the keyboard -- a
 * stationary cursor delivers no mouseleave, the window was never focused so
 * no blur fires, and no visibilitychange follows. Also absorb the synthetic
 * hover re-fire on reactivation with a short grace period.
 */
export function hoverShowAllowed(): boolean {
  if (typeof document !== 'undefined' && !document.hasFocus()) return false
  return Date.now() >= suppressShowsUntil
}

/**
 * Leaving the window ends any hover. Chromium does not deliver mouseleave
 * when the window is deactivated under a stationary cursor (e.g. Alt-Tab
 * away), so a stack entry — and the tooltip — would survive the switch;
 * and on reactivation the browser re-fires hover on the element under the
 * cursor, popping the tooltip back without the mouse moving. Clear the
 * stack and cancel a scheduled show on deactivation; a genuine hover
 * re-creates the entry.
 */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const hideForDeactivation = () => {
    stack.value = []
    // Cancel a scheduled show so the debounce cannot re-display the
    // tooltip after this direct hide.
    pending[0] = undefined
    isShown.value = false
  }
  window.addEventListener('blur', hideForDeactivation)
  window.addEventListener('focus', () => {
    suppressShowsUntil = Date.now() + REACTIVATION_GRACE_MS
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hideForDeactivation()
    }
  })
  // Safety net for deactivations that deliver no event at all (focus
  // handoff quirks on some compositors): sweep a tooltip that outlives an
  // unfocused window instead of leaving it painted in the background.
  setInterval(() => {
    if (!document.hasFocus() && (isShown.value || stack.value.length > 0)) {
      hideForDeactivation()
    }
  }, 1000)
}

