/**
 * Type hints for XMCL user plugins.
 *
 * This file is only for editor autocomplete (JSDoc / `checkJs`). Plugins are
 * plain CommonJS JavaScript and are evaluated at runtime, so nothing here is
 * compiled or shipped by the plugin itself.
 *
 * Add `/// <reference path="../plugin-api.d.ts" />` at the top of a JS file,
 * then annotate the module:
 *
 * ```js
 * /** @type {XMCLPlugin.RendererModule} *\/
 * module.exports = { activate(ctx) { ... } }
 * ```
 */
declare namespace XMCLPlugin {
  /** Any Vue renderable value (component object, functional component or render function). */
  type Renderable = any

  interface SlotOptions {
    id?: string
    order?: number
  }

  interface SidebarItem {
    id?: string
    title: string
    icon?: string
    to?: string
    onClick?: () => void
    order?: number
  }

  interface RouteRecord {
    path: string
    name?: string
    component?: Renderable
    children?: RouteRecord[]
    meta?: Record<string, any>
    redirect?: string | Record<string, any>
  }

  interface RendererContext {
    readonly id: string
    readonly name: string
    readonly version: string
    /** The launcher Vue runtime: `h`, `ref`, `computed`, `defineComponent`, ... */
    readonly vue: {
      h(...args: any[]): any
      ref<T = any>(value?: T): { value: T }
      reactive<T extends object>(value: T): T
      computed<T = any>(getter: () => T): { readonly value: T }
      watch(source: any, callback: (...args: any[]) => void, options?: any): () => void
      watchEffect(effect: () => void): () => void
      defineComponent(options: any): any
      markRaw<T>(value: T): T
      shallowRef<T = any>(value?: T): { value: T }
      toRef(object: any, key: string): { value: any }
      nextTick(callback?: () => void): Promise<void>
      onMounted(callback: () => void): void
      onUnmounted(callback: () => void): void
      [key: string]: any
    }
    readonly router: any
    readonly ui: {
      addToSlot(slot: string, component: Renderable, options?: SlotOptions): () => void
      addRoute(route: RouteRecord): () => void
      addSidebarItem(item: SidebarItem): () => void
      addCss(css: string): () => void
      readonly currentRoute: { readonly value: any }
    }
    readonly services: {
      call<T = any>(service: string, method: string, ...payload: any[]): Promise<T>
      get<T = Record<string, any>>(service: string): T
      on(service: string, event: string, listener: (...args: any[]) => void): () => void
    }
    readonly plugins: {
      list(): Promise<PluginEntry[]>
      reload(): Promise<PluginEntry[]>
      setEnabled(id: string, enabled: boolean): Promise<PluginEntry[]>
      openDirectory(): Promise<void>
    }
    readonly ipc: {
      invoke<T = any>(channel: string, ...payload: any[]): Promise<T>
    }
    send(channel: string, ...payload: any[]): void
    on(channel: string, listener: (...payload: any[]) => void): () => void
    readonly storage: {
      get<T = any>(key: string, fallback?: T): T
      set(key: string, value: any): void
      remove(key: string): void
    }
    readonly t: (key: string, ...args: any[]) => string
    readonly log: (...args: any[]) => void
    readonly logger: {
      log(...args: any[]): void
      warn(...args: any[]): void
      error(...args: any[]): void
    }
  }

  interface RendererModule {
    activate?: (ctx: RendererContext) => void | (() => void) | Promise<void | (() => void)>
    deactivate?: () => void | Promise<void>
  }

  interface MainContext {
    readonly id: string
    readonly name: string
    readonly version: string
    readonly dir: string
    readonly dataDir: string
    readonly app: {
      readonly version: string
      readonly platform: { os: string, arch: string, osRelease: string }
      readonly appDataPath: string
      readonly minecraftDataPath: string
    }
    log(...args: any[]): void
    readonly logger: {
      log(...args: any[]): void
      warn(...args: any[]): void
      error(...args: any[]): void
    }
    on(event: string, listener: (...args: any[]) => void): () => void
    once(event: string, listener: (...args: any[]) => void): () => void
    readonly services: {
      call<T = any>(service: string, method: string, ...payload: any[]): Promise<T>
    }
    readonly ipc: {
      handle(channel: string, handler: (...payload: any[]) => any): () => void
    }
    send(channel: string, ...payload: any[]): void
    onMessage(handler: (channel: string, payload: any[]) => void): () => void
  }

  interface MainModule {
    activate?: (ctx: MainContext) => void | (() => void) | Promise<void | (() => void)>
    deactivate?: () => void | Promise<void>
  }

  interface PluginEntry {
    id: string
    name: string
    version: string
    description?: string
    author?: string
    folder: string
    enabled: boolean
    hasMain: boolean
    hasRenderer: boolean
    loaded: boolean
    error?: string
  }

  interface Manifest {
    id?: string
    name?: string
    version?: string
    description?: string
    author?: string
    apiVersion?: 1
    main?: string
    renderer?: string
  }
}
