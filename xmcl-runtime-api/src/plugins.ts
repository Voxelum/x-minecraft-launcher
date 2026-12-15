/**
 * The manifest file (`plugin.json`) of a user plugin.
 *
 * A user plugin is a folder under the launcher `plugins` directory. It can
 * contain an optional `main` script (runs in the Electron main process) and an
 * optional `renderer` script (runs in the main launcher window). Both scripts
 * are plain JavaScript and are evaluated at runtime, so editing them only
 * requires a reload -- never a build step.
 */
export interface UserPluginManifest {
  /**
   * Stable plugin id. Defaults to the folder name when omitted.
   *
   * The id must match `/^[a-z0-9][a-z0-9._-]*$/i`.
   */
  id?: string
  /** Human readable plugin name. Defaults to the folder name. */
  name?: string
  version?: string
  description?: string
  author?: string
  /** The plugin API version this plugin targets. The current API version is 1. */
  apiVersion?: number
  /** The main-process entry file, relative to the plugin folder. */
  main?: string
  /** The renderer entry file, relative to the plugin folder. */
  renderer?: string
}

/**
 * The state of one user plugin, as reported to the renderer.
 */
export interface UserPluginEntry {
  id: string
  name: string
  version: string
  description?: string
  author?: string
  /**
   * The plugin folder name. Useful to identify the folder even when the
   * manifest overrides the id.
   */
  folder: string
  /** Whether the plugin is enabled. Toggled by the `plugin.json` sibling `.disabled` marker. */
  enabled: boolean
  hasMain: boolean
  hasRenderer: boolean
  /** Whether the main-process script was activated successfully. */
  loaded: boolean
  /**
   * The last load error, if any. Renderer-only plugins may report their
   * runtime error here as well.
   */
  error?: string
}

/**
 * The renderer source of one plugin, sent from the main process to the
 * renderer so it can be evaluated without a build step.
 */
export interface UserPluginRendererSource {
  id: string
  /** The source code of the renderer entry file. */
  source: string
  /** A display/debug file name. This is never an absolute path. */
  filename: string
}

/**
 * The event emitted by a main-process plugin to its renderer counterpart.
 */
export interface UserPluginEvent {
  id: string
  channel: string
  payload: any[]
}

/**
 * The bridge exposed by the preload script as `window.pluginHost`.
 *
 * This is intentionally a small, generic IPC surface: user plugin code is
 * local and trusted, so the bridge stays out of its way while still giving the
 * runtime a single, auditable place to list, read and reload plugins.
 */
export interface UserPluginHostBridge {
  /** List every installed plugin (enabled or not) with its load state. */
  list(): Promise<UserPluginEntry[]>
  /** Read the renderer entry source of a plugin. Returns undefined when the plugin has no renderer script. */
  readRenderer(id: string): Promise<UserPluginRendererSource | undefined>
  /** Rescan the plugin folder and reload main-process plugins. */
  reload(): Promise<UserPluginEntry[]>
  /** Enable or disable a plugin. The change is applied immediately. */
  setEnabled(id: string, enabled: boolean): Promise<UserPluginEntry[]>
  /** Open the user plugins folder in the system file manager. */
  openDirectory(): Promise<void>
  /** Invoke a request handler registered by a main-process plugin. */
  invoke(id: string, channel: string, ...payload: any[]): Promise<any>
  /** Send a message to a main-process plugin. */
  send(id: string, channel: string, ...payload: any[]): Promise<void>
  /** Report a renderer load/runtime error so it shows up in the plugin list. */
  reportError(id: string, message: string): Promise<void>
  /** Append a line to the launcher log from a user plugin. */
  log(id: string, level: 'log' | 'warn' | 'error', message: string): Promise<void>
  /** Subscribe to plugin list changes (file watch / reload). */
  onReload(listener: (entries: UserPluginEntry[]) => void): () => void
  /** Subscribe to messages emitted by main-process plugins. */
  onEvent(listener: (event: UserPluginEvent) => void): () => void
}
