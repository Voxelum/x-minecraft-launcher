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
  /** Output produced while a dedicated server is being prepared, before its process exists. */
  'server-setup-output': { gameDirectory: string; content: string }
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
   * trusted, so the sandbox must run them inside. Global settings and
   * Java-profile prepend commands retain the existing one-time fallback.
   * An unclassified prepend may only run inside the sandbox without confirmation.
   */
  prependCommandSource?: 'instance' | 'settings'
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

/**
 * Live stats of a dedicated server process and the drive hosting it. Every
 * field stays `undefined` when the platform or the moment does not expose it.
 */
export interface ServerProcessStats {
  /** Resident memory of the process in bytes. */
  memory?: number
  /** Share of the machine's total CPU capacity in percent (0-100). */
  cpuPercent?: number
  /** Seconds the process has been running. */
  uptimeSeconds?: number
  /** Bytes the server directory currently occupies; cached for a minute. */
  diskUsed?: number
}

export interface CreateLaunchShortcutOptions {
  instancePath: string
  userId: string
  destination: string
  icon?: string
}

/** A player entry of a dedicated server `whitelist.json`. */
export interface ServerWhitelistPlayer {
  name: string
  uuid: string
}

/**
 * Why the enabled process sandbox cannot be used for a launch.
 */
export type SandboxFallbackReason = 'host-unsupported' | 'module-missing' | 'init-failed' | 'unsupported-launch'

/** Returned only to the renderer that requested an interactive Java client launch. */
export interface SandboxFallbackRequest {
  requestId: string
  expiresAt: number
  reason: SandboxFallbackReason
}

export interface LaunchService extends GenericEventEmitter<LaunchServiceEventMap> {
  /**
   * Generate useable launch arguments for current profile
   */
  generateArguments(options: LaunchOptions): Promise<string[]>
  /** Same launch as `launch`, but may offer a one-time decision instead of refusing fallback. */
  launchInteractive(options: LaunchOptions): Promise<number | undefined | SandboxFallbackRequest>
  /** Answer a pending request from this window; no options are resubmitted. */
  resolveSandboxFallback(requestId: string, allow: boolean): Promise<number | undefined>
  /**
   * Launch the current selected instance. This will return a boolean promise indicate whether launch is success.
   * @returns The process id. If the launch is failed, this will return undefined.
   */
  launch(options: LaunchOptions): Promise<number | undefined>
  /** Launch a standalone server pack without resolving or installing a client. */
  launchServerPack(options: LaunchOptions): Promise<number>
  /**
   * Provision the server files (ServerStarterJar, pack or loader installer)
   * and validate the startup arguments without starting the server.
   */
  prepareServerInstance(options: LaunchOptions): Promise<void>
  /** Preview the standalone server pack command, including the Java executable. */
  generateServerPackArguments(options: LaunchOptions): Promise<string[]>
  /** Determine whether a server pack already supplies its launcher or installer. */
  getServerPackSetup(instancePath: string): Promise<'ready' | 'bundled' | 'missingLoader' | 'missingFiles' | 'incomplete'>
  getServerPackEula(instancePath: string): Promise<boolean>
  setServerPackEula(instancePath: string, accepted: boolean): Promise<void>
  /**
   * Read the root `server.properties` of a standalone server instance.
   * Returns an empty object when the file does not exist yet.
   */
  getServerProperties(instancePath: string): Promise<Record<string, string>>
  /**
   * Update a single `server.properties` value in place, preserving comments,
   * ordering, and every other key. Appends the key when it is not present.
   */
  setServerProperty(instancePath: string, key: string, value: string): Promise<void>
  /**
   * Read the players of the standalone server `whitelist.json`. Returns an
   * empty list when the file does not exist yet.
   */
  getServerWhitelist(instancePath: string): Promise<ServerWhitelistPlayer[]>
  /**
   * Resolve a Minecraft username through the public Mojang profile API and
   * append it to `whitelist.json`.
   */
  addServerWhitelistPlayer(instancePath: string, name: string): Promise<ServerWhitelistPlayer>
  /**
   * Remove a player from `whitelist.json` by name. A missing entry is a no-op.
   */
  removeServerWhitelistPlayer(instancePath: string, name: string): Promise<void>
  /**
   * True when the port configured in `server.properties` (default 25565) can
   * be bound on this machine right now. Used to warn about conflicts before
   * spawning a dedicated server.
   */
  isServerPortAvailable(instancePath: string): Promise<boolean>
  getServerConsole(pid: number): Promise<string>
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
   * @param command A non-empty single-line command (newline appended automatically)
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
  /** Live stats of a dedicated server process and its disk; fields stay undefined when not measurable. */
  getServerStats(pid: number | undefined, diskPath: string): Promise<ServerProcessStats>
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
