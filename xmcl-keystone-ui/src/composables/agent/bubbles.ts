import type { AgentBubblePayload } from '@xmcl/runtime-api'
import { readonly, ref } from 'vue'

export interface ActiveAgentBubble extends AgentBubblePayload {
  /** Remaining duration timer id for auto-fade */
  timerId?: ReturnType<typeof setTimeout>
  /** Whether auto-fade is currently paused (hovered) */
  paused?: boolean
  /** Timestamp when the current auto-fade timer started (for gradual opacity decay) */
  fadeStartedAt: number
  /** Duration of the current auto-fade cycle in ms */
  fadeDurationMs: number
}

const MAX_VISIBLE_BUBBLES = 4
const DEFAULT_BUBBLE_DURATION_MS = 7000

const bubbles = ref<ActiveAgentBubble[]>([])
const stackPinned = ref(false)

function scheduleDismiss(id: string, durationMs: number) {
  if (stackPinned.value) return
  const item = bubbles.value.find(b => b.id === id)
  if (!item || item.paused) return
  if (item.timerId) clearTimeout(item.timerId)
  const effectiveDuration = Math.max(2000, durationMs)
  item.fadeStartedAt = Date.now()
  item.fadeDurationMs = effectiveDuration
  item.timerId = setTimeout(() => {
    dismissAgentBubble(id)
  }, effectiveDuration)
}

export function pushAgentBubble(payload: Omit<AgentBubblePayload, 'id' | 'timestamp'> & { id?: string; timestamp?: number }) {
  const text = payload.text.trim()
  if (!text) return
  const id = payload.id || `bubble-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const durationMs = payload.durationMs ?? DEFAULT_BUBBLE_DURATION_MS
  const now = payload.timestamp ?? Date.now()

  // Replace if identical id already exists
  const existingIdx = bubbles.value.findIndex(b => b.id === id)
  if (existingIdx !== -1) {
    const old = bubbles.value[existingIdx]
    if (old?.timerId) clearTimeout(old.timerId)
    bubbles.value.splice(existingIdx, 1)
  }

  const entry: ActiveAgentBubble = {
    ...payload,
    id,
    text,
    tone: payload.tone ?? 'chat',
    durationMs,
    timestamp: now,
    fadeStartedAt: now,
    fadeDurationMs: Math.max(2000, durationMs),
  }

  // Push newest to the bottom of the stack; older bubbles are pushed upward
  bubbles.value = [...bubbles.value, entry]
  while (bubbles.value.length > MAX_VISIBLE_BUBBLES) {
    const removed = bubbles.value.shift()
    if (removed?.timerId) clearTimeout(removed.timerId)
  }

  scheduleDismiss(id, durationMs)
}

export function dismissAgentBubble(id: string) {
  const idx = bubbles.value.findIndex(b => b.id === id)
  if (idx === -1) return
  const [removed] = bubbles.value.splice(idx, 1)
  if (removed?.timerId) clearTimeout(removed.timerId)
}

export function pauseAgentBubble(id: string) {
  const item = bubbles.value.find(b => b.id === id)
  if (!item) return
  item.paused = true
  if (item.timerId) {
    clearTimeout(item.timerId)
    item.timerId = undefined
  }
}

export function resumeAgentBubble(id: string) {
  const item = bubbles.value.find(b => b.id === id)
  if (!item || !item.paused) return
  item.paused = false
  scheduleDismiss(id, Math.min(item.durationMs ?? DEFAULT_BUBBLE_DURATION_MS, 4500))
}

/** Pin all bubbles (e.g. while hovered or actively typing in the quick-reply box). */
export function setAgentBubbleStackPinned(pinned: boolean) {
  stackPinned.value = pinned
  if (pinned) {
    for (const item of bubbles.value) {
      if (item.timerId) {
        clearTimeout(item.timerId)
        item.timerId = undefined
      }
    }
  } else {
    // Stagger fade-out from oldest to newest so older messages drift out first
    bubbles.value.forEach((item, index) => {
      if (!item.paused) {
        const stagger = 3500 + index * 1400
        scheduleDismiss(item.id, Math.min(item.durationMs ?? DEFAULT_BUBBLE_DURATION_MS, stagger))
      }
    })
  }
}

export function clearAgentBubbles() {
  for (const item of bubbles.value) {
    if (item.timerId) clearTimeout(item.timerId)
  }
  bubbles.value = []
}

export function useAgentBubbles() {
  return {
    bubbles: readonly(bubbles),
    pinned: readonly(stackPinned),
    push: pushAgentBubble,
    dismiss: dismissAgentBubble,
    pause: pauseAgentBubble,
    resume: resumeAgentBubble,
    setPinned: setAgentBubbleStackPinned,
    clear: clearAgentBubbles,
  }
}
