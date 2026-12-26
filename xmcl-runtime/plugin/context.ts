import { Platform } from '@xmcl/runtime-api'

/**
 * The context passed to a main-process user plugin `activate` function.
 *
 * User plugins are local, trusted code (they run with the same privileges as
 * the launcher itself). The context only provides ergonomic helpers; the
 * plugin can still `require` any Node/Electron module from its own script.
 */
export interface UserPluginMainContext {
  readonly id: string
  readonly name: string
  readonly version: string
  /** Absolute plugin folder path. */
  readonly dir: string
  /** Absolute folder the plugin may use for persistent data. */
  readonly dataDir: string
  readonly app: {
    readonly version: string
    readonly platform: Platform
    readonly appDataPath: string
    readonly minecraftDataPath: string
  }
  log(...args: any[]): void
  logger: {
    log(...args: any[]): void
    warn(...args: any[]): void
    error(...args: any[]): void
  }
  /** Subscribe to a launcher main-process event. Returns an unsubscribe function. */
  on(event: string, listener: (...args: any[]) => void): () => void
  /** Subscribe to a launcher main-process event once. Returns an unsubscribe function. */
  once(event: string, listener: (...args: any[]) => void): () => void
  services: {
    /** Call any launcher service method in the main process. */
    call<T = any>(service: string, method: string, ...payload: any[]): Promise<T>
  }
  ipc: {
    /** Register a request handler callable from the renderer `ctx.ipc.invoke`. */
    handle(channel: string, handler: (...payload: any[]) => any): () => void
  }
  /** Send a fire-and-forget message to this plugin's renderer script. */
  send(channel: string, ...payload: any[]): void
  /** Receive fire-and-forget messages sent by the renderer `ctx.send`. */
  onMessage(handler: (channel: string, payload: any[]) => void): () => void
}

export interface UserPluginMainModule {
  activate?: (ctx: UserPluginMainContext) => void | Promise<void> | (() => void | Promise<void>)
  deactivate?: () => void | Promise<void>
}
