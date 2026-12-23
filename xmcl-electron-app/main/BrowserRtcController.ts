import { ipcMain, MessageChannelMain, type WebContents } from 'electron'
import {
  BrowserRtcSession,
  type BrowserPeerConnectionProvider,
} from '@xmcl/runtime/peer/BrowserRtcProvider'
import {
  browserRtcAttachChannel,
  type RtcBridgeMessageChannel,
} from '@xmcl/runtime/peer/BrowserRtcProtocol'

export class BrowserRtcController {
  private ownerId: number | undefined
  private readonly waiters = new Set<{
    resolve(provider: BrowserPeerConnectionProvider): void
    reject(error: Error): void
    timer: ReturnType<typeof setTimeout>
  }>()
  private session: BrowserRtcSession | undefined

  constructor() {
    ipcMain.on(browserRtcAttachChannel, (event) => {
      const port = event.ports[0]
      if (!port || this.ownerId !== event.sender.id) {
        port?.close()
        return
      }
      this.session?.close()
      const session = new BrowserRtcSession(
        port,
        () => {
          if (this.session === session) this.session = undefined
        },
        createElectronRtcMessageChannel,
      )
      this.session = session
      for (const waiter of this.waiters) {
        clearTimeout(waiter.timer)
        waiter.resolve(session.provider)
      }
      this.waiters.clear()
    })
  }

  attach(webContents: WebContents) {
    if (this.ownerId !== webContents.id) this.session?.close()
    this.ownerId = webContents.id
  }

  detach(webContentsId: number) {
    if (this.ownerId !== webContentsId) return
    this.dispose()
  }

  dispose() {
    this.ownerId = undefined
    this.session?.close()
    this.session = undefined
    for (const waiter of this.waiters) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error('multiplayer_rtc_provider_closed'))
    }
    this.waiters.clear()
  }

  getProvider(timeoutMs = 15_000) {
    if (this.session) return Promise.resolve(this.session.provider)
    if (this.ownerId === undefined) {
      return Promise.reject(new Error('multiplayer_rtc_provider_unavailable'))
    }
    return new Promise<BrowserPeerConnectionProvider>((resolve, reject) => {
      const waiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          this.waiters.delete(waiter)
          reject(new Error('multiplayer_rtc_provider_timeout'))
        }, timeoutMs),
      }
      this.waiters.add(waiter)
    })
  }
}

function createElectronRtcMessageChannel() {
  return new MessageChannelMain() as unknown as RtcBridgeMessageChannel
}