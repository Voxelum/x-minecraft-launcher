import * as Vue from 'vue'
import * as VueRouter from 'vue-router'
import type { Router } from 'vue-router'
import type {
  UserPluginEntry,
  UserPluginEvent,
  UserPluginHostBridge,
  UserPluginRendererSource,
} from '@xmcl/runtime-api'
import {
  addSidebarItem,
  addSlotEntry,
  addStyle,
  clearPluginRegistrations,
} from './registry'
import { createServiceApi } from './services'
import type {
  UserPluginRendererContext,
  UserPluginRendererModule,
  UserPluginSidebarItemOptions,
  UserPluginSlotOptions,
  UserPluginSlotName,
} from './types'

interface LoadedRendererPlugin {
  id: string
  module: UserPluginRendererModule
  disposers: (() => void | Promise<void>)[]
  listeners: Map<string, Set<(...payload: any[]) => void>>
}

export interface UserPluginRuntimeOptions {
  router: Router
  /** The launcher i18n translate function. */
  t: (key: string, ...args: any[]) => string
}

function getBridge(): UserPluginHostBridge | undefined {
  return (globalThis as any).pluginHost
}

function formatError(error: unknown) {
  return error instanceof Error ? (error.stack ?? error.message) : String(error)
}

function normalizeModule(exported: any): UserPluginRendererModule {
  if (!exported || (typeof exported !== 'object' && typeof exported !== 'function')) {
    throw new Error('The renderer plugin must export an object with an optional "activate" function.')
  }
  const module = typeof exported === 'function'
    ? { activate: exported }
    : (exported.default && typeof exported.default === 'object' ? exported.default : exported)
  if (module.activate !== undefined && typeof module.activate !== 'function') {
    throw new Error('The renderer plugin "activate" export must be a function.')
  }
  return module
}

/**
 * Evaluate a renderer plugin source. The script is a plain CommonJS module
 * (`module.exports = { activate(ctx) { ... } }`), so no build step is needed.
 */
export function evaluateRendererPlugin(source: string, filename: string): UserPluginRendererModule {
  const module = { exports: {} as any }
  const scopedConsole = {
    log: (...args: any[]) => console.log(`[user-plugin:${filename}]`, ...args),
    info: (...args: any[]) => console.info(`[user-plugin:${filename}]`, ...args),
    warn: (...args: any[]) => console.warn(`[user-plugin:${filename}]`, ...args),
    error: (...args: any[]) => console.error(`[user-plugin:${filename}]`, ...args),
    debug: (...args: any[]) => console.debug(`[user-plugin:${filename}]`, ...args),
  }
  const require = (name: string) => {
    if (name === 'vue') return Vue
    if (name === 'vue-router') return VueRouter
    throw new Error(`Cannot require "${name}" in a renderer user plugin. Use the "vue" or "vue-router" builtin, or ctx.services.`)
  }
  const fn = new Function(
    'module',
    'exports',
    'require',
    'console',
    `${source}\n//# sourceURL=user-plugin://${filename}`,
  )
  fn(module, module.exports, require, scopedConsole)
  return normalizeModule(module.exports)
}

export class UserPluginRuntime {
  private loaded = new Map<string, LoadedRendererPlugin>()
  private generation = 0
  private stopReload?: () => void
  private stopEvent?: () => void
  private disposed = false

  constructor(private options: UserPluginRuntimeOptions) { }

  async start(): Promise<void> {
    const bridge = getBridge()
    if (!bridge) {
      console.info('[user-plugin] The plugin bridge is unavailable in this window. User plugins are skipped.')
      return
    }
    this.stopReload = bridge.onReload(() => {
      void this.loadAll().catch((e) => console.error('[user-plugin] Reload failed', e))
    })
    this.stopEvent = bridge.onEvent((event) => this.dispatchEvent(event))
    await this.loadAll()
  }

  /** Dispose every loaded renderer plugin and re-read them from disk. */
  async loadAll(): Promise<void> {
    const bridge = getBridge()
    if (!bridge || this.disposed) return
    const generation = ++this.generation
    await this.disposeAll()
    if (generation !== this.generation) return

    let entries: UserPluginEntry[]
    try {
      entries = await bridge.list()
    } catch (e) {
      console.error('[user-plugin] Cannot list user plugins', e)
      return
    }

    for (const entry of entries) {
      if (generation !== this.generation) return
      if (!entry.enabled || !entry.hasRenderer || entry.error) continue
      await this.loadOne(entry, generation)
    }
  }

  private async loadOne(entry: UserPluginEntry, generation: number) {
    const bridge = getBridge()
    if (!bridge) return
    let source: UserPluginRendererSource | undefined
    try {
      source = await bridge.readRenderer(entry.id)
    } catch (e) {
      this.reportError(entry.id, `Cannot read renderer script: ${formatError(e)}`)
      return
    }
    if (!source || generation !== this.generation) return

    let module: UserPluginRendererModule
    try {
      module = evaluateRendererPlugin(source.source, source.filename)
    } catch (e) {
      this.reportError(entry.id, `Cannot evaluate renderer script: ${formatError(e)}`)
      return
    }

    const plugin: LoadedRendererPlugin = {
      id: entry.id,
      module,
      disposers: [],
      listeners: new Map(),
    }
    this.loaded.set(entry.id, plugin)
    try {
      const ctx = this.createContext(entry, plugin)
      const disposer = await module.activate?.(ctx)
      if (typeof disposer === 'function') plugin.disposers.push(disposer)
      if (generation !== this.generation) {
        // A reload started while this plugin was activating. Discard its
        // registrations instead of leaking them into the new generation.
        this.loaded.delete(entry.id)
        clearPluginRegistrations(entry.id)
      }
    } catch (e) {
      this.loaded.delete(entry.id)
      clearPluginRegistrations(entry.id)
      this.reportError(entry.id, `Plugin activate failed: ${formatError(e)}`)
      console.error(`[user-plugin] Failed to activate ${entry.id}`, e)
    }
  }

  private createContext(entry: UserPluginEntry, plugin: LoadedRendererPlugin): UserPluginRendererContext {
    const services = createServiceApi()
    const bridge = getBridge()!
    const storagePrefix = `xmcl-plugin:${entry.id}:`

    const addDisposer = (dispose: () => void) => {
      plugin.disposers.push(dispose)
      return dispose
    }

    const scopedLog = (level: 'log' | 'warn' | 'error', args: any[]) => {
      const consoleMethod = level === 'log' ? console.log : level === 'warn' ? console.warn : console.error
      consoleMethod(`[user-plugin:${entry.id}]`, ...args)
      void bridge.log(entry.id, level, args.map((arg) => {
        if (arg instanceof Error) return arg.stack ?? arg.message
        if (typeof arg === 'string') return arg
        try {
          return JSON.stringify(arg)
        } catch {
          return String(arg)
        }
      }).join(' ')).catch(() => undefined)
    }

    return {
      id: entry.id,
      name: entry.name,
      version: entry.version,
      vue: Vue,
      router: this.options.router,
      ui: {
        addToSlot: (slot: UserPluginSlotName | string, component, options?: UserPluginSlotOptions) =>
          addDisposer(addSlotEntry(entry.id, slot, component, options)),
        addRoute: (route) => addDisposer(this.options.router.addRoute(route)),
        addSidebarItem: (item: UserPluginSidebarItemOptions) =>
          addDisposer(addSidebarItem(entry.id, item)),
        addCss: (css: string) => addDisposer(addStyle(entry.id, css)),
        currentRoute: Vue.computed(() => this.options.router.currentRoute.value),
      },
      services,
      plugins: {
        list: () => bridge.list(),
        reload: () => bridge.reload(),
        setEnabled: (id, enabled) => bridge.setEnabled(id, enabled),
        openDirectory: () => bridge.openDirectory(),
      },
      ipc: {
        invoke: (channel, ...payload) => bridge.invoke(entry.id, channel, ...payload),
      },
      send: (channel, ...payload) => {
        void bridge.send(entry.id, channel, ...payload).catch((e) => {
          scopedLog('warn', [`Cannot send message to main plugin: ${formatError(e)}`])
        })
      },
      on: (channel, listener) => {
        let listeners = plugin.listeners.get(channel)
        if (!listeners) {
          listeners = new Set()
          plugin.listeners.set(channel, listeners)
        }
        listeners.add(listener)
        return () => {
          listeners!.delete(listener)
          if (listeners!.size === 0) plugin.listeners.delete(channel)
        }
      },
      storage: {
        get: <T = any>(key: string, fallback?: T): T => {
          try {
            const raw = localStorage.getItem(storagePrefix + key)
            return raw === null ? (fallback as T) : JSON.parse(raw)
          } catch {
            return fallback as T
          }
        },
        set: (key: string, value: any) => {
          try {
            localStorage.setItem(storagePrefix + key, JSON.stringify(value))
          } catch (e) {
            scopedLog('warn', [`Cannot save plugin storage key "${key}"`, e])
          }
        },
        remove: (key: string) => {
          localStorage.removeItem(storagePrefix + key)
        },
      },
      t: this.options.t,
      log: (...args: any[]) => scopedLog('log', args),
      logger: {
        log: (...args: any[]) => scopedLog('log', args),
        warn: (...args: any[]) => scopedLog('warn', args),
        error: (...args: any[]) => scopedLog('error', args),
      },
    }
  }

  private dispatchEvent(event: UserPluginEvent) {
    const plugin = this.loaded.get(event.id)
    if (!plugin) return
    const listeners = plugin.listeners.get(event.channel)
    if (!listeners) return
    for (const listener of listeners) {
      try {
        listener(...event.payload)
      } catch (e) {
        console.warn(`[user-plugin] ${event.id} event listener failed`, e)
      }
    }
  }

  private reportError(id: string, message: string) {
    console.error(`[user-plugin] ${id}: ${message}`)
    void getBridge()?.reportError(id, message).catch(() => undefined)
  }

  private async disposeAll() {
    const plugins = [...this.loaded.values()].reverse()
    this.loaded.clear()
    for (const plugin of plugins) {
      try {
        await plugin.module.deactivate?.()
      } catch (e) {
        console.warn(`[user-plugin] ${plugin.id} deactivate failed`, e)
      }
      for (const dispose of plugin.disposers.splice(0).reverse()) {
        try {
          await dispose()
        } catch (e) {
          console.warn(`[user-plugin] ${plugin.id} disposer failed`, e)
        }
      }
      plugin.listeners.clear()
      clearPluginRegistrations(plugin.id)
    }
  }

  async stop() {
    if (this.disposed) return
    this.disposed = true
    this.stopReload?.()
    this.stopEvent?.()
    await this.disposeAll()
  }
}

let currentRuntime: UserPluginRuntime | undefined

/**
 * Start the user plugin runtime in the main launcher window. Safe to call once;
 * repeated calls return the same runtime.
 */
export async function initUserPluginRuntime(options: UserPluginRuntimeOptions): Promise<UserPluginRuntime> {
  if (!currentRuntime) {
    currentRuntime = new UserPluginRuntime(options)
    await currentRuntime.start()
  }
  return currentRuntime
}

export function getUserPluginRuntime() {
  return currentRuntime
}
