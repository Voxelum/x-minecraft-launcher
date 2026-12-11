import type { AgentBubblePayload } from '@xmcl/runtime-api'
import { readonly, ref } from 'vue'

export interface ActiveAgentBubble extends AgentBubblePayload {
  /** Remaining duration timer id for auto-fade */
  timerId?: ReturnType<typeof setTimeout>
  /** Whether the user is hovering this bubble (pauses auto-fade) */
  paused?: boolean
}

const MAX_VISIBLE_BUBBLES = 4
const DEFAULT_BUBBLE_DURATION_MS = 7000

const bubbles = ref<ActiveAgentBubble[]>([])

function scheduleDismiss(id: string, durationMs: number) {
  const item = bubbles.value.find(b => b.id === id)
  if (!item) return
  if (item.timerId) clearTimeout(item.timerId)
  item.timerId = setTimeout(() => {
    dismissAgentBubble(id)
  }, Math.max(2000, durationMs))
}

export function pushAgentBubble(payload: Omit<AgentBubblePayload, 'id' | 'timestamp'> & { id?: string; timestamp?: number }) {
  const text = payload.text.trim()
  if (!text) return
  const id = payload.id || `bubble-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const durationMs = payload.durationMs ?? DEFAULT_BUBBLE_DURATION_MS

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
    timestamp: payload.timestamp ?? Date.now(),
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

export function clearAgentBubbles() {
  for (const item of bubbles.value) {
    if (item.timerId) clearTimeout(item.timerId)
  }
  bubbles.value = []
}

export function useAgentBubbles() {
  return {
    bubbles: readonly(bubbles),
    push: pushAgentBubble,
    dismiss: dismissAgentBubble,
    pause: pauseAgentBubble,
    resume: resumeAgentBubble,
    clear: clearAgentBubbles,
  }
}
