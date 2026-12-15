import { UserPluginEntry, UserPluginEvent, UserPluginRendererSource } from '@xmcl/runtime-api'
import { AnyError } from '@xmcl/utils'
import { FSWatcher, watch } from 'chokidar'
import { ensureDir, pathExists, readFile, remove, stat, writeFile } from 'fs-extra'
import { basename, join } from 'path'
import { LauncherApp } from '~/app'
import { Logger } from '~/infra'
import { kServiceCaller } from '~/service/ServiceCaller'
import { UserPluginMainContext, UserPluginMainModule } from './context'
import { DiscoveredUserPlugin, discoverUserPlugins } from './discover'
import { assertPluginScriptSize, evaluateMainPlugin } from './evaluate'

interface LoadedUserPlugin {
  entry: DiscoveredUserPlugin
  module: UserPluginMainModule
  activateDisposer?: () => void | Promise<void>
  disposers: (() => void | Promise<void>)[]
  ipcHandlers: Map<string, (...payload: any[]) => any>
  messageHandlers: Set<(channel: string, payload: any[]) => void>
  listeners: (() => void)[]
}

const MAX_RENDERER_SOURCE_SIZE = 8 * 1024 * 1024
const WATCH_DEBOUNCE = 500

/**
 * The main-process host of user plugins.
 *
 * A user plugin is a folder under `<appData>/plugins` with a `plugin.json`
 * manifest and optional `main.js` / `renderer.js` plain JavaScript entry
 * points. The host scans, validates and loads main-process scripts, serves
 * renderer sources to the renderer, and keeps everything in sync when the
 * plugin folder changes on disk.
 */
export class UserPluginHost {
  readonly root: string
  readonly dataRoot: string
  private logger: Logger
  private watcher?: FSWatcher
  private entries: DiscoveredUserPlugin[] = []
  private loaded = new Map<string, LoadedUserPlugin>()
  private mainErrors = new Map<string, string>()
  private rendererErrors = new Map<string, string>()
  private initialized?: Promise<void>
  private queue: Promise<unknown> = Promise.resolve()
  private watchTimer?: NodeJS.Timeout
  private ignoreWatchUntil = 0
  private disposed = false

  constructor(private app: LauncherApp, root?: string) {
    this.logger = app.getLogger('UserPlugins')
    this.root = root ?? process.env.XMCL_USER_PLUGIN_DIR ?? join(app.appDataPath, 'plugins')
    this.dataRoot = join(app.appDataPath, 'plugin-data')
  }

  /** Start the host. Safe to call multiple times. */
  initialize(): Promise<void> {
    this.initialized ??= this.doInitialize()
    return this.initialized
  }

  private async doInitialize() {
    await ensureDir(this.root)
    await ensureDir(this.dataRoot)
    await this.reloadInternal()
    this.startWatch()
  }

  private startWatch() {
    if (this.watcher || this.disposed) return
    try {
      this.watcher = watch(this.root, {
        ignoreInitial: true,
        depth: 4,
        ignored: (path) => path.includes('node_modules') || path.endsWith('.log'),
      })
      this.watcher.on('all', () => this.scheduleWatchReload())
      this.watcher.on('error', (e) => this.logger.warn(`User plugin watcher error: ${e instanceof Error ? e.message : String(e)}`))
    } catch (e) {
      this.logger.warn(e instanceof Error ? e : String(e))
    }
  }

  private scheduleWatchReload() {
    if (this.disposed) return
    if (Date.now() < this.ignoreWatchUntil) return
    if (this.watchTimer) clearTimeout(this.watchTimer)
    this.watchTimer = setTimeout(() => {
      this.watchTimer = undefined
      if (this.disposed) return
      void this.enqueue(() => this.reloadInternal()).catch((e) => {
        this.logger.warn(e instanceof Error ? e : String(e))
      })
    }, WATCH_DEBOUNCE)
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => undefined)
    return next
  }

  private async reloadInternal() {
    if (this.disposed) return
    await this.disposeMainPlugins()
    this.rendererErrors.clear()
    this.mainErrors.clear()
    this.entries = await discoverUserPlugins(this.root)

    for (const entry of this.entries) {
      if (!entry.entry.enabled || entry.entry.error || !entry.mainPath) continue
      await this.loadMainPlugin(entry)
    }

    this.broadcastReload()
  }

  private getRendererLogger(id: string) {
    return this.app.getLogger(`Plugin:${id}`)
  }

  private createContext(entry: DiscoveredUserPlugin, loaded: LoadedUserPlugin): UserPluginMainContext {
    const logger = this.getRendererLogger(entry.entry.id)
    const app = this.app
    return {
      id: entry.entry.id,
      name: entry.entry.name,
      version: entry.entry.version,
      dir: entry.dir,
      dataDir: join(this.dataRoot, entry.entry.id),
      app: {
        version: app.version,
        platform: app.platform,
        appDataPath: app.appDataPath,
        minecraftDataPath: app.minecraftDataPath,
      },
      log: (...args) => logger.log(args[0], ...args.slice(1)),
      logger: {
        log: (...args) => logger.log(args[0], ...args.slice(1)),
        warn: (...args) => logger.warn(args.map(describe).join(' ')),
        error: (...args) => {
          for (const arg of args) {
            logger.error(arg instanceof Error ? arg : new AnyError('UserPluginError', describe(arg)))
          }
        },
      },
      on: (event, listener) => {
        const target = app as any
        target.on(event, listener)
        return () => target.removeListener(event, listener)
      },
      once: (event, listener) => {
        const target = app as any
        target.once(event, listener)
        return () => target.removeListener(event, listener)
      },
      services: {
        call: async (service, method, ...payload) => {
          const caller = await app.registry.get(kServiceCaller)
          return caller.call(service, method, ...payload)
        },
      },
      ipc: {
        handle: (channel, handler) => {
          if (typeof channel !== 'string' || !channel) {
            throw new AnyError('UserPluginError', 'The ipc channel must be a non-empty string.')
          }
          if (typeof handler !== 'function') {
            throw new AnyError('UserPluginError', 'The ipc handler must be a function.')
          }
          loaded.ipcHandlers.set(channel, handler)
          return () => loaded.ipcHandlers.delete(channel)
        },
      },
      send: (channel, ...payload) => {
        const event: UserPluginEvent = { id: entry.entry.id, channel, payload }
        this.app.controller.broadcast('user-plugin:event', event)
      },
      onMessage: (handler) => {
        if (typeof handler !== 'function') return () => { }
        loaded.messageHandlers.add(handler)
        return () => loaded.messageHandlers.delete(handler)
      },
    }
  }

  private async loadMainPlugin(entry: DiscoveredUserPlugin) {
    const id = entry.entry.id
    const loaded: LoadedUserPlugin = {
      entry,
      module: {},
      disposers: [],
      ipcHandlers: new Map(),
      messageHandlers: new Set(),
      listeners: [],
    }
    try {
      if (!entry.mainPath) return
      const info = await stat(entry.mainPath)
      assertPluginScriptSize(info.size)
      const code = await readFile(entry.mainPath, 'utf-8')
      loaded.module = evaluateMainPlugin(code, entry.mainPath, entry.dir)
      await ensureDir(join(this.dataRoot, id))
      this.loaded.set(id, loaded)
      const ctx = this.createContext(entry, loaded)
      const disposer = await loaded.module.activate?.(ctx)
      loaded.activateDisposer = typeof disposer === 'function' ? disposer : undefined
      entry.entry.loaded = true
      this.mainErrors.delete(id)
      this.logger.log(`Loaded user plugin ${id} (main)`)
    } catch (e) {
      this.loaded.delete(id)
      entry.entry.loaded = false
      const message = formatError(e)
      this.mainErrors.set(id, message)
      this.logger.warn(`Failed to load user plugin ${id} (main): ${message}`)
    }
  }

  private async disposeMainPlugins() {
    const loaded = [...this.loaded.values()]
    this.loaded.clear()
    for (const plugin of loaded) {
      try {
        await plugin.activateDisposer?.()
      } catch (e) {
        this.logger.warn(`Failed to dispose user plugin ${plugin.entry.entry.id}: ${formatError(e)}`)
      }
      try {
        await plugin.module.deactivate?.()
      } catch (e) {
        this.logger.warn(`Failed to deactivate user plugin ${plugin.entry.entry.id}: ${formatError(e)}`)
      }
      for (const disposer of plugin.disposers.splice(0)) {
        try {
          await disposer()
        } catch { }
      }
      for (const listener of plugin.listeners.splice(0)) {
        try {
          listener()
        } catch { }
      }
      plugin.ipcHandlers.clear()
      plugin.messageHandlers.clear()
      plugin.entry.entry.loaded = false
    }
  }

  private broadcastReload() {
    this.app.controller.broadcast('user-plugin:reload', this.list())
  }

  list(): UserPluginEntry[] {
    return this.entries.map((entry) => ({
      ...entry.entry,
      loaded: this.loaded.has(entry.entry.id),
      error: entry.entry.error ?? this.mainErrors.get(entry.entry.id) ?? this.rendererErrors.get(entry.entry.id),
    }))
  }

  private find(id: string) {
    return this.entries.find((entry) => entry.entry.id === id)
  }

  /** Read the renderer source for an enabled plugin. */
  async readRenderer(id: string): Promise<UserPluginRendererSource | undefined> {
    await this.initialize()
    const entry = this.find(id)
    if (!entry || !entry.entry.enabled || !entry.rendererPath) return undefined
    const info = await stat(entry.rendererPath)
    assertPluginScriptSize(info.size)
    if (info.size > MAX_RENDERER_SOURCE_SIZE) {
      throw new AnyError('UserPluginError', `The renderer script is too large (${info.size} bytes).`)
    }
    const source = await readFile(entry.rendererPath, 'utf-8')
    return {
      id,
      source,
      filename: `user-plugin/${entry.entry.folder}/${basename(entry.rendererPath)}`,
    }
  }

  async reload(): Promise<UserPluginEntry[]> {
    await this.initialize()
    await this.enqueue(() => this.reloadInternal())
    return this.list()
  }

  async setEnabled(id: string, enabled: boolean): Promise<UserPluginEntry[]> {
    await this.initialize()
    const entry = this.find(id)
    if (!entry) throw new AnyError('UserPluginError', `Plugin "${id}" is not installed.`)
    this.ignoreWatchUntil = Date.now() + 1500
    const marker = join(entry.dir, '.disabled')
    if (enabled) {
      await remove(marker)
    } else {
      await writeFile(marker, `Disabled by the launcher at ${new Date().toISOString()}\n`, 'utf-8')
    }
    return this.reload()
  }

  async invoke(id: string, channel: string, ...payload: any[]) {
    const plugin = this.loaded.get(id)
    if (!plugin) {
      throw new AnyError('UserPluginError', `Plugin "${id}" is not loaded in the main process.`)
    }
    const handler = plugin.ipcHandlers.get(channel)
    if (!handler) {
      throw new AnyError('UserPluginError', `Plugin "${id}" does not handle the ipc channel "${channel}".`)
    }
    return handler(...payload)
  }

  async send(id: string, channel: string, ...payload: any[]) {
    const plugin = this.loaded.get(id)
    if (!plugin) {
      throw new AnyError('UserPluginError', `Plugin "${id}" is not loaded in the main process.`)
    }
    for (const handler of plugin.messageHandlers) {
      try {
        await handler(channel, payload)
      } catch (e) {
        this.logger.warn(`User plugin ${id} message handler failed: ${formatError(e)}`)
      }
    }
  }

  reportError(id: string, message: string) {
    this.rendererErrors.set(id, message)
    this.broadcastReload()
  }

  logFromRenderer(id: string, level: 'log' | 'warn' | 'error', message: string) {
    const logger = this.getRendererLogger(id)
    if (level === 'error') {
      logger.error(new AnyError('UserPluginError', message))
    } else if (level === 'warn') {
      logger.warn(message)
    } else {
      logger.log(message)
    }
  }

  async openDirectory() {
    await ensureDir(this.root)
    await this.app.shell.openDirectory(this.root)
  }

  async dispose() {
    if (this.disposed) return
    this.disposed = true
    if (this.watchTimer) {
      clearTimeout(this.watchTimer)
      this.watchTimer = undefined
    }
    await this.watcher?.close().catch(() => undefined)
    await this.disposeMainPlugins()
  }
}

function describe(value: unknown) {
  if (value instanceof Error) return value.stack ?? value.message
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function formatError(e: unknown) {
  return e instanceof Error ? (e.stack ?? e.message) : describe(e)
}
