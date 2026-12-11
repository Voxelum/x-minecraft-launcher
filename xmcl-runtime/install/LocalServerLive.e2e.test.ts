import {
  MinecraftFolder,
  Version,
  createMinecraftProcessWatcher,
  launchServer,
  type ResolvedServerVersion,
  type ResolvedVersion,
} from '@xmcl/core'
import {
  createFabricInstallWorkflow,
  createJavaRuntimeInstallWorkflow,
  createModernForgeInstallWorkflow,
  createNodeInstallRuntime,
  DEFAULT_RUNTIME_ALL_URL,
  DEFAULT_VERSION_MANIFEST_URL,
  diagnoseServerInstallation,
  executeInstallManifest,
  executeInstallWorkflow,
  resolveLibraryInstallFiles,
  resolveMinecraftJarInstallFile,
  resolveMinecraftServerProfileTask,
  resolveMinecraftVersionJsonInstallFile,
  resolveNeoForgedInstallerFile,
  type JavaRuntimes,
  type JavaRuntimeTarget,
  type MinecraftVersionList,
} from '@xmcl/installer'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'fs/promises'
import { createServer } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DefaultRangePolicy } from '@xmcl/file-transfer'
import { Agent, buildConnector, interceptors } from 'undici'
import { getJavaExeFilePath } from '../java/java'
import { createFileTransferInstallDownloader } from '../network/FileTransferInstallDownloader'

const MINECRAFT = '1.21.1'
const FABRIC_VERSION = '0.16.10'
const NEOFORGE_VERSION = '21.1.77'
const JAVA_COMPONENT = 'java-runtime-delta'
const RUN_LIVE = process.env.XMCL_LIVE_SERVER_E2E === '1'

function getRuntimePlatform() {
  return {
    os: process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux',
    osRelease: '',
    arch: process.arch,
    version: '',
  } as const
}

function resolveOfficialJavaTarget(runtimes: JavaRuntimes): JavaRuntimeTarget {
  const key =
    process.platform === 'darwin'
      ? process.arch === 'arm64'
        ? 'mac-os-arm64'
        : 'mac-os'
      : process.platform === 'win32'
        ? process.arch === 'arm64'
          ? 'windows-arm64'
          : 'windows-x64'
        : 'linux'
  const bucket = (runtimes as any)[key]?.[JAVA_COMPONENT]
  const target = Array.isArray(bucket) ? bucket[0] : undefined
  if (!target) {
    throw new Error(`Cannot resolve official Java target for ${key}/${JAVA_COMPONENT}`)
  }
  return target
}

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      server.close(() => resolve(port))
    })
  })
}

async function fetchJson<T>(url: string, dispatcher: Agent): Promise<T> {
  const res = await fetch(url, { dispatcher } as any)
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  return (await res.json()) as T
}

async function bootAndStopServer(options: {
  folder: MinecraftFolder
  javaPath: string
  serverDir: string
  serverVersion: ResolvedServerVersion
  linkLibraries?: boolean
}) {
  const { folder, javaPath, serverDir, serverVersion, linkLibraries } = options
  const port = await getFreePort()
  await mkdir(serverDir, { recursive: true })
  if (linkLibraries) {
    await symlink(folder.libraries, join(serverDir, 'libraries'), 'dir').catch(() => {})
    await symlink(folder.versions, join(serverDir, 'versions'), 'dir').catch(() => {})
  }
  await writeFile(join(serverDir, 'eula.txt'), 'eula=true\n')
  await writeFile(
    join(serverDir, 'server.properties'),
    [
      `server-port=${port}`,
      'online-mode=false',
      'level-type=minecraft\\:flat',
      'generate-structures=false',
      'spawn-monsters=false',
      'spawn-animals=false',
      'spawn-npcs=false',
      'max-players=2',
    ].join('\n') + '\n',
  )

  const jvmArgs = [...serverVersion.arguments.jvm]
  const mcArgs = [...serverVersion.arguments.game]
  const classPath = serverVersion.libraries
    .filter((lib) => !lib.isNative)
    .map((lib) => folder.getLibraryByPath(lib.download.path))
  const usesModulePath = jvmArgs.some((arg) => arg === '-p' || arg === '--module-path')
  if (!serverVersion.jar && serverVersion.mainClass && !usesModulePath) {
    classPath.push(folder.getVersionJar(serverVersion.minecraftVersion, 'server'))
  }

  const proc = await launchServer({
    javaPath,
    minMemory: 512,
    maxMemory: 1024,
    mainClass: serverVersion.mainClass,
    serverExectuableJarPath: serverVersion.jar
      ? folder.getLibraryByPath(serverVersion.jar)
      : undefined,
    classPath,
    extraJVMArgs: jvmArgs,
    extraMCArgs: mcArgs,
    nogui: true,
    extraExecOption: {
      cwd: serverDir,
      windowsHide: true,
    },
  })

  let output = ''
  const watcher = createMinecraftProcessWatcher(proc)
  const readyPromise = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Server ready timeout. Output:\n${output.slice(-2500)}`)),
      240_000,
    )
    watcher.once('minecraft-window-ready', () => {
      clearTimeout(timer)
      resolve()
    })
    proc.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`Server exited early with code ${code}. Output:\n${output.slice(-2500)}`))
    })
  })

  proc.stdout?.on('data', (chunk) => {
    output += chunk.toString()
  })
  proc.stderr?.on('data', (chunk) => {
    output += chunk.toString()
  })

  await readyPromise

  const exitPromise = new Promise<number | null>((resolve) => {
    proc.once('exit', (code) => resolve(code))
  })
  proc.stdin?.write('list\n')
  proc.stdin?.write('stop\n')

  const exitCode = await exitPromise
  return { exitCode, output }
}

describe.skipIf(!RUN_LIVE)('Local Server live install, boot, command & graceful stop E2E', () => {
  let root = ''
  let folder!: MinecraftFolder
  let javaPath = ''
  let base!: ResolvedVersion
  let dispatcher!: Agent
  let runtime!: ReturnType<typeof createNodeInstallRuntime>

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'xmcl-live-server-e2e-'))
    folder = MinecraftFolder.from(root)
    const javaRoot = join(root, 'jre', JAVA_COMPONENT)
    dispatcher = new Agent({
      connect: buildConnector({ timeout: 30_000 }),
    }).compose(interceptors.redirect({ maxRedirections: 5 })) as unknown as Agent
    const downloader = createFileTransferInstallDownloader({
      dispatcher,
      rangePolicy: new DefaultRangePolicy(4 * 1024 * 1024, 4),
    })
    runtime = createNodeInstallRuntime({
      download: (files) => downloader.download(files),
    })

    // 1. Install Mojang Java 21 runtime
    const allRuntimes = await fetchJson<JavaRuntimes>(DEFAULT_RUNTIME_ALL_URL, dispatcher)
    await executeInstallWorkflow(
      createJavaRuntimeInstallWorkflow({
        destination: javaRoot,
        target: resolveOfficialJavaTarget(allRuntimes),
      }),
      runtime,
    )
    javaPath = getJavaExeFilePath(javaRoot, getRuntimePlatform())

    // 2. Install vanilla 1.21.1 server base
    const manifest = await fetchJson<MinecraftVersionList>(DEFAULT_VERSION_MANIFEST_URL, dispatcher)
    const meta = manifest.versions.find((v) => v.id === MINECRAFT)
    if (!meta) throw new Error(`Cannot find Minecraft ${MINECRAFT}`)

    await executeInstallManifest(
      {
        schemaVersion: 1,
        tasks: [
          {
            id: 'version-json',
            type: 'files',
            files: [resolveMinecraftVersionJsonInstallFile(meta, folder)],
          },
        ],
      },
      runtime,
    )

    base = await Version.parse(folder, MINECRAFT)
    const jar = resolveMinecraftJarInstallFile(base, { side: 'server' })
    if (!jar) throw new Error(`Cannot resolve server jar for ${MINECRAFT}`)
    const files = [...resolveLibraryInstallFiles(base.libraries, folder), jar]

    await executeInstallManifest(
      {
        schemaVersion: 1,
        tasks: [
          { id: 'server-base-files', type: 'files', files },
          { ...resolveMinecraftServerProfileTask(base), dependsOn: ['server-base-files'] },
        ],
      },
      runtime,
    )
  }, 300_000)

  afterAll(async () => {
    if (dispatcher) await dispatcher.close()
    if (root) await rm(root, { recursive: true, force: true })
  })

  it(
    'boots Vanilla 1.21.1 server, runs /list, and stops cleanly via /stop',
    async () => {
      const serverVersion = await Version.parseServer(folder, MINECRAFT)
      expect(await diagnoseServerInstallation(serverVersion, folder, base)).toBeUndefined()

      const { exitCode, output } = await bootAndStopServer({
        folder,
        javaPath,
        serverDir: join(root, 'instances', 'vanilla', 'server'),
        serverVersion,
      })

      expect(exitCode).toBe(0)
      expect(output).toContain('There are 0 of a max of 2 players online')
    },
    300_000,
  )

  it(
    'installs & boots Fabric 1.21.1 server with its loader libraries, runs /list, and stops cleanly',
    async () => {
      const fabricVersionId = await executeInstallWorkflow(
        createFabricInstallWorkflow({
          minecraft: folder,
          minecraftVersion: MINECRAFT,
          version: FABRIC_VERSION,
          side: 'server',
        }),
        runtime,
      )
      const serverVersion = await Version.parseServer(folder, fabricVersionId)
      const loaderFiles = resolveLibraryInstallFiles(serverVersion.libraries, folder)
      if (loaderFiles.length > 0) {
        await executeInstallManifest(
          {
            schemaVersion: 1,
            tasks: [{ id: 'fabric-server-libs', type: 'files', files: loaderFiles }],
          },
          runtime,
        )
      }
      expect(await diagnoseServerInstallation(serverVersion, folder, base)).toBeUndefined()

      const { exitCode, output } = await bootAndStopServer({
        folder,
        javaPath,
        serverDir: join(root, 'instances', 'fabric', 'server'),
        serverVersion,
      })

      expect(exitCode).toBe(0)
      expect(output).toContain('Loading Minecraft 1.21.1 with Fabric Loader')
      expect(output).toContain('There are 0 of a max of 2 players online')
    },
    300_000,
  )

  it(
    'installs & boots NeoForge 1.21.1 server, runs /list, and stops cleanly',
    async () => {
      const neoforgeOptions = {
        java: javaPath,
        mavenHost: ['https://bmclapi2.bangbang93.com/maven', 'https://maven.neoforged.net/releases'],
      }
      const { file: installer } = await resolveNeoForgedInstallerFile(
        'neoforge',
        NEOFORGE_VERSION,
        folder,
        neoforgeOptions,
      )
      const result = await executeInstallWorkflow(
        createModernForgeInstallWorkflow({
          id: `neoforge:${NEOFORGE_VERSION}`,
          minecraft: folder,
          minecraftVersion: MINECRAFT,
          installer,
          artifactVersion: NEOFORGE_VERSION,
          java: javaPath,
          side: 'server',
          installOptions: neoforgeOptions,
        }),
        runtime,
      )
      const serverVersion = await Version.parseServer(folder, result.version)
      expect(await diagnoseServerInstallation(serverVersion, folder, base)).toBeUndefined()

      const { exitCode, output } = await bootAndStopServer({
        folder,
        javaPath,
        serverDir: join(root, 'instances', 'neoforge', 'server'),
        serverVersion,
        linkLibraries: true,
      })

      expect(exitCode).toBe(0)
      expect(output).toContain('There are 0 of a max of 2 players online')
    },
    300_000,
  )
})
