import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  clearAgentBubbles,
  dismissAgentBubble,
  pauseAgentBubble,
  pushAgentBubble,
  resumeAgentBubble,
  setAgentBubbleStackPinned,
  useAgentBubbles,
} from './bubbles'

describe('agent speech bubbles store', () => {
  afterEach(() => {
    clearAgentBubbles()
    setAgentBubbleStackPinned(false)
    vi.useRealTimers()
  })

  test('pushes newest to the bottom, caps stack at 4, and auto-fades when unpinned', () => {
    vi.useFakeTimers()
    const { bubbles } = useAgentBubbles()

    for (let i = 1; i <= 5; i++) {
      pushAgentBubble({ id: `b${i}`, text: `Message ${i}`, durationMs: 4000 })
    }
    expect(bubbles.value.map(b => b.id)).toEqual(['b2', 'b3', 'b4', 'b5'])

    vi.advanceTimersByTime(4100)
    expect(bubbles.value).toHaveLength(0)
  })

  test('pinning pauses auto-fade across the whole stack and unpinning staggers fade-out oldest-first', () => {
    vi.useFakeTimers()
    const { bubbles } = useAgentBubbles()

    pushAgentBubble({ id: 'old', text: 'Older notice', durationMs: 5000 })
    pushAgentBubble({ id: 'new', text: 'Latest notice', durationMs: 5000 })

    setAgentBubbleStackPinned(true)
    vi.advanceTimersByTime(20_000)
    expect(bubbles.value.map(b => b.id)).toEqual(['old', 'new'])

    setAgentBubbleStackPinned(false)
    vi.advanceTimersByTime(3600)
    expect(bubbles.value.map(b => b.id)).toEqual(['new'])

    vi.advanceTimersByTime(2000)
    expect(bubbles.value).toHaveLength(0)
  })

  test('pause/resume and manual dismiss work per bubble', () => {
    vi.useFakeTimers()
    const { bubbles } = useAgentBubbles()

    pushAgentBubble({ id: 'hover', text: 'Hovered bubble', durationMs: 3000 })
    pauseAgentBubble('hover')
    vi.advanceTimersByTime(10_000)
    expect(bubbles.value).toHaveLength(1)

    resumeAgentBubble('hover')
    vi.advanceTimersByTime(3100)
    expect(bubbles.value).toHaveLength(0)

    pushAgentBubble({ id: 'close-me', text: 'Dismiss me', durationMs: 8000 })
    dismissAgentBubble('close-me')
    expect(bubbles.value).toHaveLength(0)
  })
})
