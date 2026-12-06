import type { WebContents } from 'electron'
import { EventEmitter } from 'events'
import { describe, expect, test, vi } from 'vitest'
import { getElectronClient } from './ElectronClient'

function createContents() {
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: vi.fn(() => false),
    send: vi.fn(),
  })
  return { contents, client: getElectronClient(contents as unknown as WebContents) }
}

describe(getElectronClient, () => {
  test('reuses a client across IPC calls for the same WebContents and sends live messages unchanged', () => {
    const { contents, client } = createContents()
    expect(getElectronClient(contents as unknown as WebContents)).toBe(client)
    expect(createContents().client).not.toBe(client)
    client.send('commit', 'settings', 'themeSet', 'dark')
    expect(contents.send).toHaveBeenCalledWith('commit', 'settings', 'themeSet', 'dark')
  })

  test('does not call send on destroyed WebContents', () => {
    const { contents, client } = createContents()
    contents.isDestroyed.mockReturnValue(true)
    client.send('commit')
    expect(contents.send).not.toHaveBeenCalled()
  })

  test('ignores a send failure when the WebContents is destroyed during the call', () => {
    const { contents, client } = createContents()
    const onDestroyed = vi.fn()
    client.on('destroyed', onDestroyed)
    contents.send.mockImplementation(() => {
      contents.isDestroyed.mockReturnValue(true)
      contents.emit('destroyed')
      throw new TypeError('Object has been destroyed')
    })
    expect(() => client.send('commit')).not.toThrow()
    expect(onDestroyed).toHaveBeenCalledOnce()
  })

  test('propagates a send failure when the WebContents is still live', () => {
    const { contents, client } = createContents()
    contents.send.mockImplementation(() => { throw new Error('An object could not be cloned') })
    expect(() => client.send('commit')).toThrow('An object could not be cloned')
  })

  test('forwards renderer process loss and removes the native listener on untrack', () => {
    const { contents, client } = createContents()
    const listener = vi.fn()
    client.on('renderer-disconnected', listener)
    contents.emit('render-process-gone')
    expect(listener).toHaveBeenCalledOnce()
    client.removeListener('renderer-disconnected', listener)
    expect(contents.listenerCount('render-process-gone')).toBe(0)
  })
})
