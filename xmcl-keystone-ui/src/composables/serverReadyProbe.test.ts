import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  READY_PROBE_FALLBACK_MS,
  READY_PROBE_INTERVAL_MS,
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

  it('keeps polling at the interval until the server answers', async () => {
    const onReady = vi.fn()
    let online = false
    const isOnline = vi.fn().mockImplementation(async () => online)
    const probe = useServerReadyProbe({ isOnline, isActive: () => true, onReady })

    probe.start()
    await vi.advanceTimersByTimeAsync(READY_PROBE_INTERVAL_MS - 1)
    expect(onReady).not.toHaveBeenCalled()
    expect(isOnline).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    expect(isOnline).toHaveBeenCalledTimes(2)

    online = true
    await vi.advanceTimersByTimeAsync(READY_PROBE_INTERVAL_MS)
    expect(isOnline).toHaveBeenCalledTimes(3)
    expect(onReady).toHaveBeenCalledTimes(1)

    // Ready means the probe stopped scheduling itself.
    await vi.advanceTimersByTimeAsync(READY_PROBE_INTERVAL_MS * 3)
    expect(isOnline).toHaveBeenCalledTimes(3)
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
    // Attempts at t=0..4s fail silently; the attempt landing on the 5s
    // deadline flips readiness via the fallback.
    await vi.advanceTimersByTimeAsync(5_000)
    expect(isOnline).toHaveBeenCalledTimes(6)
    expect(onReady).toHaveBeenCalledTimes(1)

    // Fallback ended the probe.
    await vi.advanceTimersByTimeAsync(10_000)
    expect(isOnline).toHaveBeenCalledTimes(6)
  })

  it('uses the default fallback window', async () => {
    const onReady = vi.fn()
    const isOnline = vi.fn().mockResolvedValue(false)
    const probe = useServerReadyProbe({ isOnline, isActive: () => true, onReady })

    probe.start()
    // The attempt landing on the 30s deadline triggers the fallback.
    await vi.advanceTimersByTimeAsync(READY_PROBE_FALLBACK_MS)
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
