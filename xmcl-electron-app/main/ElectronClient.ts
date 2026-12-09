import type { Client } from '@xmcl/runtime/app'
import type { WebContents } from 'electron'

const clients = new WeakMap<WebContents, Client>()

// A renderer must have the same client identity for both subscription and unref.
export function getElectronClient(contents: WebContents): Client {
  const existing = clients.get(contents)
  if (existing) return existing

  const client: Client = {
    isDestroyed: () => contents.isDestroyed(),
    on(event, listener) {
      if (event === 'destroyed') contents.on('destroyed', listener)
      else contents.on('render-process-gone', listener)
      return this
    },
    removeListener(event, listener) {
      if (event === 'destroyed') contents.removeListener('destroyed', listener)
      else contents.removeListener('render-process-gone', listener)
      return this
    },
    send(channel, ...payload) {
      if (contents.isDestroyed()) return
      try {
        contents.send(channel, ...payload)
      } catch (error) {
        // Teardown can occur during send; don't hide errors from a live renderer.
        if (!contents.isDestroyed()) throw error
      }
    },
  }
  clients.set(contents, client)
  return client
}
