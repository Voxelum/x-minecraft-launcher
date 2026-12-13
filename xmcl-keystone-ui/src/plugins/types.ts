import type {
  Component,
  ComputedRef,
  VNodeChild,
} from 'vue'
import type { Router, RouteLocationNormalizedLoaded, RouteRecordRaw } from 'vue-router'
import type { UserPluginEntry } from '@xmcl/runtime-api'

/**
 * The slots the launcher renders for user plugins.
 *
 * - `app.overlay`: inside the launcher root, after the dialogs (fixed overlays).
 * - `app.sidebar.bottom`: at the end of the left/right navigation sidebar.
 * - `home.page.before` / `home.page.after`: above/below the instance page
 *   content (home, mods, saves, ...).
 */
export type UserPluginSlotName =
  | 'app.overlay'
  | 'app.sidebar.bottom'
  | 'home.page.before'
  | 'home.page.after'

export interface UserPluginSlotOptions {
  /** Stable id for this slot entry. Defaults to an auto-generated id. */
  id?: string
  /** Lower values are rendered first. */
  order?: number
}

export interface UserPluginSidebarItemOptions {
  /** Stable id for this sidebar item. Defaults to an auto-generated id. */
  id?: string
  title: string
  icon?: string
  /** Navigate to a route path when clicked. */
  to?: string
  onClick?: () => void
  order?: number
}

export type UserPluginRenderable = Component | (() => VNodeChild)

/**
 * The context passed to a renderer user plugin `activate` function.
 *
 * A renderer plugin runs inside the launcher window. It can build UI with the
 * launcher's own Vue runtime, call every launcher service, add routes and
 * sidebar entries, inject CSS and talk to an optional main-process script.
 */
export interface UserPluginRendererContext {
  readonly id: string
  readonly name: string
  readonly version: string
  /** The launcher Vue runtime namespace (`h`, `ref`, `computed`, ...). */
  readonly vue: typeof import('vue')
  /** The launcher Vue router instance. */
  readonly router: Router
  readonly ui: {
    /**
     * Render a component (or a render function) in one of the launcher slots.
     * Returns a disposer that removes it.
     */
    addToSlot(slot: UserPluginSlotName | string, component: UserPluginRenderable, options?: UserPluginSlotOptions): () => void
    /** Add a Vue Router route. Returns a disposer that removes it. */
    addRoute(route: RouteRecordRaw): () => void
    /** Add a native-looking sidebar entry. Returns a disposer that removes it. */
    addSidebarItem(item: UserPluginSidebarItemOptions): () => void
    /** Inject a CSS stylesheet into the launcher window. Returns a disposer that removes it. */
    addCss(css: string): () => void
    /** Reactive view of the current route. */
    readonly currentRoute: ComputedRef<RouteLocationNormalizedLoaded>
  }
  readonly services: {
    /** Call one method of a launcher service by its service key (e.g. `BaseService`). */
    call<T = any>(service: string, method: string, ...payload: any[]): Promise<T>
    /** Get a proxy object whose methods call the launcher service. */
    get<T = Record<string, any>>(service: string): T
    /** Subscribe to a service event. Returns an unsubscribe function. */
    on(service: string, event: string, listener: (...args: any[]) => void): () => void
  }
  readonly plugins: {
    /** List every installed user plugin with its state. */
    list(): Promise<UserPluginEntry[]>
    /** Rescan the plugin folder and reload main-process plugins. */
    reload(): Promise<UserPluginEntry[]>
    /** Enable or disable a plugin by id. */
    setEnabled(id: string, enabled: boolean): Promise<UserPluginEntry[]>
    /** Open the user plugin folder in the system file manager. */
    openDirectory(): Promise<void>
  }
  /** Invoke a request handler registered by this plugin's main-process script. */
  readonly ipc: {
    invoke<T = any>(channel: string, ...payload: any[]): Promise<T>
  }
  /** Send a fire-and-forget message to this plugin's main-process script. */
  send(channel: string, ...payload: any[]): void
  /** Receive a fire-and-forget message from this plugin's main-process script. */
  on(channel: string, listener: (...payload: any[]) => void): () => void
  /** Plugin-scoped persistent key/value storage (`localStorage` backed). */
  readonly storage: {
    get<T = any>(key: string, fallback?: T): T
    set(key: string, value: any): void
    remove(key: string): void
  }
  /** Translate a launcher locale key. */
  readonly t: (key: string, ...args: any[]) => string
  readonly log: (...args: any[]) => void
  readonly logger: {
    log(...args: any[]): void
    warn(...args: any[]): void
    error(...args: any[]): void
  }
}

export interface UserPluginRendererModule {
  activate?: (ctx: UserPluginRendererContext) => void | (() => void) | Promise<void | (() => void)>
  deactivate?: () => void | Promise<void>
}
