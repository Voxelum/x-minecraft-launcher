import { supportsForgeZipIndex } from '@xmcl/instance'
import { clearAotCache, listAotCaches, prepareCache, warmCache } from './AotCache'
import { AotTraining } from './AotTraining'
import { recoverRestore } from '~/infra/recoverRestore'
import { getRestoreGate } from '~/infra/restoreGate'
import { getResolvedVersionHeader, MinecraftFolder, type LaunchOption as ResolvedLaunchOptions, type ResolvedVersion, type ServerOptions, type ResolvedServerVersion, createMinecraftProcessWatcher, generateArguments, generateArgumentsServer, launch, launchServer } from '@xmcl/core'
import { AUTHORITY_DEV, createPromiseSignal, type CreateLaunchShortcutOptions, type GameProcess, type LaunchService as ILaunchService, LaunchException, type LaunchOptions, LaunchServiceKey, isDemoUserProfile } from '@xmcl/runtime-api'
import { offline } from '@xmcl/user'
import { ChildProcess, spawn } from 'child_process'
import createDesktopShortcut, { type ShortcutOptions } from 'create-desktop-shortcuts'
import vbTextContent from 'create-desktop-shortcuts/src/windows.vbs'
import { randomUUID } from 'crypto'
import { constants, existsSync } from 'fs'
import { access, stat, writeFile } from 'fs-extra'
import { basename, dirname, join } from 'path'
import { Readable } from 'stream'
import { finished } from 'stream/promises'
import { setTimeout } from 'timers/promises'
import { Inject, LauncherAppKey, type PathResolver, kGameDataPath } from '~/app'
import { type EncodingWorker, kEncodingWorker } from '~/encoding'
import { AbstractService, ExposeServiceKey } from '~/service'
import { type UserTokenStorage, kUserTokenStorage } from '~/user'
import { kYggdrasilSeriveRegistry } from '~/user/YggdrasilSeriveRegistry'
import { IS_DEV } from '~/constant'
import { normalizeCommandLine } from './utils/cmd'
import { supportsQuickPlay } from './quickPlay'
import { isSystemError } from '@xmcl/utils'
import { VersionService } from './VersionService'
import { LauncherApp } from '../app/LauncherApp'
import { UTF8 } from '../util/encoding'
import type { LaunchMiddleware } from './LaunchMiddleware'
import { ensureDir } from '@xmcl/installer/utils'
import { LaunchHistoryStore } from './LaunchHistoryStore'
import { runWithInternalSpan } from '../infra/telemetry_context'
import { javaRuntimeLockKey, withJavaRuntimeLock } from '../java/javaRuntimeLock'

type TrackedGameProcess = GameProcess & {
  process: ChildProcess
  launchId: string
  gameLogAmbiguous: boolean
}

const MAX_LAUNCH_OUTPUT_LENGTH = 1024 * 1024

@ExposeServiceKey(LaunchServiceKey)
export class LaunchService extends AbstractService implements ILaunchService {
  private processes: Record<number, TrackedGameProcess> = {}
  private launchHistory: LaunchHistoryStore

  private middlewares: LaunchMiddleware[] = []

  constructor(@Inject(LauncherAppKey) app: LauncherApp,
    @Inject(kGameDataPath) private getPath: PathResolver,
    @Inject(kUserTokenStorage) private userTokenStorage: UserTokenStorage,
    @Inject(kEncodingWorker) private encoder: EncodingWorker,
    @Inject(VersionService) private versionService: VersionService,
  ) {
    super(app)
    this.launchHistory = new LaunchHistoryStore(this.getAppDataPath('launch-history'))
    getRestoreGate(app).guardMethods(this, ['launch'])
  }

  registerMiddleware(plugin: LaunchMiddleware) {
    this.middlewares.push(plugin)
  }

  getProcesses(): number[] {
    return (Object.keys(this.processes).map(v => Number(v)))
  }

  async #isValidAndExeucatable(javaPath: string) {
    return await access(javaPath, constants.X_OK).then(() => true).catch(() => false)
  }

  /**
   * Execute pre-launch command
   * @param command The command to execute
   * @param cwd The working directory
   * @param operationId The operation id
   */
  async #execPreCommand(command: string, cwd: string): Promise<void> {
    if (!command.trim()) return;

    this.log(`Executing pre-launch command: ${command}`);
    try {
      const process = spawn(command, {
        shell: true,
        cwd,
        stdio: 'pipe',
      });

      return await new Promise<void>((resolve, reject) => {
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];

        process.stdout?.on('data', (data) => {
          stdoutChunks.push(Buffer.from(data));
          this.log(`[Pre-Launch CMD] ${data.toString('utf-8').trim()}`);
        });

        process.stderr?.on('data', (data) => {
          stderrChunks.push(Buffer.from(data));
          this.warn(`[Pre-Launch CMD Error] ${data.toString('utf-8').trim()}`);
        });

        process.on('error', (err) => {
          this.warn(`Pre-launch command failed: ${err.message}`);
          reject(new LaunchException({ type: 'launchPreExecuteCommandFailed', command, error: err.message }, 'Failed to execute pre-command'));
        });

        process.on('exit', (code) => {
          if (code === 0) {
            this.log('Pre-launch command executed successfully');
            resolve();
          } else {
            const stderr = Buffer.concat(stderrChunks).toString('utf-8');
            const error = `Pre-launch command exited with code ${code}. Error: ${stderr}`;
            reject(new LaunchException({ type: 'launchPreExecuteCommandFailed', command, error }, 'Pre-launch command failed'));
          }
        });
      });
    } catch (e) {
      this.warn(`Failed to spawn pre-launch command: ${e}`);
      throw new LaunchException({ type: 'launchPreExecuteCommandFailed', command, error: (e as Error).message }, 'Failed to execute pre-command');
    }
  }

  async generateServerOptions(options: LaunchOptions, version: ResolvedServerVersion) {
    const javaPath = options.java

    const yggdrasilAgent = options.yggdrasilAgent

    const minecraftFolder = new MinecraftFolder(options.gameDirectory)

    const minMemory: number | undefined = options.minMemory
    const maxMemory: number | undefined = options.maxMemory
    const jvmArgs = [...version.arguments.jvm]
    if (options.vmOptions) {
      jvmArgs.push(...options.vmOptions)
    }
    const mcArgs = [...version.arguments.game]
    if (options.mcOptions) {
      mcArgs.push(...options.mcOptions)
    }

    const mc = MinecraftFolder.from(this.getPath())
    const classPath = version.libraries
      .filter((lib) => !lib.isNative)
      .map((lib) => mc.getLibraryByPath(lib.download.path))
    const usesModulePath = jvmArgs.some((arg) => arg === '-p' || arg === '--module-path')
    if (!version.jar && version.mainClass && !usesModulePath) {
      classPath.push(mc.getVersionJar(version.minecraftVersion, 'server'))
    }
    const prepend = normalizeCommandLine(options.prependCommand)

    /**
     * Build launch condition
     */
    const launchOptions: ServerOptions & { version: ResolvedServerVersion } = {
      version,
      javaPath,
      minMemory,
      maxMemory,

      mainClass: version.mainClass,
      serverExectuableJarPath: version.jar ? mc.getLibraryByPath(version.jar) : undefined,
      classPath,

      extraExecOption: {
        shell: prepend && prepend.length > 0,
        detached: true,
        windowsHide: true,
        cwd: minecraftFolder.getPath('server'),
        env: { ...process.env, ...options.env },
      },

      extraJVMArgs: jvmArgs,
      extraMCArgs: mcArgs,
      prependCommand: prepend,

      nogui: options.nogui,
    }

    return launchOptions
  }

  async #generateOptions(options: LaunchOptions, version: ResolvedVersion, accessToken?: string) {
    const user = options.user
    const demo = isDemoUserProfile(user)
    const gameProfile = user.profiles[user.selectedProfile] ?? offline('Steve').selectedProfile
    const javaPath = options.java
    const yggdrasilAgent = options.yggdrasilAgent

    const minecraftFolder = new MinecraftFolder(options.gameDirectory)

    const minMemory: number | undefined = options.minMemory
    const maxMemory: number | undefined = options.maxMemory

    const launcherName = `XMCL (${this.app.version})`
    const javawPath = join(dirname(javaPath), process.platform === 'win32' ? 'javaw.exe' : 'javaw')
    const validJavaPath = await this.#isValidAndExeucatable(javawPath) ? javawPath : javaPath
    const prepend = normalizeCommandLine(options.prependCommand)
    /**
     * Build launch condition
     */
    const launchOptions: ResolvedLaunchOptions & { version: ResolvedVersion } = {
      gameProfile,
      accessToken,
      properties: {},
      gamePath: minecraftFolder.root,
      resourcePath: this.getPath(),
      javaPath: validJavaPath,
      minMemory,
      maxMemory,
      version,
      server: options.server
        ? {
          ip: options.server.host,
          port: options.server.port,
        }
        : undefined,
      extraExecOption: {
        shell: prepend && prepend.length > 0,
        detached: true,
        cwd: minecraftFolder.root,
        env: { ...process.env, ...options.env },
      },
      extraJVMArgs: options.vmOptions?.filter(v => !!v),
      extraMCArgs: options.mcOptions?.filter(v => !!v),
      launcherBrand: options?.launcherBrand ?? launcherName,
      launcherName: options?.launcherName ?? launcherName,
      prependCommand: prepend,
      yggdrasilAgent,
      resolution: options.resolution,
      useHashAssetsIndex: true,
      platform: {
        arch: process.arch,
        name: this.app.platform.os,
        version: this.app.platform.osRelease,
      },
      demo,
      prechecks: [],
    }

    const getAddress = () => {
      const address = this.app.server.address()
      if (address) {
        if (typeof address === 'string') {
          return `http://localhost${address.substring(address.indexOf(':'))}/yggdrasil`
        }
        return `http://localhost:${address.port}/yggdrasil`
      }
      throw (new Error(`Unexpected state. The OfflineYggdrasilServer does not initialized? Listening: ${this.app.server.listening}`))
    }

    if (launchOptions.yggdrasilAgent) {
      launchOptions.yggdrasilAgent.server = launchOptions.yggdrasilAgent.server === AUTHORITY_DEV
        ? getAddress()
        : launchOptions.yggdrasilAgent.server
      launchOptions.extraJVMArgs?.push(
        '-Dauthlibinjector.debug',
      )

      const reg = await this.app.registry.get(kYggdrasilSeriveRegistry)
      const auth = reg.getYggdrasilServices().find(y => y.url === user.authority)
      if (auth?.authlibInjector) {
        const injectedBase64 = Buffer.from(JSON.stringify(auth.authlibInjector)).toString('base64')
        launchOptions.extraJVMArgs?.push(`-Dauthlibinjector.yggdrasil.prefetched=${injectedBase64}`)
      }
    }

    if (options.server) {
      launchOptions.server = {
        ip: options.server.host,
        port: options.server?.port,
      }
      launchOptions.quickPlayMultiplayer = `${options.server.host}${options.server.port ? `:${options.server.port}` : ''}`
    } else if (options.world) {
      // `--quickPlaySingleplayer` exists since Minecraft 1.20 and takes the
      // save folder name. Older clients treat the argument as unknown and
      // fail to start, so the pinned world is ignored there. A world that was
      // renamed or deleted since the pin was created is also skipped instead
      // of launching with a dangling target.
      const quickPlaySupported = supportsQuickPlay(version.minecraftVersion)
      if (!quickPlaySupported) {
        this.warn(`Ignore quick play target world "${options.world}" since Minecraft ${version.minecraftVersion} does not support --quickPlaySingleplayer`)
      } else if (
        options.world === '.' ||
        options.world === '..' ||
        options.world !== basename(options.world) ||
        options.world.includes('/') ||
        options.world.includes('\\')
      ) {
        this.warn(`Ignore quick play target world "${options.world}" since it is not a plain save folder name`)
      } else {
        const worldPath = minecraftFolder.getPath('saves', options.world)
        const worldStat = await stat(worldPath).catch(() => undefined)
        if (worldStat?.isDirectory()) {
          launchOptions.quickPlaySingleplayer = options.world
        } else {
          this.warn(`Ignore quick play target world "${options.world}" since the save no longer exists at ${worldPath}`)
        }
      }
    }

    return launchOptions
  }

  async generateArguments(options: LaunchOptions) {
    try {
      if (options.side === 'client') {
        const user = options.user
        const javaPath = options.java

        let version: ResolvedVersion | undefined

        if (options.version) {
          this.log(`Override the version: ${options.version}`)
          try {
            version = await this.versionService.resolveLocalVersion(options.version)
          } catch (e) {
            this.warn(`Cannot use override version: ${options.version}`)
            this.warn(e)
          }
        }

        if (!version) {
          throw new LaunchException({
            type: 'launchNoVersionInstalled',
            options,
          })
        }

        if (!javaPath) {
          throw new LaunchException({ type: 'launchNoProperJava', javaPath: javaPath || '' }, 'Cannot launch without a valid java')
        }
        if (!(await this.#isValidAndExeucatable(javaPath))) {
          throw new LaunchException({ type: 'launchNoProperJava', javaPath }, 'Java executable is missing or not runnable')
        }

        const accessToken = user ? await this.userTokenStorage.get(user).catch(() => undefined) : undefined
        const _options = await this.#generateOptions(options, version, accessToken)
        const args = await generateArguments(_options)

        return args
      } else {
        const version = await this.versionService.resolveServerVersion(options.version)
        const launchOptions = await this.generateServerOptions(options, version)
        const args = generateArgumentsServer(launchOptions)
        return args
      }
    } catch (e) {
      if (e instanceof LaunchException) {
        throw e
      }
      if (e instanceof Error) {
        if (!e.stack) {
          e.stack = new Error().stack
        }
        if (e.name === 'Error') {
          Object.assign(e, {
            name: 'LaunchGeneralError',
          })
        }
      }
      throw e
    }
  }

  async #track<T>(
    operation: () => Promise<T>,
    phase: string,
    attributes?: Record<string, string>,
  ): Promise<T> {
    return runWithInternalSpan(`launch.${phase}`, operation, {
      'launch.phase': phase,
      ...attributes,
    })
  }

  /**
   * Launch the current selected instance. This will return a boolean promise indeicate whether launch is success.
   * @returns Does this launch request success?
   */
  closeTrainingWindow?: (pid: number) => Promise<void>
  private trainings = new Map<string, AotTraining>()
  private starting = new Map<string, number>()

  private clearingAot = false

  async listAotCaches(version: string) {
    return listAotCaches(this.getPath(), version)
  }

  async clearAotCache({ version, path }: { version: string; path: string }) {
    if (this.clearingAot || this.starting.size || this.trainings.size ||
        Object.values(this.processes).some(p => p.options.version === version)) throw Error('busy')
    this.clearingAot = true
    try {
      await clearAotCache(this.getPath(), version, path)
    } finally {
      this.clearingAot = false
    }
  }

  private warming?: Promise<void>
  private pendingVersions = new Set<string>()

  async warmAot(versions: string[]) {
    this.pendingVersions = new Set(versions.filter(v => /^(?:1\.21\.1|2[6-9]\.[\w.-]+)$/.test(v)))
    this.warming ??= this.warmVersions().finally(() => { this.warming = undefined })
    return this.warming
  }

  private async warmVersions() {
    while (this.pendingVersions.size) {
      const id = this.pendingVersions.values().next().value!
      this.pendingVersions.delete(id)
      try {
        const version = await this.versionService.resolveLocalVersion(id)
        await warmCache(this.getPath(), version)
      } catch {
        // Missing versions and caches are handled by the normal launch path.
      }
    }
  }

  async cancelAot({ path, force }: { path: string; force?: boolean }) {
    await this.trainings.get(path)?.cancel(force)
  }

  async launch(options: LaunchOptions) {
    if (options.side === 'server') return this.#startGame(options)
    const path = options.gameDirectory
    const notify = (phase: string) => this.emit('aot-status', { path, phase })
    const train = options.vanillaAot === 'train'
    if (this.trainings.has(path) || (train && (this.starting.has(path) ||
        Object.values(this.processes).some(p => p.options.gameDirectory === path)))) {
      throw Error('AOT instance busy')
    }
    this.starting.set(path, (this.starting.get(path) ?? 0) + 1)
    const task = train ? new AotTraining(notify, () => this.trainings.delete(path), (child, force) => this.killClient(child, force), this.closeTrainingWindow) : undefined
    if (task) {
      this.trainings.set(path, task)
      options = { ...options, server: undefined, world: undefined, hideLauncher: false }
      notify('checking')
    }
    try {
      const pid = await this.#startGame(options, task)
      if (task && !task.child) await task.finish('failed')
      return pid
    } catch (e) {
      if (task && !task.child) {
        const message = e instanceof Error ? e.message : ''
        const phase = ['cancelled', 'busy', 'agent', 'menuUnsupported', 'java'].includes(message) ? message : 'failed'
        await task.finish((e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'space' : phase)
      }
      throw e
    } finally {
      const n = (this.starting.get(path) ?? 1) - 1
      if (n) this.starting.set(path, n)
      else this.starting.delete(path)
    }
  }

  async #startGame(options: LaunchOptions, task?: AotTraining) {
    await recoverRestore(this.app)
    // E2E hook: when XMCL_E2E_NO_LAUNCH is set, never spawn a real Java
    // process. Emit synthetic minecraft-start / window-ready events so the
    // renderer reflects a "launched" state, then return a fake pid. The
    // process is also recorded in #processes so kill() works during tests.
    if (process.env.XMCL_E2E_NO_LAUNCH) {
      const fakePid = Math.floor(Math.random() * 100_000) + 100_000
      const operationId = options.operationId || randomUUID()
      const launchId = randomUUID()
      const startTime = Date.now()
      this.log(`[E2E] XMCL_E2E_NO_LAUNCH set; skipping real Java spawn (pid=${fakePid}).`)
      void this.launchHistory.begin(options.gameDirectory, {
        launchId,
        operationId,
        pid: fakePid,
        side: options.side ?? 'client',
        version: options.version,
        minecraft: 'e2e-stub',
        startedAt: startTime,
      })
      this.emit('minecraft-start', {
        pid: fakePid,
        launchId,
        operationId,
        minecraft: 'e2e-stub',
        ...options,
        startTime,
      })
      // Pretend the window came up after a short delay.
      setTimeout(500).then(() => {
        void this.launchHistory.markReady(options.gameDirectory, launchId, Date.now()).catch(e => this.warn(e))
        this.emit('minecraft-window-ready', { pid: fakePid, launchId, ...options })
      })
      return fakePid
    }
    try {
      const user = options.user
      const javaPath = options.java
      const side = options.side ?? 'client'

      let version: ResolvedVersion | ResolvedServerVersion | undefined
      const operationId = options.operationId || randomUUID()
      const launchId = randomUUID()

      try {
        if (side === 'client') {
          version = await this.#track(
            () => this.versionService.resolveLocalVersion(options.version),
            'resolve_version',
          )
        } else {
          version = await this.#track(
            () => this.versionService.resolveServerVersion(options.version),
            'resolve_version',
          )
        }
      } catch (e) {
        throw new LaunchException({
          type: 'launchNoVersionInstalled',
          options,
        })
      }

      this.log(`Will launch with ${version.id} version.`)

      if (!javaPath) {
        throw new LaunchException({ type: 'launchNoProperJava', javaPath: javaPath || '' }, 'Cannot launch without a valid java')
      }

      // Execute pre-launch command if specified
      if (options.preExecuteCommand) {
        this.log(`Executing pre-execute command: ${options.preExecuteCommand}`)
        await this.#track(
          () => this.#execPreCommand(options.preExecuteCommand!, options.gameDirectory),
          'pre_execute_command',
        )
      }

      let spawnProcess: () => Promise<ChildProcess>
      const context: Record<string, any> = {}
      let launchOptions: (ResolvedLaunchOptions | ServerOptions)
      if ('inheritances' in version) {
        const accessToken = user
          ? await this.#track(
              () => this.userTokenStorage.get(user).catch(() => undefined),
              'get_user_token',
            )
          : undefined
        const op = await this.#generateOptions(options, version, accessToken)
        launchOptions = op
        for (const plugin of this.middlewares) {
          try {
            await this.#track(
              () => plugin.onBeforeLaunch(options, { version, options: op, side: 'client' }, context),
              'middleware',
              { 'launch.middleware.name': plugin.name },
            )
          } catch (e) {
            this.warn('Fail to run plugin')
            this.error(e as any)
            if (e instanceof LaunchException) throw e
          }
        }

        if (op.server) {
          this.log('Launching a server')
        }

        if (options.vanillaAot && context.elyByAuthlibReplaced) {
          if (task) throw Error('agent')
          options.vanillaAot = undefined
        }
        if (options.vanillaAot) {
          // Probe a separate candidate. A missing or obsolete cache must not
          // silently change the JVM, arguments or environment of a normal launch.
          const candidate = {
            ...op,
            extraExecOption: { ...op.extraExecOption, env: { ...op.extraExecOption?.env } },
          }
          if (!task && options.aotJava) {
            candidate.javaPath = options.aotJava.path
            candidate.extraJVMArgs = options.aotJava.vmOptions.filter(Boolean)
          }
          // javaw does not reliably expose the diagnostic output needed for title
          // screen detection and strict verification. Hide the console instead.
          if (process.platform === 'win32') {
            const consoleJava = join(dirname(candidate.javaPath), 'java.exe')
            if (await this.#isValidAndExeucatable(consoleJava)) {
              candidate.javaPath = consoleJava
              candidate.extraExecOption.windowsHide = true
            }
          }
          if (process.platform === 'linux' && !/utf-?8/i.test(process.env.LC_ALL || process.env.LANG || '')) {
            candidate.extraExecOption.env.LC_ALL = 'en_US.UTF-8'
          }
          try {
            if (this.clearingAot) throw Error('busy')
            if (JSON.stringify(op.extraJVMArgs ?? []) !== JSON.stringify(options.vmOptions?.filter(Boolean) ?? [])) {
              throw Error('unsupported') // Never discard arguments added by launch middleware.
            }
            const cache = await prepareCache(this.getPath(), candidate, version, !!task)
            Object.assign(op, candidate)
            if (!task) options = { ...options, java: op.javaPath, vmOptions: op.extraJVMArgs }
            if (task) {
              const spawnClient = op.spawn
              op.spawn = (command, args, options) => {
                // Core performs asynchronous checks before creating the JVM.
                task.check()
                return spawnClient ? spawnClient(command, args, options) : spawn(command, args ?? [], options ?? {})
              }
              task.cache = cache
              task.check()
              this.emit('aot-status', { path: options.gameDirectory, phase: 'launching' })
            }
            // Mojang 1.21.1 mappings: TitleScreen.render(GuiGraphics,int,int,float).
            const menuCommands = version.id === '1.21.1' ? [
              '-XX:CompileCommand=PrintCompilation,fof::a(Lfhz;IIF)V',
              '-XX:CompileCommand=CompileThresholdScaling,fof::a(Lfhz;IIF)V,0.01',
            ] : [
              '-XX:CompileCommand=PrintCompilation,net.minecraft.client.gui.screens.TitleScreen::extractRenderState',
              '-XX:CompileCommand=CompileThresholdScaling,net.minecraft.client.gui.screens.TitleScreen::extractRenderState,0.01',
              '-XX:CompileCommand=PrintCompilation,net.minecraft.client.gui.screens.TitleScreen::render',
            ]
            const trainingArgs = task ? ['-XX:AOTMode=record', ...menuCommands] : []
            op.clientJar = cache.clientJar
            // NVIDIA's threaded GL driver can stall 1.21.1 on synchronous glGenTextures.
            // Limit the workaround to verified AOT playback and respect explicit overrides.
            const env = op.extraExecOption?.env
            if (!task && version.id === '1.21.1' && process.platform === 'linux' &&
                env && env.__GL_THREADED_OPTIMIZATIONS === undefined && existsSync('/proc/driver/nvidia/version')) {
              env.__GL_THREADED_OPTIMIZATIONS = '0'
            }
            op.extraJVMArgs = [...(op.extraJVMArgs ?? []), ...trainingArgs, cache.argument]
          } catch (e) {
            if (task) throw e
            options = { ...options, vanillaAot: undefined, aotJava: undefined }
            this.emit('aot-status', { path: options.gameDirectory, phase: 'invalid' })
          }
        }
        if (options.forgeZipIndex && !options.vanillaAot) {
          try {
            const { minecraft, forge, neoforge, fabric, quilt } = getResolvedVersionHeader(version)
            if (supportsForgeZipIndex({ minecraft, forge, neoForged: neoforge, fabricLoader: fabric, quiltLoader: quilt })) {
              const { prepareForgeZipIndex } = await import('./forgeZip')
              const agent = await prepareForgeZipIndex(this.app.appDataPath)
              op.extraJVMArgs = [...(op.extraJVMArgs ?? []), agent]
            }
          } catch (e) {
            this.warn('Cannot prepare Forge ZIP index, launching without it', e)
          }
        }
        this.log('Launching client with these option...')
        this.log(JSON.stringify(op, (k, v) => (k === 'accessToken' ? '***' : v), 2))
        spawnProcess = async () => {
          try {
            return await this.#track(() => launch(op), 'spawn_process')
          } catch (e) {
            if (isSystemError(e) && e.code === 'EPERM') {
              throw new LaunchException({ type: 'launchJavaNoPermission', javaPath: op.javaPath }, 'Fail to spawn process')
            }
            throw e
          }
        }
      } else {
        launchOptions = await this.generateServerOptions(options, version)
        for (const plugin of this.middlewares) {
          try {
            await this.#track(
              () => plugin.onBeforeLaunch(options, { side: 'server', version, options: launchOptions }, context),
              'middleware',
              { 'launch.middleware.name': plugin.name },
            )
          } catch (e) {
            this.warn('Fail to run plugin', plugin)
            this.error(e as any)
            if (e instanceof LaunchException) throw e
          }
        }

        this.log('Launching server with these option...')
        this.log(JSON.stringify(launchOptions, (k, v) => (k === 'accessToken' ? '***' : v), 2))
        const serverOptions = launchOptions
        if (typeof serverOptions.extraExecOption?.cwd === 'string') {
          await ensureDir(serverOptions.extraExecOption.cwd)
        }
        spawnProcess = () => this.#track(() => launchServer(serverOptions), 'spawn_process')
      }

      const javaLockKey = javaRuntimeLockKey(this.app, launchOptions.javaPath, this.getPath('jre'))
      return await withJavaRuntimeLock(this.app, javaLockKey, async () => {
        task?.check()
        const process = await spawnProcess()
        task?.watch(process)
        if (typeof process.pid !== 'number') {
          const err = await Promise.race([
            setTimeout(1000),
            new Promise<Error>((resolve) => {
              process.once('error', (e) => {
                if (isSystemError(e) && e.code === 'ENOENT' && e.syscall?.startsWith('spawn')) {
                  resolve(new LaunchException({ type: 'launchInvalidJavaPath', javaPath }, javaPath + '; ' + e.path))
                } else {
                  if (e.name === 'Error') {
                    Object.assign(e, {
                      name: 'LaunchSpawnProcessError',
                    })
                  }
                  resolve(e)
                }
              })
            }),
          ])
          if (err) {
            this.error(err)
            throw err
          }
          throw new LaunchException({ type: 'launchSpawnProcessFailed' })
        }
        const processData = {
          pid: process.pid,
          options: { ...options, java: launchOptions.javaPath },
          process,
          side,
          ready: false,
          launchId,
          gameLogAmbiguous: false,
        }
        this.processes[process.pid] = processData

        for (const tracked of Object.values(this.processes)) {
          if (tracked.pid !== process.pid && tracked.options.gameDirectory === options.gameDirectory) {
            tracked.gameLogAmbiguous = true
            processData.gameLogAmbiguous = true
          }
        }

        const watcher = createMinecraftProcessWatcher(process)
        const errorLogs = [] as string[]
        const stdLogs = [] as string[]
        const startTime = Date.now()
        let launchOutput = ''
        const appendLaunchOutput = (stream: 'stdout' | 'stderr', content: string) => {
          launchOutput += `[${stream}] ${content}`
          if (launchOutput.length > MAX_LAUNCH_OUTPUT_LENGTH) {
            launchOutput = `[earlier output truncated]\n${launchOutput.slice(-MAX_LAUNCH_OUTPUT_LENGTH)}`
          }
        }
        void this.launchHistory.begin(options.gameDirectory, {
          launchId,
          operationId,
          pid: process.pid,
          side,
          version: version.id,
          minecraft: version.minecraftVersion,
          startedAt: startTime,
        }).catch(e => this.warn(e))
        this.emit('minecraft-start', {
          pid: process.pid,
          launchId,
          operationId,
          minecraft: version.minecraftVersion,
          ...options,
          startTime,
        })

        let encoding = undefined as string | undefined
        const processError = async (buf: Buffer) => {
          const index = errorLogs.push('') - 1
          if (!encoding) {
            encoding = await this.encoder.guessEncodingByBuffer(buf).catch(e => UTF8) || UTF8
          }
          const result = await this.encoder.decode(buf, encoding)
          appendLaunchOutput('stderr', result)
          this.emit('minecraft-stderr', { pid: process.pid, stderr: result })
          errorLogs[index] = result
          this.warn(result)
        }
        const processLog = async (buf: Buffer) => {
          const index = processData.ready ? -1 : stdLogs.push('') - 1
          if (!encoding) {
            encoding = await this.encoder.guessEncodingByBuffer(buf).catch(e => UTF8) || UTF8
          }
          const result = await this.encoder.decode(buf, encoding)
          appendLaunchOutput('stdout', result)
          this.emit('minecraft-stdout', { pid: process.pid, stdout: result })
          if (!processData.ready && index !== -1) {
            stdLogs[index] = result
          }
        }

        // Retaining a promise per chunk until exit can exceed Promise.all's
        // element limit on long-running games. Wait only for in-flight work.
        const logsDrained = createPromiseSignal()
        let pendingLogChunks = 0
        let exited = false
        const trackLog = (processChunk: (buf: Buffer) => Promise<void>) => async (buf: Buffer) => {
          pendingLogChunks += 1
          try {
            await processChunk(buf)
          } catch (e) {
            this.error(e as Error)
          } finally {
            pendingLogChunks -= 1
            if (exited && pendingLogChunks === 0) logsDrained.resolve()
          }
        }
        process.stderr?.on('data', trackLog(processError))
        process.stdout?.on('data', trackLog(processLog))

        watcher.on('error', (err) => {
          this.emit('error', err)
        }).on('minecraft-exit', ({ code, signal, crashReport, crashReportLocation }) => {
          const endTime = Date.now()
          const playTime = endTime - startTime

          if (crashReport && code === 0) {
            code = 1
          }

          this.log(`Minecraft exit: ${code}, signal: ${signal}`)
          if (crashReportLocation) {
            crashReportLocation = crashReportLocation.substring(0, crashReportLocation.lastIndexOf('.txt') + 4)
          }
          exited = true
          if (pendingLogChunks === 0) logsDrained.resolve()
          void logsDrained.promise.then(async () => {
            const errorLog = errorLogs.join('')
            const stdLog = stdLogs.join('')
            for (const plugin of this.middlewares) {
              try {
                plugin.onAfterLaunch?.({ code, signal, crashReport, crashReportLocation, errorLog }, options, { version, options: launchOptions, side } as any, context)
              } catch (e) {
                this.warn('Fail to run plugin')
                this.error(e as any)
              }
            }

            const logsDirectory = side === 'server'
              ? join(options.gameDirectory, 'server', 'logs')
              : join(options.gameDirectory, 'logs')
            const resolveLaunchLog = async (name: string) => {
              if (processData.gameLogAmbiguous) return undefined
              const path = join(logsDirectory, name)
              return stat(path).then(value => value.mtimeMs >= startTime && value.mtimeMs <= endTime + 2_000 ? path : undefined).catch(() => undefined)
            }
            const [gameLogPath, debugLogPath] = await Promise.all([
              resolveLaunchLog('latest.log'),
              resolveLaunchLog('debug.log'),
            ])
            await this.launchHistory.complete(options.gameDirectory, launchId, {
              endedAt: endTime,
              exitCode: code,
              signal,
              crashed: code !== 0 || !!crashReport || !!crashReportLocation,
              crashReportPath: crashReportLocation,
              crashReport,
              launcherOutput: launchOutput,
              gameLogPath,
              debugLogPath,
              gameLogAmbiguous: processData.gameLogAmbiguous,
            }).catch(e => this.warn(e))

            this.emit('minecraft-exit', {
              pid: process.pid,
              launchId,
              ...options,
              code,
              operationId,
              signal,
              crashReport,
              duration: playTime,
              crashReportLocation: crashReportLocation ? crashReportLocation.replace('\r\n', '').trim() : '',
              errorLog,
              stdLog,
              elyByAuthlibReplaced: context.elyByAuthlibReplaced,
              elyByMinecraftVersion: context.elyByMinecraftVersion,
            })
          }).catch(e => this.error(e))
          delete this.processes[processData.pid]
        }).on('minecraft-window-ready', () => {
          processData.ready = true
          stdLogs.splice(0, stdLogs.length)
          void this.launchHistory.markReady(options.gameDirectory, launchId, Date.now()).catch(e => this.warn(e))
          this.emit('minecraft-window-ready', { pid: processData.pid, launchId, ...options })
        })
        process.unref()

        return process.pid
      })
    } catch (e) {
      this.error(e as Error)
      if (e instanceof LaunchException) {
        throw e
      }
      if (e instanceof Error) {
        if (!e.stack) {
          e.stack = new Error().stack
        }
        if (e.name === 'Error') {
          Object.assign(e, {
            name: 'LaunchGeneralError',
          })
        }
      }
      throw e
    }
  }

  private killClient(child: ChildProcess, force = false) {
    if (force) this.#forceKill(child)
    else child.kill()
  }

  async kill(pid: number, force?: boolean) {
    const process = this.processes[pid]
    if (process?.options.vanillaAot === 'train') {
      return this.cancelAot({ path: process.options.gameDirectory, force })
    }
    if (process) {
      if (process.side === 'client') {
        this.killClient(process.process, force)
      } else {
        if (process.ready && !force) {
          process.process.stdin?.write('/stop\n')
        } else if (force) {
          this.#forceKill(process.process)
        } else {
          process.process.kill()
        }
      }
    }
  }

  async sendServerCommand(pid: number, command: string): Promise<boolean> {
    const process = this.processes[pid]
    if (!process || process.side !== 'server') {
      return false
    }
    const stdin = process.process.stdin
    if (!stdin || stdin.destroyed || !stdin.writable) {
      return false
    }
    const line = command.endsWith('\n') ? command : `${command}\n`
    return await new Promise<boolean>((resolve) => {
      stdin.write(line, (err) => {
        if (err) {
          this.warn(`Failed to write server command to pid ${pid}: ${err.message}`)
          resolve(false)
        } else {
          resolve(true)
        }
      })
    })
  }

  /**
   * Force-terminate a child process and (best-effort) its descendants.
   *
   * On Windows we use `taskkill /F /T /PID <pid>` so child processes spawned
   * by the JVM (e.g. native helpers) are also killed, since `process.kill()`
   * only terminates the immediate child. On Unix we send SIGKILL.
   * See gh #1395.
   */
  #forceKill(proc: ChildProcess) {
    if (typeof proc.pid !== 'number') return
    if (process.platform === 'win32') {
      try {
        const killer = spawn('taskkill', ['/pid', String(proc.pid), '/f', '/t'], {
          stdio: 'ignore',
          windowsHide: true,
        })
        killer.on('error', (e) => {
          this.warn(`Failed to spawn taskkill for pid ${proc.pid}: ${e.message}`)
          // Fall back to direct termination
          try { proc.kill('SIGKILL' as any) } catch (err) { this.warn(err as any) }
        })
      } catch (e) {
        this.warn(e as Error)
        try { proc.kill('SIGKILL' as any) } catch (err) { this.warn(err as any) }
      }
    } else {
      try {
        proc.kill('SIGKILL')
      } catch (e) {
        this.warn(e as Error)
      }
    }
  }

  async getGameProcess(pid: number): Promise<GameProcess | undefined> {
    const proc = this.processes[pid]
    if (!proc) return undefined
    return {
      pid: proc.pid,
      launchId: proc.launchId,
      side: proc.side,
      ready: proc.ready,
      options: proc.options,
    }
  }

  async getGameProcesses(): Promise<GameProcess[]> {
    return Object.values(this.processes).map(v => ({
      pid: v.pid,
      launchId: v.launchId,
      side: v.side,
      ready: v.ready,
      options: v.options,
    }))
  }

  isParked(instancePath: string): boolean {
    for (const p of Object.values(this.processes)) {
      if (p.options.gameDirectory === instancePath) {
        return true
      }
    }
    return false
  }

  async createLaunchShortcut(options: CreateLaunchShortcutOptions): Promise<void> {
    const iconUrl = options.icon

    const instanceIcoPath = process.platform === 'win32'
      ? join(options.instancePath, 'icon.ico')
      : join(options.instancePath, 'icon.png')
    if (iconUrl) {
      const { body } = await this.app.protocol.handle({ method: "GET", url: iconUrl, })
      let buffer: Buffer
      if (body) {
        if (body instanceof Buffer) {
          buffer = body
        } else if (body instanceof Readable) {
          const buffers = [] as Buffer[]
          body.on('data', (b) => {
            buffers.push(b)
          })
          await finished(body)
          buffer = Buffer.concat(buffers)
        } else {
          buffer = Buffer.from(body)
        }
        if (process.platform === 'win32') {
          const { createICO } = await import('png2icons')
          const result = createICO(buffer, 0, 0, true, true)
          if (result) {
            buffer = result
          }
        }
        await writeFile(instanceIcoPath, buffer)
      }
    }

    const shortcutOptions: ShortcutOptions = {}

    const launchArgs = IS_DEV
      ? `"${process.argv[1]}" launch "${options.userId}" "${options.instancePath}"`
      : `launch "${options.userId}" "${options.instancePath}"`

    if (process.platform === 'win32') {
      const c = vbTextContent
      const vbPath = join(this.app.appDataPath, 'vbscript.vbs')
      await writeFile(vbPath, c, { encoding: 'utf-8' })
      shortcutOptions.windows = {
        VBScriptPath: vbPath,
        filePath: process.execPath,
        outputPath: dirname(options.destination),
        name: basename(options.destination),
        icon: instanceIcoPath,
        arguments: launchArgs,
      }
      if (!existsSync(shortcutOptions.windows!.icon!)) {
        delete shortcutOptions.windows.icon
      }
    } else {
      const outputDir = dirname(options.destination)
      const absoluteOutputDir = require("path").resolve(outputDir)
      await ensureDir(absoluteOutputDir)
      shortcutOptions.linux = {
        filePath: process.execPath,
        outputPath: absoluteOutputDir,
        name: basename(options.destination),
        icon: instanceIcoPath,
        arguments: launchArgs,
      }
      if (!existsSync(shortcutOptions.linux!.icon!)) {
        delete shortcutOptions.linux.icon
      }
    }

    createDesktopShortcut(shortcutOptions)
  }
}
