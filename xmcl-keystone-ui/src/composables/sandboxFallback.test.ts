import { expect, it, vi } from 'vitest'
import { createSandboxFallbackQueue } from './sandboxFallback'
import { finishInteractiveLaunch } from './sandboxLaunch'

const req = (id: string) => ({ id, expiresAt: Date.now() + 300_000, reason: 'module-missing' as const, instance: id })
it('renders successive requests independently; one answer cannot grant another launch', async () => {
  const q = createSandboxFallbackQueue()
  const signal = new AbortController().signal
  const a = q.ask(req('a'), signal), b = q.ask(req('b'), signal)
  q.answer('b', true)
  expect(q.active.value?.id).toBe('a')
  q.answer('a', true)
  expect(q.active.value?.id).toBe('b')
  q.answer('a', true)
  q.answer('b', false)
  await expect(Promise.all([a, b])).resolves.toEqual([true, false])
  expect(q.active.value).toBeUndefined()
})
it('aborting a queued request does not hide the first; teardown refuses remaining requests', async () => {
  const q = createSandboxFallbackQueue()
  const c = new AbortController()
  const a = q.ask(req('a'), new AbortController().signal), b = q.ask(req('b'), c.signal)
  c.abort()
  await expect(b).resolves.toBe(false)
  expect(q.active.value?.id).toBe('a')
  q.clear()
  await expect(a).resolves.toBe(false)
  await expect(q.ask(req('c'), c.signal)).resolves.toBe(false)
})
it('normal launch never asks, and a failed presenter drops the original continuation', async () => {
  const ask = vi.fn().mockRejectedValue(Error('closed')), answer = vi.fn()
  await expect(finishInteractiveLaunch(25, ask, answer)).resolves.toBe(25)
  expect(ask).not.toHaveBeenCalled()
  await expect(finishInteractiveLaunch({ requestId: 'a', expiresAt: Date.now() + 300_000, reason: 'init-failed' }, ask, answer)).rejects.toThrow('closed')
  expect(answer).toHaveBeenCalledExactlyOnceWith('a', false)
})

it('expires queued and visible decisions without accepting either', async () => {
  vi.useFakeTimers()
  try {
    const q = createSandboxFallbackQueue(), signal = new AbortController().signal
    const a = q.ask({ ...req('a'), expiresAt: Date.now() + 100 }, signal)
    const b = q.ask({ ...req('b'), expiresAt: Date.now() + 25 }, signal)
    await vi.advanceTimersByTimeAsync(25)
    await expect(b).resolves.toBe(false)
    expect(q.active.value?.id).toBe('a')
    await vi.advanceTimersByTimeAsync(75)
    await expect(a).resolves.toBe(false)
    expect(q.active.value).toBeUndefined()
  } finally { vi.useRealTimers() }
})
