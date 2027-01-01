import { expect, it, vi } from 'vitest'
import { pollStatus } from './pollStatus'

it('accepts a slow status without overlapping polls', async () => {
  vi.useFakeTimers()
  try {
    const refresh = vi.fn(() => new Promise<void>(resolve => setTimeout(resolve, 650)))
    const done = vi.fn()
    pollStatus(refresh, () => true, done)
    await vi.advanceTimersByTimeAsync(900)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(done).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})
