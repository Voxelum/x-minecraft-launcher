import { Exception } from '../entities/exception'
import { UserProfile } from '../entities/user.schema'
import { GenericEventEmitter } from '../events'
import { AUTHORITY_DEV } from '../util/authority'
import { ServiceKey } from './Service'

interface LaunchServiceEventMap {
  'minecraft-window-ready': { pid: number; launchId: string }
  'minecraft-start': {
    pid: number
    launchId: string
    version: string
    minecraft: string
    forge: string
    fabricLoader: string
  } & LaunchOptions
  'minecraft-exit': LaunchOptions & {
    pid: number
    launchId: string
    code?: number
    signal?: string
    duration: number
    crashReport?: string
    crashReportLocation?: string
    errorLog: string
    stdLog?: string
    elyByAuthlibReplaced?: boolean
    elyByMinecraftVersion?: string
  }
  'minecraft-stdout': { pid: number; stdout: string }
  'minecraft-stderr': { pid: number; stderr: string }
  'error': LaunchException | Error
}

export interface LaunchOptions {
  forgeZipIndex?: boolean
  /**
   * The operation id for telemery
   */
  operationId?: string
  /**
   * Override selected version for current instance
   */
  version: string
  /**
   * The game directory of the minecraft
   */
  gameDirectory: string
  /**
   * Launch client or server
   */
  side?: 'client' | 'server'
  /**
   * The user to launch
   */
  user: UserProfile
  /**
   * The java exe path
   */
  java: string
  /**
   * Override the launch to server options
   */
  server?: {
    host: string
    port?: number
  }
  /**
   * Override to directly launch into a single player world. The value is the
   * save folder name (the directory name under the instance's `saves/`).
   */
  world?: string
  /**
   * Support yushi's yggdrasil agent https://github.com/to2mbn/authlib-injector/wiki
   */
  yggdrasilAgent?: {
    /**
     * The jar file path of the authlib-injector
     */
    jar: string
    /**
     * The auth server url.
     *
     * If this input is {@link AUTHORITY_DEV}. This will be resolved to the localhost yggrasil server
     */
    server: string
    /**
     * The prefetched base64
     */
    prefetched?: string
  }
  /**
   * Hide launcher after game started
   */
  hideLauncher?: boolean
  /**
   * Show log window after game started
   */
  showLog?: boolean
  /**
   * The launcher name
   */
  launcherName?: string
  /**
   * The launcher brand
   */
  launcherBrand?: string
  /**
   * The maximum memory to allocate
   */
  maxMemory?: number
  /**
   * The minimum memory to allocate
   */
  minMemory?: number
  /**
   * Skip assets check before launch
   */
  skipAssetsCheck?: boolean
  /**
   * The extra arguments for java vm
   */
  vmOptions?: string[]
  /**
   * The extra arguments for minecraft
   */
  mcOptions?: string[]
  /**
   * Prepend command before launch
   */
  prependCommand?: string
  /**
   * Where the effective `prependCommand` came from. Instance-level prepend
   * commands may be written by an imported MultiMC/Prism modpack and are not
   * trusted, so they must run inside the process sandbox. Global settings and
   * Java-profile prepend commands are user-authored and may run outside it.
   * Defaults to `instance` when unknown, so an unknown prepend is sandboxed.
   */
  prependCommandSource?: 'instance' | 'settings'
  /**
   * Allow launching without the process sandbox when the sandbox cannot be
   * used. Hosts must only set this after warning the user and receiving an
   * explicit confirmation to continue without the sandbox.
   */
  allowUnsandboxed?: boolean
  /**
   * Command to execute before launching Minecraft
   * This will be executed before the launch process starts
   */
  preExecuteCommand?: string
  /**
   * The environment variables
   */
  env?: Record<string, string>

  disableElyByAuthlib?: boolean

  nogui?: boolean

  /**
   * Resolution settings for Minecraft
   */
  resolution?: { width?: number; height?: number; fullscreen?: boolean; monitor?: string }
}

export interface GameProcess {
  pid: number
  launchId: string
  ready: boolean
  side: 'client' | 'server'
  options: LaunchOptions
}

export interface CreateLaunchShortcutOptions {
  instancePath: string
  userId: string
  destination: string
  icon?: string
}

/**
 * Why the enabled process sandbox cannot be used for a launch.
 */
export type SandboxFallbackReason = 'module-missing' | 'init-failed' | 'unsupported-launch'

export interface SandboxSupport {
  /**
   * `true` when the process sandbox is disabled in settings or can be used for
   * this launch. `false` when the launcher has to fall back to an unsandboxed
   * launch, which requires explicit user confirmation.
   */
  available: boolean
  /** Present when `available` is `false`. */
  reason?: SandboxFallbackReason
}

export interface LaunchService extends GenericEventEmitter<LaunchServiceEventMap> {
  /**
   * Generate useable launch arguments for current profile
   */
  generateArguments(options: LaunchOptions): Promise<string[]>
  /**
   * Check whether the process sandbox (when enabled in settings) can be used
   * for the given launch options. When it returns `available: false`, the
   * caller should warn the user and only continue with
   * {@link LaunchOptions.allowUnsandboxed} after confirmation.
   */
  checkSandboxSupport(options: LaunchOptions): Promise<SandboxSupport>
  /**
   * Launch the current selected instance. This will return a boolean promise indicate whether launch is success.
   * @returns The process id. If the launch is failed, this will return undefined.
   */
  launch(options: LaunchOptions): Promise<number | undefined>
  /**
   * Kill the Minecraft process
   * @param pid The process id
   * @param force If true, force-terminate the process tree (SIGKILL on Unix,
   *   `taskkill /F /T` on Windows). Useful when the JVM hangs on exit and the
   *   default graceful shutdown does not work. See gh #1395.
   */
  kill(pid: number, force?: boolean): Promise<void>
  /**
   * Write a line of input to a running server process stdin.
   * @param pid The process id
   * @param command Command text (newline appended automatically if missing)
   */
  sendServerCommand(pid: number, command: string): Promise<boolean>
  /**
   * Get the game process
   * @param pid The process id
   */
  getGameProcess(pid: number): Promise<GameProcess | undefined>
  /**
   * Get all game processes
   */
  getGameProcesses(): Promise<GameProcess[]>
  /**
   * Create a launch shortcut
   */
  createLaunchShortcut(options: CreateLaunchShortcutOptions): Promise<void>
}

export type LaunchExceptions = {
  type: 'launchNoVersionInstalled'
  options?: LaunchOptions
} | {
  /**
   * Spawn process failed
   */
  type: 'launchSpawnProcessFailed'
} | {
  /**
   * Unknown java error. Might be empty java path
   */
  type: 'launchNoProperJava'
  javaPath: string
} | {
  /**
   * Java path is invalid
   */
  type: 'launchInvalidJavaPath'
  javaPath: string
} | {
  /**
   * No permission to use that java
   */
  type: 'launchJavaNoPermission'
  javaPath: string
} | {
  type: 'launchBadVersion'
  version: string
} | {
  /**
   * Pre-execute command failed
   */
  type: 'launchPreExecuteCommandFailed'
  command: string
  error?: string
} | {
  type: 'launchLinuxDisplayUnavailable'
  reason: 'no-graphical-session' | 'xwayland-missing' | 'xwayland-not-running' | 'environment-missing' | 'sandbox-denied'
} | {
  /**
   * The process sandbox is enabled but cannot be used for this launch. The
   * launcher must only continue unsandboxed after the user confirms.
   */
  type: 'launchSandboxUnavailable'
  reason: SandboxFallbackReason
}

export class LaunchException extends Exception<LaunchExceptions> {
  static readonly exceptionName = 'LaunchException'
}

export const LaunchServiceKey: ServiceKey<LaunchService> = 'LaunchService'
