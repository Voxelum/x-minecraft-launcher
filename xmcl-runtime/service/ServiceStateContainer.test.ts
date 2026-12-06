import { EventEmitter } from 'events'
import { describe, expect, test, vi } from 'vitest'
import type { Client } from '~/app'
import { ServiceStateContainer } from './ServiceStateContainer'

class TestState {
  value = 0

  valueSet(value: number) {
    this.value = value
  }
}

function createClient() {
  const emitter = new EventEmitter()
  return Object.assign(emitter, {
    isDestroyed: vi.fn(() => false),
    send: vi.fn(),
  }) satisfies Client & EventEmitter
}

describe(ServiceStateContainer, () => {
  test('removes the client destroyed listener when the state is untracked', async () => {
    const client = createClient()
    const disposer = vi.fn()
    const unregister = vi.fn()
    const container = new ServiceStateContainer('test', unregister, {
      factory: async () => [new TestState(), disposer],
    })
    await container.promise

    container.track(client)
    expect(client.listenerCount('destroyed')).toBe(1)

    expect(container.untrack(client)).toBe(true)
    expect(client.listenerCount('destroyed')).toBe(0)
    expect(disposer).toHaveBeenCalledOnce()
    expect(unregister).toHaveBeenCalledWith('test')
  })

  test('removes tracked client listeners when destroyed directly', async () => {
    const client = createClient()
    const disposer = vi.fn()
    const unregister = vi.fn()
    const container = new ServiceStateContainer('test', unregister, {
      factory: async () => [new TestState(), disposer],
    })
    await container.promise
    container.track(client)

    container.destroy()
    container.destroy()

    expect(client.listenerCount('destroyed')).toBe(0)
    expect(disposer).toHaveBeenCalledOnce()
    expect(unregister).toHaveBeenCalledOnce()
  })

  test('does not register an already destroyed client', () => {
    const client = createClient()
    const container = new ServiceStateContainer('test', vi.fn(), { instance: new TestState() })
    client.isDestroyed.mockReturnValue(true)

    container.track(client)

    expect(client.listenerCount('destroyed')).toBe(0)
    expect(client.listenerCount('renderer-disconnected')).toBe(0)
  })

  test('untracks a destroyed client from all containers on commit without interrupting live clients', async () => {
    const destroyed = createClient()
    const live = createClient()
    const disposer = vi.fn()
    const first = new ServiceStateContainer('first', vi.fn(), { instance: new TestState() })
    const second = new ServiceStateContainer('second', vi.fn(), { factory: async () => [new TestState(), disposer] })
    await second.promise
    first.track(destroyed)
    first.track(live)
    second.track(destroyed)
    // Model a commit before the destruction event was delivered.
    destroyed.isDestroyed.mockReturnValue(true)
    destroyed.send.mockImplementation(() => { throw new TypeError('Object has been destroyed') })

    await first.commit('valueSet', 42)

    expect(first.state?.value).toBe(42)
    expect(live.send).toHaveBeenCalledWith('commit', 'first', 'valueSet', 42)
    expect(destroyed.send).not.toHaveBeenCalled()
    expect(destroyed.listenerCount('destroyed')).toBe(0)
    expect(destroyed.listenerCount('renderer-disconnected')).toBe(0)
    expect(disposer).toHaveBeenCalledOnce()
  })

  test('does not notify a client disconnected during the same commit broadcast', async () => {
    const live = createClient()
    const disconnected = createClient()
    const container = new ServiceStateContainer('test', vi.fn(), { instance: new TestState() })
    live.send.mockImplementation(() => disconnected.emit('renderer-disconnected'))
    container.track(live)
    container.track(disconnected)

    await container.commit('valueSet', 42)

    expect(disconnected.send).not.toHaveBeenCalled()
    expect(disconnected.listenerCount('destroyed')).toBe(0)
  })

  test('removes consecutive destroyed clients during validation without skipping live clients', async () => {
    const first = createClient()
    const second = createClient()
    const live = createClient()
    const container = new ServiceStateContainer('test', vi.fn(), { instance: new TestState() })
    container.track(first)
    container.track(second)
    container.track(live)
    first.isDestroyed.mockReturnValue(true)
    second.isDestroyed.mockReturnValue(true)

    await expect(container.doAsyncOperation(Promise.resolve(42))).resolves.toBe(42)

    expect(first.send).not.toHaveBeenCalled()
    expect(second.send).not.toHaveBeenCalled()
    expect(first.listenerCount('destroyed')).toBe(0)
    expect(second.listenerCount('destroyed')).toBe(0)
    expect(live.send.mock.calls).toEqual([
      ['state-validating', { id: 'test', semaphore: 1 }],
      ['state-validating', { id: 'test', semaphore: 0 }],
    ])
  })

  test('shares one destroyed listener between containers for the same client', async () => {
    const client = createClient()
    const firstDisposer = vi.fn()
    const secondDisposer = vi.fn()
    const first = new ServiceStateContainer('first', vi.fn(), {
      factory: async () => [new TestState(), firstDisposer],
    })
    const second = new ServiceStateContainer('second', vi.fn(), {
      factory: async () => [new TestState(), secondDisposer],
    })
    await Promise.all([first.promise, second.promise])

    first.track(client)
    second.track(client)
    expect(client.listenerCount('destroyed')).toBe(1)

    client.emit('destroyed')

    expect(client.listenerCount('destroyed')).toBe(0)
    expect(firstDisposer).toHaveBeenCalledOnce()
    expect(secondDisposer).toHaveBeenCalledOnce()
  })
})