import { describe, expect, test, vi } from 'vitest'

const socketMock = vi.hoisted(() => {
  const listeners = new Map<string, Array<(...args: any[]) => void>>()
  const instance = {
    on(event: string, fn: (...args: any[]) => void) {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
      return this
    },
    emit(event: string, ...args: any[]) {
      for (const fn of listeners.get(event) ?? []) {
        fn(...args)
      }
      return true
    },
    address: vi.fn(() => ({ address: '0.0.0.0', family: 'IPv4', port: 4445 })),
    addMembership: vi.fn(),
    setMulticastTTL: vi.fn(),
    setBroadcast: vi.fn(),
    bind: vi.fn(),
    close: vi.fn(),
  }
  return { instance, createSocket: vi.fn(() => instance) }
})

vi.mock('dgram', () => ({
  createSocket: socketMock.createSocket,
}))

import { MinecraftLanDiscover } from './lan'

describe('MinecraftLanDiscover', () => {
  test('emits error instead of throwing when addMembership fails on listening', () => {
    const err = Object.assign(new Error('addMembership EADDRNOTAVAIL'), { code: 'EADDRNOTAVAIL' })
    socketMock.instance.addMembership.mockImplementationOnce(() => {
      throw err
    })

    const discover = new MinecraftLanDiscover('udp4')
    const onError = vi.fn()
    discover.on('error', onError)

    expect(() => socketMock.instance.emit('listening')).not.toThrow()
    expect(onError).toHaveBeenCalledWith(err)
    expect(discover.isReady).toBe(false)
  })
})
