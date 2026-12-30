import { ChildProcess, SpawnOptions, spawn } from 'child_process'
import { EventEmitter } from 'events'
import { existsSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { Readable, Writable } from 'stream'

export type SandboxStdio = 'Null' | 'Inherit' | 'Pipe'
export type PathPermission = 'ReadOnly' | 'ReadWrite'
export type PathRuleKind =
  | 'HardBlock'
  | 'HardBlockWrite'
  | 'SoftBlock'
  | 'SoftBlockWrite'
  | 'Unblock'
  | 'UnblockRead'

export interface PathRule {
  kind: PathRuleKind
  path: string
}

export interface SandboxExitStatus {
  success: boolean
  code?: number
  description: string
}

export interface SandboxCommandOptions {
  executable: string
  args?: string[]
  ensureDirsExist?: string[]
  readOnlyPaths?: string[]
  readWritePaths?: string[]
  pathRules?: PathRule[]
  registryReadKeys?: string[]
  workingDirectory?: string
  passthroughEnvironment?: string[]
  extraEnvironment?: Record<string, string>
  allowNetwork?: boolean
  isJvm?: boolean
  dieWithParent?: boolean
  stdin?: SandboxStdio
  stdout?: SandboxStdio
  stderr?: SandboxStdio
  appContainerName?: string
  appContainerDescription?: string
}

export interface SandboxHandleNative {
  exposePath(path: string, permission: PathPermission): { kind: string; proxiedPath?: string }
  isPathReadable(path: string): boolean
  isPathWritable(path: string): boolean
  isPathRiskyOrBlocked(path: string): boolean
}

export interface SandboxChildNative {
  readonly pid: number | null
  getSandboxHandle(): SandboxHandleNative
  tryWait(): Promise<SandboxExitStatus | null>
  wait(): Promise<SandboxExitStatus>
  kill(): Promise<void>
  writeStdin(data: Buffer): Promise<number>
  closeStdin(): void
  readStdout(maxBytes?: number): Promise<Buffer | null>
  readStderr(maxBytes?: number): Promise<Buffer | null>
}

export interface SandboxEnvNative {
  spawn(command: SandboxCommandOptions): Promise<SandboxChildNative>
}

export interface SandboxNapiModule {
  JsSandboxEnv: {
    create(): Promise<SandboxEnvNative>
    createWithHelper?(executable: string, args: string[]): Promise<SandboxEnvNative>
    noop(): SandboxEnvNative
  }
  getHelperArg(): string
  runHelperDefault(): boolean
  runHelperWithArgs(args: string[]): boolean
}

let cachedModule: SandboxNapiModule | null | undefined

export function getSandboxModule(): SandboxNapiModule | undefined {
  if (cachedModule !== undefined) {
    return cachedModule ?? undefined
  }
  const binaryPath = join(__dirname, 'sandbox.node')
  if (!existsSync(binaryPath)) {
    cachedModule = null
    return undefined
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    cachedModule = require(binaryPath) as SandboxNapiModule
    return cachedModule
  } catch {
    cachedModule = null
    return undefined
  }
}

export function runSandboxHelperIfNeeded(): boolean {
  const mod = getSandboxModule()
  if (!mod) return false
  try {
    const helperArg = mod.getHelperArg()
    const idx = process.argv.indexOf(helperArg)
    if (idx !== -1) {
      return mod.runHelperWithArgs(process.argv.slice(idx + 1))
    }
    return mod.runHelperDefault()
  } catch {
    return false
  }
}

function createPipeReadable(readChunk: () => Promise<Buffer | null>): Readable {
  let reading = false
  return new Readable({
    read() {
      if (reading) return
      reading = true
      readChunk()
        .then((buf) => {
          reading = false
          if (buf === null) {
            this.push(null)
          } else {
            this.push(buf)
          }
        })
        .catch((err) => {
          reading = false
          this.destroy(err instanceof Error ? err : new Error(String(err)))
        })
    },
  })
}

function createPipeWritable(
  writeChunk: (data: Buffer) => Promise<number>,
  closeStdin: () => void,
): Writable {
  return new Writable({
    write(chunk, _encoding, callback) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      writeChunk(buf).then(
        () => callback(),
        (err) => callback(err instanceof Error ? err : new Error(String(err))),
      )
    },
    final(callback) {
      try {
        closeStdin()
        callback()
      } catch (err) {
        callback(err instanceof Error ? err : new Error(String(err)))
      }
    },
  })
}

/**
 * Wraps a `SandboxChildNative` into a Node `ChildProcess`-compatible EventEmitter
 * with `pid` immediately populated so `LaunchService` can track it synchronously.
 */
export function wrapSandboxChild(nativeChild: SandboxChildNative): ChildProcess {
  const emitter = new EventEmitter() as ChildProcess & {
    pid: number | undefined
    killed: boolean
    connected: boolean
    exitCode: number | null
    signalCode: NodeJS.Signals | null
    stdin: Writable | null
    stdout: Readable | null
    stderr: Readable | null
    stdio: [Writable | null, Readable | null, Readable | null, null, null]
    kill(signal?: NodeJS.Signals | number): boolean
  }

  emitter.pid = nativeChild.pid ?? undefined
  emitter.killed = false
  emitter.exitCode = null
  emitter.signalCode = null
  emitter.stdin = createPipeWritable(
    (data) => nativeChild.writeStdin(data),
    () => nativeChild.closeStdin(),
  )
  emitter.stdout = createPipeReadable(() => nativeChild.readStdout())
  emitter.stderr = createPipeReadable(() => nativeChild.readStderr())
  emitter.stdio = [emitter.stdin, emitter.stdout, emitter.stderr, null, null]
  emitter.connected = false
  emitter.ref = () => emitter
  emitter.unref = () => emitter
  emitter.disconnect = () => {}
  emitter.send = () => false

  emitter.kill = (signal?: NodeJS.Signals | number) => {
    emitter.killed = true
    nativeChild.kill().catch(() => {
      if (typeof emitter.pid === 'number') {
        try {
          process.kill(emitter.pid, signal ?? 'SIGTERM')
        } catch {
          // Process may have already exited.
        }
      }
    })
    return true
  }

  nativeChild.wait().then(
    (status) => {
      const code = typeof status.code === 'number' ? status.code : (status.success ? 0 : 1)
      emitter.exitCode = code
      emitter.emit('exit', code, null)
      emitter.emit('close', code, null)
    },
    (err) => {
      emitter.emit('error', err instanceof Error ? err : new Error(String(err)))
      emitter.emit('close', 1, null)
    },
  )

  return emitter
}

export interface SandboxSpawnContext {
  gamePath: string
  resourcePath: string
  javaPath: string
  readOnlyPaths?: string[]
  readWritePaths?: string[]
  /**
   * Explicit environment overrides to inject inside the sandbox (e.g. user-configured
   * instance env vars or discrete GPU offload flags). Host `process.env` is NOT copied
   * wholesale so host secrets/tokens stay isolated outside the sandbox.
   */
  extraEnvironment?: Record<string, string>
  useLinuxGameEnvironment?: boolean
  /**
   * Kill the sandboxed child when its parent process dies. Used by the
   * sandbox launch runner, whose lifetime is bound to the game process.
   */
  dieWithParent?: boolean
  /**
   * Whether the spawned executable is the JVM itself. Set to false when an
   * instance-level prepend command is the executable, so the sandbox backend
   * does not inject JVM arguments before that prepend command.
   */
  isJvm?: boolean
  /**
   * Index of the java executable in the argument list. When set, a
   * `-Djava.io.tmpdir=<sandbox-tmp>` argument is inserted right after it, since
   * the sandbox backend cannot inject JVM properties when the executable is a
   * prepend command wrapping java.
   */
  javaArgIndex?: number
}

const DEFAULT_PASSTHROUGH_ENV = [
  'PATH',
  // Programs such as MangoHUD use HOME to locate config files and crash when
  // it is absent. Forwarding the variable does not grant file access: the
  // sandbox still enforces its explicit read/write paths and path rules.
  'HOME',
  'LANG',
  'LANGUAGE',
  'LC_ALL',
  'LC_CTYPE',
  'DISPLAY',
  'WAYLAND_DISPLAY',
  'XDG_RUNTIME_DIR',
  'PULSE_SERVER',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PROGRAMDATA',
  'APPDATA',
  'LOCALAPPDATA',
  'USERPROFILE',
  'USERNAME',
  'TEMP',
  'TMP',
]

const LINUX_GAME_ENV_KEYS = new Set([
  'DISPLAY', 'XAUTHORITY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR',
  'GLFW_PLATFORM', 'EGL_PLATFORM', 'LD_LIBRARY_PATH',
])

const ALLOWED_EXTRA_ENV_KEYS = new Set([
  'DRI_PRIME',
  '__NV_PRIME_RENDER_OFFLOAD',
  '__GLX_VENDOR_LIBRARY_NAME',
  '__VK_LAYER_NV_optimus',
  'VK_ICD_FILENAMES',
  'MESA_VK_DEVICE_SELECT',
  'MESA_D3D12_DEFAULT_ADAPTER_NAME',
  'MANGOHUD',
  'MANGOHUD_CONFIG',
  'LD_LIBRARY_PATH',
])

/**
 * MangoHUD's Linux config lives under ~/.config, which the sandbox hides.
 * Expose only this single file as read-only so the Vulkan layer can read the
 * user's settings without granting access to the rest of the config directory.
 */
function getLinuxMangoHudConfigPath(): string | undefined {
  if (process.platform !== 'linux') return undefined
  const path = join(process.env.HOME || homedir(), '.config', 'MangoHud', 'MangoHud.conf')
  return existsSync(path) ? path : undefined
}

export function createSandboxSpawn(
  env: SandboxEnvNative,
  ctx: SandboxSpawnContext,
): (command: string, args?: ReadonlyArray<string>, options?: SpawnOptions) => Promise<ChildProcess> {
  return async (command: string, args: ReadonlyArray<string> = [], options?: SpawnOptions) => {
    const extraEnv: Record<string, string> = {
      INSIDE_MODRINTH_SANDBOX: '1',
    }
    // Only forward allowlisted runtime/GPU env vars from SpawnOptions.env (not arbitrary host process.env)
    // plus explicitly configured ctx.extraEnvironment.
    if (options?.env) {
      for (const [k, v] of Object.entries(options.env)) {
        if (typeof v === 'string' && ALLOWED_EXTRA_ENV_KEYS.has(k)) {
          extraEnv[k] = v
        }
      }
    }
    if (ctx.extraEnvironment) {
      for (const [k, v] of Object.entries(ctx.extraEnvironment)) {
        if (typeof v === 'string') {
          extraEnv[k] = v
        }
      }
    }

    // linux-display already applied instance overrides, recovered X11 and removed
    // conflicting values. Neither native passthrough nor raw input may undo that.
    let passthroughEnvironment = DEFAULT_PASSTHROUGH_ENV
    if (ctx.useLinuxGameEnvironment && options?.env) {
      passthroughEnvironment = DEFAULT_PASSTHROUGH_ENV.filter(key => !LINUX_GAME_ENV_KEYS.has(key))
      for (const key of LINUX_GAME_ENV_KEYS) {
        const value = options.env[key]
        if (typeof value === 'string') extraEnv[key] = value
        else delete extraEnv[key]
      }
    }

    const skinsDir = join(ctx.resourcePath, 'assets', 'skins')
    const sandboxTmpDir = join(ctx.gamePath, '.sandbox-tmp')
    const mangoHudConfig = getLinuxMangoHudConfigPath()
    const readOnlyPaths = Array.from(
      new Set([
        ctx.resourcePath,
        ...(ctx.readOnlyPaths ?? []),
        ...(mangoHudConfig ? [mangoHudConfig] : []),
      ].filter(Boolean)),
    )
    const readWritePaths = Array.from(
      new Set([
        ctx.gamePath,
        skinsDir,
        ...(ctx.readWritePaths ?? []),
      ].filter(Boolean)),
    )

    // Redirect JNA/LWJGL/Netty native extract temp dirs away from read-only natives folder
    // into a writable directory inside the sandboxed instance.
    const redirectedPrefixes = [
      '-Djna.tmpdir=',
      '-Dorg.lwjgl.system.SharedLibraryExtractPath=',
      '-Dio.netty.native.workdir=',
    ]
    const rewrittenArgs = Array.from(args).map((arg) => {
      const prefix = redirectedPrefixes.find((p) => arg.startsWith(p))
      return prefix ? `${prefix}${sandboxTmpDir}` : arg
    })
    if (ctx.javaArgIndex !== undefined && ctx.javaArgIndex >= 0 && ctx.javaArgIndex < rewrittenArgs.length) {
      rewrittenArgs.splice(ctx.javaArgIndex + 1, 0, `-Djava.io.tmpdir=${sandboxTmpDir}`)
    }

    const cwd = typeof options?.cwd === 'string'
      ? options.cwd
      : options?.cwd instanceof URL
        ? options.cwd.pathname
        : ctx.gamePath

    const nativeChild = await env.spawn({
      executable: command,
      args: rewrittenArgs,
      ensureDirsExist: [skinsDir, sandboxTmpDir],
      workingDirectory: cwd,
      readOnlyPaths,
      readWritePaths,
      allowNetwork: true,
      isJvm: ctx.isJvm ?? true,
      dieWithParent: ctx.dieWithParent ?? false,
      stdin: 'Pipe',
      stdout: 'Pipe',
      stderr: 'Pipe',
      passthroughEnvironment,
      extraEnvironment: extraEnv,
      appContainerName: 'xmcl.minecraft.sandbox',
      appContainerDescription: 'X Minecraft Launcher Sandbox',
    })

    return wrapSandboxChild(nativeChild)
  }
}

/**
 * Create the OS-backed sandbox environment. In Windows dev (unpackaged
 * Electron) the current executable needs the app entry before the helper
 * argument. Shared by the sandbox middleware and the launch runner child.
 */
export function createSandboxEnv(mod: SandboxNapiModule): Promise<SandboxEnvNative> {
  if (process.platform === 'win32' && process.defaultApp && process.argv[1] && mod.JsSandboxEnv.createWithHelper) {
    return mod.JsSandboxEnv.createWithHelper(process.execPath, [__filename, mod.getHelperArg()])
  }
  return mod.JsSandboxEnv.create()
}

/** Marker argument used to launch the hidden sandbox runner Electron process. */
export const SANDBOX_LAUNCH_RUNNER_ARG = '--xmcl-sandbox-launch-runner'
/** Environment variable carrying the base64 JSON runner metadata. */
export const SANDBOX_LAUNCH_META_ENV = 'XMCL_SANDBOX_LAUNCH_META'

export interface SandboxRunnerMeta {
  gamePath: string
  resourcePath: string
  javaPath: string
  readOnlyPaths: string[]
  extraEnvironment?: Record<string, string>
  useLinuxGameEnvironment?: boolean
}

export function encodeSandboxRunnerMeta(meta: SandboxRunnerMeta): string {
  return Buffer.from(JSON.stringify(meta), 'utf8').toString('base64')
}

export function decodeSandboxRunnerMeta(raw: string): SandboxRunnerMeta {
  const meta = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) as Partial<SandboxRunnerMeta>
  if (!meta || typeof meta !== 'object' || typeof meta.gamePath !== 'string' || typeof meta.javaPath !== 'string') {
    throw new Error('Invalid sandbox runner metadata')
  }
  return {
    gamePath: meta.gamePath,
    resourcePath: typeof meta.resourcePath === 'string' ? meta.resourcePath : meta.gamePath,
    javaPath: meta.javaPath,
    readOnlyPaths: Array.isArray(meta.readOnlyPaths) ? meta.readOnlyPaths.filter((v): v is string => typeof v === 'string') : [],
    extraEnvironment: meta.extraEnvironment && typeof meta.extraEnvironment === 'object' ? meta.extraEnvironment : undefined,
    useLinuxGameEnvironment: meta.useLinuxGameEnvironment === true,
  }
}

/**
 * Prefix args to run the Electron app in sandbox runner mode. In dev Electron
 * needs the app entry before the runner marker.
 */
export function getSandboxRunnerPrefixArgs(
  execPath: string = process.execPath,
  appEntry: string | undefined = __filename,
  defaultApp: boolean = Boolean(process.defaultApp),
  chromiumArgs: string[] = getSandboxRunnerChromiumArgs(),
): string[] {
  return [
    execPath,
    ...chromiumArgs,
    ...(defaultApp && appEntry ? [appEntry] : []),
    SANDBOX_LAUNCH_RUNNER_ARG,
  ]
}

/**
 * Propagate the Chromium sandbox switches the launcher itself needs into the
 * runner Electron process (AppImage always disables Chromium's sandbox, and
 * dev/setuid-less environments may have passed --no-sandbox).
 */
function getSandboxRunnerChromiumArgs(): string[] {
  if (process.env.APPIMAGE || process.argv.includes('--no-sandbox')) return ['--no-sandbox']
  if (process.argv.includes('--disable-setuid-sandbox')) return ['--disable-setuid-sandbox']
  return []
}

/**
 * Wrap a `spawn` implementation so a trusted global/Java-level prepend command
 * runs outside the sandbox and launches a sandboxed java process through the
 * hidden sandbox runner process:
 *
 *   <prepend command ...> <electron> [appEntry] --xmcl-sandbox-launch-runner <java> <args...>
 *
 * The core launch puts the prepend tokens at the beginning of the command/args:
 * `command` is the first prepend token, `args` starts with the remaining
 * prepend tokens followed by java and its args.
 */
export function createSandboxRunnerSpawn(
  meta: SandboxRunnerMeta,
  prependCount: number,
  createProcess: typeof spawn = spawn,
  runnerPrefix: string[] = getSandboxRunnerPrefixArgs(),
): (command: string, args?: ReadonlyArray<string>, options?: SpawnOptions) => ChildProcess {
  const metaRaw = encodeSandboxRunnerMeta(meta)
  const prependRestCount = Math.max(0, prependCount - 1)
  return (command, args = [], options = {}) => {
    const rest = Array.from(args)
    const runnerArgs = [
      ...rest.slice(0, prependRestCount),
      ...runnerPrefix,
      ...rest.slice(prependRestCount),
    ]
    return createProcess(command, runnerArgs, {
      ...options,
      shell: false,
      env: {
        ...(options.env ?? process.env),
        [SANDBOX_LAUNCH_META_ENV]: metaRaw,
      },
    })
  }
}
