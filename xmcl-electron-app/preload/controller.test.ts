import type { WindowController } from '@xmcl/runtime-api'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => void>(),
  controller: undefined as WindowController | undefined,
}))

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (_name: string, controller: WindowController) => { mocks.controller = controller },
  },
  ipcRenderer: {
    on: (channel: string, handler: (...args: unknown[]) => void) => { mocks.handlers.set(channel, handler) },
    invoke: vi.fn(),
  },
  clipboard: { writeText: vi.fn() },
  webUtils: { getPathForFile: vi.fn() },
}))

describe('Big Picture tray event', () => {
  beforeEach(async () => {
    vi.resetModules()
    mocks.handlers.clear()
    mocks.controller = undefined
    await import('./controller')
  })

  it('delivers an event received before the renderer subscribes', () => {
    mocks.handlers.get('enter-big-picture')?.()
    const listener = vi.fn()
    mocks.controller!.on('enter-big-picture', listener)
    expect(listener).toHaveBeenCalledOnce()

    const laterListener = vi.fn()
    mocks.controller!.on('enter-big-picture', laterListener)
    expect(laterListener).not.toHaveBeenCalled()
  })

  it('delivers subsequent events to the registered listener', () => {
    const listener = vi.fn()
    mocks.controller!.once('enter-big-picture', listener)
    mocks.handlers.get('enter-big-picture')?.()
    mocks.handlers.get('enter-big-picture')?.()
    expect(listener).toHaveBeenCalledOnce()
  })
})
