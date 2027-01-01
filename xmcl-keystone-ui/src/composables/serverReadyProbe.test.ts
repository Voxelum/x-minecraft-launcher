import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  READY_PROBE_FALLBACK_MS,
  READY_PROBE_INTERVAL_MS,
  READY_PROBE_MAX_INTERVAL_MS,
  useServerReadyProbe,
} from './serverReadyProbe'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('useServerReadyProbe', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('confirms readiness as soon as a ping succeeds', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(true)
    const probe = useServerReadyProbe({ isOnline, isActive: () => true, onReady })

    probe.start()
    // The first attempt is immediate.
    await vi.advanceTimersByTimeAsync(0)
    expect(onReady).toHaveBeenCalledTimes(1)
    expect(isOnline).toHaveBeenCalledTimes(1)
  })

  it('backs off between attempts until the server answers', async () => {
    const onReady = vi.fn()
    let online = false
    const isOnline = vi.fn().mockImplementation(async () => online)
    const probe = useServerReadyProbe({ isOnline, isActive: () => true, onReady })

    probe.start()
    // The first attempt is immediate; the first retry keeps the base interval.
    await vi.advanceTimersByTimeAsync(READY_PROBE_INTERVAL_MS - 1)
    expect(onReady).not.toHaveBeenCalled()
    expect(isOnline).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    expect(isOnline).toHaveBeenCalledTimes(2)

    // The second retry doubles the gap.
    online = true
    await vi.advanceTimersByTimeAsync(READY_PROBE_INTERVAL_MS)
    expect(isOnline).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(READY_PROBE_INTERVAL_MS)
    expect(isOnline).toHaveBeenCalledTimes(3)
    expect(onReady).toHaveBeenCalledTimes(1)

    // Ready means the probe stopped scheduling itself.
    await vi.advanceTimersByTimeAsync(READY_PROBE_MAX_INTERVAL_MS * 3)
    expect(isOnline).toHaveBeenCalledTimes(3)
  })

  it('caps the backoff at the maximum interval', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(false)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      intervalMs: 1_000,
      maxIntervalMs: 2_500,
      fallbackMs: 60_000,
    })

    probe.start()
    // Gaps: 1s (base), 2s (double), then the 2.5s cap.
    await vi.advanceTimersByTimeAsync(1_000)
    expect(isOnline).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(isOnline).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(2_500)
    expect(isOnline).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(2_500)
    expect(isOnline).toHaveBeenCalledTimes(5)
  })

  it('resets the backoff when the probe restarts', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(false)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      intervalMs: 1_000,
      fallbackMs: 60_000,
    })

    probe.start()
    // t=0 first attempt fails; t=1s second attempt fails; the next retry
    // would be backed off to t=3s, but a restart supersedes it.
    await vi.advanceTimersByTimeAsync(1_000)
    expect(isOnline).toHaveBeenCalledTimes(2)
    probe.stop()
    probe.start()
    // The fresh run probes immediately and its first retry keeps the base gap.
    expect(isOnline).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(isOnline).toHaveBeenCalledTimes(4)
  })

  it('waits the initial grace before the first attempt', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(true)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      initialDelayMs: 2_000,
    })

    probe.start()
    // No ping leaves before the grace elapses.
    await vi.advanceTimersByTimeAsync(1_999)
    expect(isOnline).toHaveBeenCalledTimes(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(isOnline).toHaveBeenCalledTimes(1)
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it('applies the initial grace only to the first attempt', async () => {
    const onReady = vi.fn()
    let online = false
    const isOnline = vi.fn().mockImplementation(async () => online)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      initialDelayMs: 1_000,
      intervalMs: 1_000,
    })

    probe.start()
    // t=1s: the first (grace-delayed) attempt fails.
    await vi.advanceTimersByTimeAsync(1_000)
    expect(isOnline).toHaveBeenCalledTimes(1)
    // The retry uses the normal backoff (base interval), not another grace.
    online = true
    await vi.advanceTimersByTimeAsync(1_000)
    expect(isOnline).toHaveBeenCalledTimes(2)
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it('stop() during the initial grace prevents the first ping', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(true)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      initialDelayMs: 2_000,
    })

    probe.start()
    await vi.advanceTimersByTimeAsync(1_000)
    probe.stop()
    // The grace timer still fires, but the superseded generation bails before
    // pinging.
    await vi.advanceTimersByTimeAsync(5_000)
    expect(isOnline).toHaveBeenCalledTimes(0)
    expect(onReady).not.toHaveBeenCalled()
  })

  it('honors a custom interval', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(false)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      intervalMs: 500,
    })

    probe.start()
    await vi.advanceTimersByTimeAsync(499)
    expect(isOnline).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(isOnline).toHaveBeenCalledTimes(2)
  })

  it('falls back to log-only readiness when the probe never gets an answer', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(false)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      intervalMs: 1_000,
      fallbackMs: 5_000,
    })

    probe.start()
    // Attempts at t=0s, 1s and 3s fail (the gap backs off 1s -> 2s -> 4s);
    // the attempt landing past the 5s deadline (t=7s) flips readiness.
    await vi.advanceTimersByTimeAsync(7_000)
    expect(isOnline).toHaveBeenCalledTimes(4)
    expect(onReady).toHaveBeenCalledTimes(1)

    // Fallback ended the probe.
    await vi.advanceTimersByTimeAsync(10_000)
    expect(isOnline).toHaveBeenCalledTimes(4)
  })

  it('uses the default fallback window', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(false)
    const probe = useServerReadyProbe({ isOnline, isActive: () => true, onReady })

    probe.start()
    // With the backoff (1.5s, 3s, 6s, then the 10s cap) the attempts land at
    // t=0, 1.5, 4.5, 10.5, 20.5 and the first one past the 30s deadline is
    // at t=30.5s, which triggers the fallback.
    await vi.advanceTimersByTimeAsync(READY_PROBE_FALLBACK_MS + 1_000)
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it('aborts silently once the server is no longer active', async () => {
    const onReady = vi.fn()
    let active = true
    const isOnline = vi.fn().mockResolvedValue(false)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => active,
      onReady,
      intervalMs: 1_000,
      fallbackMs: 60_000,
    })

    probe.start()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(isOnline).toHaveBeenCalledTimes(2)

    active = false
    await vi.advanceTimersByTimeAsync(60_000)
    expect(isOnline).toHaveBeenCalledTimes(2)
    expect(onReady).not.toHaveBeenCalled()
  })

  it('treats a rejected probe as not-online and keeps polling', async () => {
    const onReady = vi.fn()
    const isOnline = vi
      .fn()
      .mockRejectedValueOnce(new Error('ipc exploded'))
      .mockResolvedValue(true)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      intervalMs: 1_000,
    })

    probe.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(onReady).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it('stop() invalidates an in-flight probe', async () => {
    const onReady = vi.fn()
    const flight = deferred<boolean>()
    const isOnline = vi.fn().mockReturnValue(flight.promise)
    const probe = useServerReadyProbe({ isOnline, isActive: () => true, onReady })

    probe.start()
    // The first ping is still in flight when the server is stopped.
    probe.stop()
    flight.resolve(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(onReady).not.toHaveBeenCalled()
  })

  it('a restarted probe supersedes the in-flight one', async () => {
    const onReady = vi.fn()
    const first = deferred<boolean>()
    const second = deferred<boolean>()
    const isOnline = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const probe = useServerReadyProbe({ isOnline, isActive: () => true, onReady })

    probe.start()
    // Restart while the first ping is in flight (e.g. process restarted).
    probe.start()
    expect(isOnline).toHaveBeenCalledTimes(2)

    // The stale first probe resolves late and must not flip readiness.
    first.resolve(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(onReady).not.toHaveBeenCalled()

    second.resolve(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(onReady).toHaveBeenCalledTimes(1)
  })

  it('stop() cancels a scheduled follow-up probe', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(false)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      intervalMs: 1_000,
      fallbackMs: 60_000,
    })

    probe.start()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(isOnline).toHaveBeenCalledTimes(2)
    probe.stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(isOnline).toHaveBeenCalledTimes(2)
    expect(onReady).not.toHaveBeenCalled()
  })

  it('isProbing() tracks the whole probe lifecycle', async () => {
    const onReady = vi.fn()
    const flight = deferred<boolean>()
    const isOnline = vi.fn().mockReturnValue(flight.promise)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      intervalMs: 1_000,
    })

    expect(probe.isProbing()).toBe(false)
    probe.start()
    // The ping is in flight.
    expect(probe.isProbing()).toBe(true)
    flight.resolve(false)
    await vi.advanceTimersByTimeAsync(0)
    // Waiting for the next scheduled attempt.
    expect(probe.isProbing()).toBe(true)

    probe.stop()
    expect(probe.isProbing()).toBe(false)
  })

  it('isProbing() clears once readiness is confirmed', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(true)
    const probe = useServerReadyProbe({ isOnline, isActive: () => true, onReady })

    probe.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(onReady).toHaveBeenCalledTimes(1)
    expect(probe.isProbing()).toBe(false)
  })

  it('start() after stop() probes again even if the previous ping was in flight', async () => {
    const onReady = vi.fn()
    const first = deferred<boolean>()
    const second = deferred<boolean>()
    const isOnline = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const probe = useServerReadyProbe({ isOnline, isActive: () => true, onReady })

    probe.start()
    expect(probe.isProbing()).toBe(true)
    probe.stop()
    expect(probe.isProbing()).toBe(false)
    probe.start()
    expect(isOnline).toHaveBeenCalledTimes(2)
    expect(probe.isProbing()).toBe(true)

    // The stale first ping must not resurrect the stopped probe.
    first.resolve(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(onReady).not.toHaveBeenCalled()
    expect(probe.isProbing()).toBe(true)

    second.resolve(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(onReady).toHaveBeenCalledTimes(1)
    expect(probe.isProbing()).toBe(false)
  })

  it('caps a never-settling attempt so the fallback still flips readiness', async () => {
    const onReady = vi.fn()
    const hang = deferred<boolean>()
    const isOnline = vi.fn().mockReturnValue(hang.promise)
    const probe = useServerReadyProbe({
      isOnline,
      isActive: () => true,
      onReady,
      intervalMs: 1_000,
      attemptTimeoutMs: 2_000,
      fallbackMs: 5_000,
    })

    probe.start()
    // t=0: the first attempt hangs; the cap counts it offline at t=2s.
    await vi.advanceTimersByTimeAsync(2_000)
    expect(onReady).not.toHaveBeenCalled()
    expect(isOnline).toHaveBeenCalledTimes(1)
    // The loop keeps polling instead of freezing on the hung ping.
    await vi.advanceTimersByTimeAsync(1_000)
    expect(isOnline).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2_000)
    // t=5s: the second capped attempt lands exactly on the fallback deadline.
    expect(onReady).toHaveBeenCalledTimes(1)
  })
})
