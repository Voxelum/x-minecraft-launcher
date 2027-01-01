import { supportsForgeZipIndex } from '@xmcl/instance'
import { recoverRestore } from '~/infra/recoverRestore'
import { getRestoreGate } from '~/infra/restoreGate'
import { getDefaultJvmArgs, getResolvedVersionHeader, MinecraftFolder, type LaunchOption as ResolvedLaunchOptions, type ResolvedVersion, type ServerOptions, type ResolvedServerVersion, createMinecraftProcessWatcher, generateArguments, generateArgumentsServer, launch, launchServer } from '@xmcl/core'
import { AUTHORITY_DEV, createPromiseSignal, type CreateLaunchShortcutOptions, type GameProcess, type LaunchService as ILaunchService, LaunchException, type LaunchOptions, LaunchServiceKey, LockKey, isDemoUserProfile, type SandboxFallbackRequest, type ServerProcessStats, type ServerWhitelistPlayer } from '@xmcl/runtime-api'
import { offline } from '@xmcl/user'
import { ChildProcess, execFile, spawn } from 'child_process'
import { materializeServerIcon } from './serverIcon'
import { parseProcStatCpuAndStart, parseProcUptimeSeconds, parseProcVmRssKb, parsePsElapsedSeconds, parsePsTimeSeconds, parseTasklistMemKb, computeCpuPercent, directorySize } from './processStats'
import createDesktopShortcut, { type ShortcutOptions } from 'create-desktop-shortcuts'
import vbTextContent from 'create-desktop-shortcuts/src/windows.vbs'
import { randomUUID } from 'crypto'
import { constants, existsSync } from 'fs'
import { access, readFile, stat, writeFile } from 'fs-extra'
import { cpus, EOL } from 'os'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

// Server directory footprint is re-walked at most once per minute.
const DIR_SIZE_TTL_MS = 60_000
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
import { InstanceService } from '~/instance/InstanceService'
import { generateServerPackArguments, getServerPackSetup, prepareServerPack } from './serverPackArguments'
import { downloadServerForgeInstaller } from './downloadServerForgeInstaller'
import { downloadServerLoaderInstaller } from './downloadServerLoaderInstaller'
import { repairForgeServer } from './repairForgeServer'
import { VersionMetadataService } from '~/install/VersionMetadataService'
import { kDownloadOptions } from '~/network/networkInterface'
import { StringDecoder } from 'node:string_decoder'
import { download } from '@xmcl/file-transfer'
import { readServerPackCreatorConfig, getServerStarterJarUrl, generateServerStarterJarArguments } from './serverPackCreator'
import { getServerPort, isPortFree, parseServerProperties, setServerPropertyInContent } from './serverProperties'
import { parseServerWhitelist, serializeServerWhitelist } from './serverWhitelist'
import { serviceCaller } from '../service/serviceCaller'
import { inspectLaunchSandbox, SandboxRequests, type SandboxExecutor } from './sandboxPolicy'

type TrackedGameProcess = GameProcess & {
  process: ChildProcess
  launchId: string
  gameLogAmbiguous: boolean
  consoleOutput?: string
}

const MAX_LAUNCH_OUTPUT_LENGTH = 1024 * 1024

@ExposeServiceKey(LaunchServiceKey)
export class LaunchService extends AbstractService implements ILaunchService {
  private processes: Record<number, TrackedGameProcess> = {}
  private launchHistory: LaunchHistoryStore

  private middlewares: LaunchMiddleware[] = []
  #sandboxRequests = new SandboxRequests()

  constructor(@Inject(LauncherAppKey) app: LauncherApp,
    @Inject(kGameDataPath) private getPath: PathResolver,
    @Inject(kUserTokenStorage) private userTokenStorage: UserTokenStorage,
    @Inject(kEncodingWorker) private encoder: EncodingWorker,
    @Inject(VersionService) private versionService: VersionService,
  ) {
    super(app)
    this.launchHistory = new LaunchHistoryStore(this.getAppDataPath('launch-history'))
    getRestoreGate(app).guardMethods(this, ['launch', 'launchInteractive', 'resolveSandboxFallback', 'launchServerPack', 'setServerPackEula', 'setServerProperty', 'addServerWhitelistPlayer', 'removeServerWhitelistPlayer'])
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

  async #requireServerInstance(path: string) {
    const instances = await this.app.registry.get(InstanceService)
    await instances.initialize()
    if (instances.state.all[path]?.instanceType !== 'serverInstance') {
      throw new Error('Not a standalone server instance')
    }
    return instances.state.all[path]
  }

  async getServerPackSetup(path: string) {
    await this.#requireServerInstance(path)
    return getServerPackSetup(path)
  }

  async getServerPackEula(path: string): Promise<boolean> {
    await this.#requireServerInstance(path)
    try {
      return /^\s*eula\s*=\s*true\s*$/m.test(await readFile(join(path, 'eula.txt'), 'utf8'))
    } catch (error) {
      if (isSystemError(error) && error.code === 'ENOENT') return false
      throw error
    }
  }

  async setServerPackEula(path: string, accepted: boolean): Promise<void> {
    await this.#requireServerInstance(path)
    if (typeof accepted !== 'boolean') throw new TypeError('EULA acceptance must be a boolean')
    await writeFile(join(path, 'eula.txt'), `eula=${accepted}\n`)
  }

  /** Read the root `server.properties`, tolerating a missing file. */
  async #readServerProperties(path: string): Promise<string> {
    try {
      return await readFile(join(path, 'server.properties'), 'utf8')
    } catch (error) {
      // A missing file is normal before the first start; other read errors
      // must surface so setServerProperty never overwrites what it could not read.
      if (isSystemError(error) && error.code === 'ENOENT') return ''
      throw error
    }
  }

  async getServerProperties(instancePath: string): Promise<Record<string, string>> {
    await this.#requireServerInstance(instancePath)
    return parseServerProperties(await this.#readServerProperties(instancePath))
  }

  async setServerProperty(instancePath: string, key: string, value: string): Promise<void> {
    await this.#requireServerInstance(instancePath)
    const content = await this.#readServerProperties(instancePath)
    await writeFile(join(instancePath, 'server.properties'), setServerPropertyInContent(content, key, value))
  }

  /** Read `whitelist.json`, tolerating a missing file. */
  async #readServerWhitelist(path: string): Promise<ServerWhitelistPlayer[]> {
    try {
      return parseServerWhitelist(await readFile(join(path, 'whitelist.json'), 'utf8'))
    } catch (error) {
      if (isSystemError(error) && error.code === 'ENOENT') return []
      throw error
    }
  }

  async getServerWhitelist(instancePath: string): Promise<ServerWhitelistPlayer[]> {
    await this.#requireServerInstance(instancePath)
    return this.#readServerWhitelist(instancePath)
  }

  async addServerWhitelistPlayer(instancePath: string, name: string): Promise<ServerWhitelistPlayer> {
    await this.#requireServerInstance(instancePath)
    const player = name.trim()
    if (!/^[A-Za-z0-9_]{1,16}$/.test(player)) {
      throw new TypeError('Invalid Minecraft username')
    }
    const players = await this.#readServerWhitelist(instancePath)
    if (players.some(entry => entry.name.toLowerCase() === player.toLowerCase())) {
      throw new TypeError(`Player ${player} is already whitelisted`)
    }
    // Mojang's public profile API is the canonical name -> UUID source; the
    // skin service resolves profiles through the same endpoint.
    const response = await this.app.fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(player)}`)
    if (!response.ok) {
      throw new Error(
        response.status === 404
          ? `No Minecraft player named ${player}`
          : `Failed to look up ${player}: HTTP ${response.status}`,
      )
    }
    const profile = (await response.json()) as { id?: string }
    if (!profile.id) {
      throw new Error(`No Minecraft player named ${player}`)
    }
    const entry: ServerWhitelistPlayer = { name: player, uuid: profile.id }
    await writeFile(join(instancePath, 'whitelist.json'), serializeServerWhitelist([...players, entry]))
    return entry
  }

  async removeServerWhitelistPlayer(instancePath: string, name: string): Promise<void> {
    await this.#requireServerInstance(instancePath)
    const target = name.trim().toLowerCase()
    const players = await this.#readServerWhitelist(instancePath)
    const next = players.filter(entry => entry.name.toLowerCase() !== target)
    if (next.length === players.length) return
    await writeFile(join(instancePath, 'whitelist.json'), serializeServerWhitelist(next))
  }

  async isServerPortAvailable(instancePath: string): Promise<boolean> {
    await this.#requireServerInstance(instancePath)
    const properties = parseServerProperties(await this.#readServerProperties(instancePath))
    return isPortFree(getServerPort(properties))
  }

  async generateServerPackArguments(options: LaunchOptions) {
    await this.#requireServerInstance(options.gameDirectory)
    if (!options.java || !await this.#isValidAndExeucatable(options.java)) {
      throw new LaunchException({ type: 'launchNoProperJava', javaPath: options.java || '' }, 'Java executable is missing or not runnable')
    }
    return generateServerPackArguments(options)
  }

  /**
   * Provision the server files of a standalone server (ServerStarterJar, pack
   * or loader installer) and resolve the startup arguments without spawning
   * anything. Shared by `launchServerPack` and the install-only server flow;
   * throws actionable errors when the folder cannot be provisioned as
   * configured (missing loader selection, missing startup files, ...).
   */
  async #prepareServerPackArguments(
    options: LaunchOptions,
    runtime: {
      minecraft?: string
      forge?: string
      neoForged?: string
      fabricLoader?: string
      quiltLoader?: string
    } | undefined,
    report: (content: string) => void,
  ): Promise<string[]> {
    const serverPackCreator = await readServerPackCreatorConfig(options.gameDirectory)
    let args: string[]
    // ServerPackCreator archives describe their loader in the root manifest,
    // rather than shipping an already-installed libraries/ launcher tree.
    // Forge with USE_SSJ=true and NeoForge use ServerStarterJar as their bootstrap.
    if (serverPackCreator?.useServerStarterJar && (serverPackCreator.modloader === 'Forge' || serverPackCreator.modloader === 'NeoForge')) {
      const serverJar = join(options.gameDirectory, 'server.jar')
      let needsDownload = serverPackCreator.forceServerStarterJarFetch || !existsSync(serverJar)
      if (!needsDownload) {
        try { needsDownload = (await stat(serverJar)).size === 0 } catch { needsDownload = true }
      }
      if (needsDownload) {
        report('[XMCL] Downloading ServerStarterJar...\n')
        const downloadOptions = await this.app.registry.get(kDownloadOptions)
        await download({
          ...downloadOptions,
          url: getServerStarterJarUrl(serverPackCreator.serverStarterJarVersion),
          destination: serverJar,
        })
        if (!existsSync(serverJar) || (await stat(serverJar)).size === 0) {
          throw new Error('ServerStarterJar download completed without producing a usable server.jar')
        }
      }
      args = generateServerStarterJarArguments(options, serverPackCreator)
    } else {
      const loaders = [
        { type: 'forge' as const, version: runtime?.forge || (serverPackCreator?.modloader === 'Forge' ? serverPackCreator.modloaderVersion : undefined) },
        { type: 'neoforge' as const, version: runtime?.neoForged || (serverPackCreator?.modloader === 'NeoForge' ? serverPackCreator.modloaderVersion : undefined) },
        { type: 'fabric' as const, version: runtime?.fabricLoader || (serverPackCreator?.modloader === 'Fabric' ? serverPackCreator.modloaderVersion : undefined) },
        { type: 'quilt' as const, version: runtime?.quiltLoader || (serverPackCreator?.modloader === 'Quilt' ? serverPackCreator.modloaderVersion : undefined) },
      ].filter(loader => loader.version)
      if (loaders.length > 1) throw new Error('Select only one server loader')
      const loader = loaders[0]
      const loaderVersion = loader?.version
      const minecraft = runtime?.minecraft || serverPackCreator?.minecraftVersion
      if (loader && !minecraft) throw new Error('Select the Minecraft version required by the server pack')
      const downloadMinecraft = !existsSync(join(options.gameDirectory, 'server.jar'))
      await prepareServerPack(options, loader && minecraft && loaderVersion ? {
        version: loader.type === 'forge' ? `${minecraft}-${loaderVersion}` : `${loader.type}:${minecraft}-${loaderVersion}`,
        requiresServerJar: loader.type === 'fabric' || loader.type === 'quilt',
        installerArgs: loader.type === 'fabric'
          ? ['server', '-mcversion', minecraft, '-loader', loaderVersion, '-dir', '.', ...(downloadMinecraft ? ['-downloadMinecraft'] : [])]
          : loader.type === 'quilt'
            ? ['install', 'server', minecraft, loaderVersion, '--install-dir=.', ...(downloadMinecraft ? ['--download-server'] : [])]
            : ['--installServer'],
        acquire: async () => {
          report(`[XMCL] Downloading ${loader.type} ${loaderVersion} installer...\n`)
          const metadata = await this.app.registry.get(VersionMetadataService)
          const downloadOptions = await this.app.registry.get(kDownloadOptions)
          if (loader.type === 'forge') {
            const versions = await metadata.getForgeVersions(minecraft)
            const version = versions.find(v => v.mcversion === minecraft && v.version === loaderVersion)
            if (!version) throw new Error(`Forge ${loaderVersion} for Minecraft ${minecraft} was not found`)
            return downloadServerForgeInstaller(version, downloadOptions)
          }
          if (loader.type === 'neoforge') {
            if (!(await metadata.getNeoForgedVersions(minecraft)).includes(loaderVersion)) {
              throw new Error(`NeoForge ${loaderVersion} for Minecraft ${minecraft} was not found`)
            }
          } else {
            const versions = loader.type === 'fabric' ? await metadata.getFabricVersions() : await metadata.getQuiltVersions()
            if (!versions.gameVersions.includes(minecraft) || !versions.loaderVersions.some(v => v.version === loaderVersion)) {
              throw new Error(`${loader.type} ${loaderVersion} for Minecraft ${minecraft} was not found`)
            }
          }
          return downloadServerLoaderInstaller(loader.type, loaderVersion, this.app.fetch, downloadOptions)
        },
      } : undefined, report)
      args = await this.generateServerPackArguments(options)
      await repairForgeServer(options, async jar => {
        const named = /^forge-(1\.\d+(?:\.\d+)?)-(.+?)(?:-universal)?\.jar$/i.exec(jar)
        const gameVersion = named?.[1] || minecraft
        const forgeVersion = named?.[2] || runtime?.forge
        if (!gameVersion || !forgeVersion) {
          throw new Error('Forge server dependencies are missing; identify the Minecraft and Forge versions or install the matching Forge server files in this folder')
        }
        const metadata = await this.app.registry.get(VersionMetadataService)
        const versions = await metadata.getForgeVersions(gameVersion)
        const version = versions.find(v => v.mcversion === gameVersion &&
          (v.version === forgeVersion || `${v.version}-${gameVersion}` === forgeVersion))
        if (!version) throw new Error(`Forge ${forgeVersion} for Minecraft ${gameVersion} was not found`)
        return downloadServerForgeInstaller(version, await this.app.registry.get(kDownloadOptions))
      })
    }
    return args
  }

  /**
   * Provision the server files (ServerStarterJar, pack or loader installer)
   * and validate the startup arguments without starting the server, mirroring
   * `launchServerPack`'s provisioning phase minus the EULA check, the
   * running-process check and the spawn. Drives the dedicated server page's
   * install action.
   */
  async prepareServerInstance(options: LaunchOptions): Promise<void> {
    await recoverRestore(this.app)
    const serverOptions: LaunchOptions = { ...options, side: 'server', nogui: true }
    if (!serverOptions.java || !await this.#isValidAndExeucatable(serverOptions.java)) {
      throw new LaunchException({ type: 'launchNoProperJava', javaPath: serverOptions.java || '' }, 'Java executable is missing or not runnable')
    }
    const lockKey = javaRuntimeLockKey(this.app, serverOptions.java, this.getPath('jre'))
    await this.mutex.of(LockKey.instance(serverOptions.gameDirectory)).runExclusive(async () => {
      await withJavaRuntimeLock(this.app, lockKey, async () => {
        const instance = await this.#requireServerInstance(serverOptions.gameDirectory)
        const report = (content: string) =>
          this.emit('server-setup-output', { gameDirectory: serverOptions.gameDirectory, content })
        report('[XMCL] Preparing server...\n')
        await this.#prepareServerPackArguments(serverOptions, instance.runtime, report)
      })
    })
  }

  async launchServerPack(input: LaunchOptions): Promise<number> {
    await recoverRestore(this.app)
    const options: LaunchOptions = { ...input, side: 'server', nogui: true }
    return this.mutex.of(LockKey.instance(options.gameDirectory)).runExclusive(async () => {
      if (Object.values(this.processes).some(process => process.side === 'server' && process.options.gameDirectory === options.gameDirectory)) {
        throw new Error('This server is already running')
      }
      if (!await this.getServerPackEula(options.gameDirectory)) throw new Error('Minecraft EULA must be accepted before starting the server')
      if (!options.java || !await this.#isValidAndExeucatable(options.java)) {
        throw new LaunchException({ type: 'launchNoProperJava', javaPath: options.java || '' }, 'Java executable is missing or not runnable')
      }
      const lockKey = javaRuntimeLockKey(this.app, options.java, this.getPath('jre'))
      return withJavaRuntimeLock(this.app, lockKey, async () => {
        const instance = await this.#requireServerInstance(options.gameDirectory)
        // The picker selection must land before the server boots: vanilla
        // reads server-icon.png at startup; bundled and install-seeded icons
        // are already on disk by then.
        await materializeServerIcon(this.app, instance, options.gameDirectory).catch((e) => {
          this.warn(`Failed to seed server icon: ${e}`)
        })
        const runtime = instance.runtime
        const report = (content: string) => this.emit('server-setup-output', { gameDirectory: options.gameDirectory, content })
        // Mirror the client launch flow: the pre-execute command runs in the
        // game directory before the server is prepared and spawned.
        if (options.preExecuteCommand) {
          this.log(`Executing pre-execute command: ${options.preExecuteCommand}`)
          await this.#track(
            () => this.#execPreCommand(options.preExecuteCommand!, options.gameDirectory),
            'pre_execute_command',
          )
        }
        report('[XMCL] Preparing server...\n')
        const args = await this.#prepareServerPackArguments(options, runtime, report)
        report('[XMCL] Starting server...\n')
        // Mirror the client spawn semantics: a prepend command becomes extra
        // argv tokens ahead of the java command, run through a shell with
        // every argument quoted (packages/core/launch.ts does the same for
        // client launches).
        const prepend = normalizeCommandLine(options.prependCommand)
        const prependTokens = typeof prepend === 'string' ? [] : (prepend ?? []).filter((c) => c.trim().length > 0)
        const useShell = prependTokens.length > 0
        const command = useShell ? [...prependTokens, ...args].map((a) => `"${a}"`) : args
        const child = spawn(
          useShell ? command[0] : args[0],
          useShell ? command.slice(1) : args.slice(1),
          {
            cwd: options.gameDirectory,
            env: { ...process.env, ...options.env },
            stdio: 'pipe',
            windowsHide: true,
            shell: useShell,
          },
        )
        await new Promise<void>((resolve, reject) => {
          child.once('spawn', resolve)
          child.once('error', reject)
        })
        if (!child.pid) throw new LaunchException({ type: 'launchSpawnProcessFailed' })
        const pid = child.pid
        const launchId = randomUUID()
        const operationId = options.operationId || randomUUID()
        const startTime = Date.now()
        const tracked: TrackedGameProcess = { pid, launchId, ready: true, side: 'server', options, process: child, gameLogAmbiguous: false }
        this.processes[pid] = tracked
        let output = ''
        const stdout = new StringDecoder('utf8')
        const stderr = new StringDecoder('utf8')
        const append = (stream: 'stdout' | 'stderr', content: string) => {
          if (!content) return
          output = (output + `[${stream}] ${content}`).slice(-MAX_LAUNCH_OUTPUT_LENGTH)
          tracked.consoleOutput = (tracked.consoleOutput || '') + content
          tracked.consoleOutput = tracked.consoleOutput.slice(-MAX_LAUNCH_OUTPUT_LENGTH)
          if (stream === 'stdout') this.emit('minecraft-stdout', { pid, stdout: content })
          else this.emit('minecraft-stderr', { pid, stderr: content })
        }
        child.stdout?.on('data', chunk => append('stdout', stdout.write(chunk)))
        child.stderr?.on('data', chunk => append('stderr', stderr.write(chunk)))
        child.once('error', error => this.emit('error', error))
        child.once('close', (code, signal) => {
          append('stdout', stdout.end())
          append('stderr', stderr.end())
          delete this.processes[pid]
          const endTime = Date.now()
          void this.launchHistory.complete(options.gameDirectory, launchId, {
            endedAt: endTime, exitCode: code ?? undefined, signal: signal ?? undefined,
            crashed: code !== 0, launcherOutput: output, gameLogAmbiguous: false,
          }).catch(error => this.warn(error))
          this.emit('minecraft-exit', {
            ...options, pid, launchId, operationId, code: code ?? undefined, signal: signal ?? undefined,
            duration: endTime - startTime, errorLog: '', stdLog: output,
          })
        })
        void this.launchHistory.begin(options.gameDirectory, {
          launchId, operationId, pid, side: 'server', version: options.version,
          minecraft: options.version, startedAt: startTime,
        }).catch(error => this.warn(error))
        this.emit('minecraft-start', {
          ...options, pid, launchId, operationId, minecraft: options.version,
          forge: '', fabricLoader: '', startTime,
        })
        child.unref()
        return pid
      })
    })
  }

  async sendServerCommand(pid: number, command: string): Promise<boolean> {
    const server = this.processes[pid]
    if (!server || server.side !== 'server') return false
    if (typeof command !== 'string' || !command.trim() || /[\r\n]/.test(command) || command.includes('\0')) {
      throw new TypeError('Server command must be a non-empty single line')
    }
    const input = server.process.stdin
    if (!input?.writable || input.destroyed) return false
    return await new Promise<boolean>((resolve) => {
      input.write(`${command}\n`, error => {
        if (error) this.warn(`Failed to write server command to pid ${pid}: ${error.message}`)
        resolve(!error)
      })
    })
  }

  async getServerConsole(pid: number): Promise<string> {
    const server = this.processes[pid]
    if (!server || server.side !== 'server') throw new Error('Server process is not running')
    return server.consoleOutput || ''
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
  async launch(options: LaunchOptions) {
    await recoverRestore(this.app)
    const plan = await inspectLaunchSandbox(this.app, options)
    if (typeof plan === 'string') throw new LaunchException({ type: 'launchSandboxUnavailable', reason: plan })
    return this.#launch(options, plan)
  }

  async launchInteractive(options: LaunchOptions): Promise<number | undefined | SandboxFallbackRequest> {
    await recoverRestore(this.app)
    const plan = await inspectLaunchSandbox(this.app, options)
    if (typeof plan !== 'string') return this.#launch(options, plan)
    const owner = serviceCaller.getStore()
    if (!owner) throw new LaunchException({ type: 'launchSandboxUnavailable', reason: plan })
    return this.#sandboxRequests.offer(owner, options, plan)
  }

  async resolveSandboxFallback(requestId: string, allow: boolean) {
    const request = this.#sandboxRequests.take(serviceCaller.getStore(), requestId)
    if (!request || allow !== true) return
    await recoverRestore(this.app)
    const plan = await inspectLaunchSandbox(this.app, request.options)
    if (typeof plan === 'string' && plan !== request.reason) {
      throw new LaunchException({ type: 'launchSandboxUnavailable', reason: plan })
    }
    if (request.owner.isDestroyed()) return
    // If support recovered while the dialog was open, prefer the sandbox.
    return this.#launch(request.options, typeof plan === 'string' ? undefined : plan)
  }

  async #launch(options: LaunchOptions, sandbox?: SandboxExecutor) {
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
        // Sandboxed argv has already been parsed. Keep it out of the legacy shell/token pipeline.
        const op = await this.#generateOptions(sandbox ? { ...options, prependCommand: undefined } : options, version, accessToken)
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

        if (sandbox) {
          if (op.extraExecOption?.shell || op.prependCommand?.length) {
            throw new LaunchException({ type: 'launchSandboxUnavailable', reason: 'unsupported-launch' })
          }
          op.spawn = (command, args, execOptions) => sandbox.spawn(op, command, args, execOptions)
        }

        if (op.server) {
          this.log('Launching a server')
        }

        if (options.forgeZipIndex) {
          try {
            const { minecraft, forge, neoforge, fabric, quilt } = getResolvedVersionHeader(version)
            if (supportsForgeZipIndex({ minecraft, forge, neoForged: neoforge, fabricLoader: fabric, quiltLoader: quilt })) {
              const { prepareForgeZipIndex } = await import('./forgeZip')
              const agent = await prepareForgeZipIndex(this.app.appDataPath)
              op.extraJVMArgs = [...(op.extraJVMArgs ?? getDefaultJvmArgs(op.maxMemory)), agent]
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
        const process = await spawnProcess()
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

  async kill(pid: number, force?: boolean) {
    const process = this.processes[pid]
    if (process) {
      if (process.side === 'client') {
        if (force) {
          this.#forceKill(process.process)
        } else {
          process.process.kill()
        }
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

  #processCpuSamples = new Map<number, { cpuSeconds: number; wall: number }>()
  #dirSizeCache = new Map<string, { size: number; at: number }>()

  async getServerStats(pid: number | undefined, diskPath: string): Promise<ServerProcessStats> {
    const stats: ServerProcessStats = {}
    // Walking the server tree is expensive (world files), so cache it briefly.
    const cachedSize = this.#dirSizeCache.get(diskPath)
    if (cachedSize && Date.now() - cachedSize.at <= DIR_SIZE_TTL_MS) {
      stats.diskUsed = cachedSize.size
    } else {
      const size = await directorySize(diskPath).catch(() => undefined)
      if (size !== undefined) {
        this.#dirSizeCache.set(diskPath, { size, at: Date.now() })
        stats.diskUsed = size
      }
    }
    if (!pid) return stats
    const nowWall = Date.now() / 1000
    try {
      if (process.platform === 'win32') {
        const { stdout } = await execFileAsync('tasklist.exe', ['/FI', `PID eq ${pid}`, '/NH', '/FO', 'CSV'], { windowsHide: true })
        const kb = parseTasklistMemKb(stdout)
        if (kb !== undefined) stats.memory = kb * 1000
        // tasklist exposes neither cumulative CPU time nor a start time, so
        // CPU and uptime stay undefined on Windows instead of spawning a
        // heavier tool (PowerShell / wmic) every poll.
        return stats
      }
      if (process.platform === 'darwin') {
        const { stdout } = await execFileAsync('ps', ['-o', 'rss=,time=,etime=', '-p', String(pid)])
        const [rss, cpuTime, elapsed] = stdout.trim().split(/\s+/)
        const rssKb = Number.parseInt(rss ?? '', 10)
        if (Number.isFinite(rssKb) && rssKb > 0) stats.memory = rssKb * 1000
        if (cpuTime) {
          const cpuSeconds = parsePsTimeSeconds(cpuTime)
          if (cpuSeconds !== undefined) {
            const percent = computeCpuPercent(this.#processCpuSamples.get(pid), { cpuSeconds, wall: nowWall })
            this.#processCpuSamples.set(pid, { cpuSeconds, wall: nowWall })
            if (percent !== undefined) stats.cpuPercent = percent / Math.max(1, cpus().length)
          }
        }
        const uptime = elapsed ? parsePsElapsedSeconds(elapsed) : undefined
        if (uptime !== undefined) stats.uptimeSeconds = uptime
        return stats
      }
      const [statusText, statText, uptimeText] = await Promise.all([
        readFile(`/proc/${pid}/status`, 'utf-8').catch(() => ''),
        readFile(`/proc/${pid}/stat`, 'utf-8').catch(() => ''),
        readFile('/proc/uptime', 'utf-8').catch(() => ''),
      ])
      const rssKb = parseProcVmRssKb(statusText)
      if (rssKb !== undefined) stats.memory = rssKb * 1000
      const procStat = parseProcStatCpuAndStart(statText)
      if (procStat) {
        const percent = computeCpuPercent(this.#processCpuSamples.get(pid), { cpuSeconds: procStat.cpuSeconds, wall: nowWall })
        this.#processCpuSamples.set(pid, { cpuSeconds: procStat.cpuSeconds, wall: nowWall })
        if (percent !== undefined) stats.cpuPercent = percent / Math.max(1, cpus().length)
      }
      const bootUptime = parseProcUptimeSeconds(uptimeText)
      if (bootUptime !== undefined && procStat) {
        const uptime = bootUptime - procStat.startTimeSeconds
        if (uptime > 0) stats.uptimeSeconds = uptime
      }
      return stats
    } catch {
      // The process is gone or unreadable; drop its CPU baseline with it.
      this.#processCpuSamples.delete(pid)
      return stats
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
