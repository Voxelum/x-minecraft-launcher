import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import type { LaunchOptions, SandboxFallbackRequest } from '@xmcl/runtime-api'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerSandboxProvider } from './sandboxPolicy'
import { serviceCaller } from '../service/serviceCaller'
import MutexManager from '../app/MutexManager'
import { withJavaRuntimeLock } from '../java/javaRuntimeLock'
import { LaunchService } from './LaunchService'
import { InstanceService } from '~/instance/InstanceService'
import { VersionMetadataService } from '~/install/VersionMetadataService'
import { kDownloadOptions } from '~/network/networkInterface'

const h = vi.hoisted(() => ({
  launch: vi.fn(),
  prepareForgeZipIndex: vi.fn(),
  launchServer: vi.fn(),
  historyBegin: vi.fn(),
  historyComplete: vi.fn(),
  historyMarkReady: vi.fn(),
  watcher: undefined as EventEmitter | undefined,
  downloadLoader: vi.fn(),
}))
vi.mock('@xmcl/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@xmcl/core')>(),
  launch: h.launch,
  launchServer: h.launchServer,
  createMinecraftProcessWatcher: () => (h.watcher = new EventEmitter()),
}))
vi.mock('./forgeZip', () => ({ prepareForgeZipIndex: h.prepareForgeZipIndex }))
vi.mock('create-desktop-shortcuts/src/windows.vbs', () => ({ default: '' }))
vi.mock('~/app', () => ({
  Inject: () => () => {},
  LauncherAppKey: Symbol('LauncherAppKey'),
  kGameDataPath: Symbol('kGameDataPath'),
}))
vi.mock('~/service', () => ({
  ExposeServiceKey: () => () => {},
  AbstractService: class {
    constructor(public app: unknown) {}
    getAppDataPath(path: string) { return path }
    log() {}
    warn() {}
    error() {}
    emit() {}
  },
}))
vi.mock('../app/LauncherApp', () => ({ LauncherApp: class {} }))
vi.mock('./VersionService', () => ({ VersionService: class {} }))
vi.mock('~/instance/InstanceService', () => ({ InstanceService: class {} }))
vi.mock('~/install/VersionMetadataService', () => ({ VersionMetadataService: class {} }))
vi.mock('./downloadServerLoaderInstaller', () => ({ downloadServerLoaderInstaller: h.downloadLoader }))
vi.mock('~/user', () => ({ kUserTokenStorage: Symbol('kUserTokenStorage') }))
vi.mock('~/encoding', () => ({ kEncodingWorker: Symbol('kEncodingWorker') }))
vi.mock('~/user/YggdrasilSeriveRegistry', () => ({ kYggdrasilSeriveRegistry: Symbol('kYggdrasilSeriveRegistry') }))
vi.mock('~/infra/recoverRestore', () => ({ recoverRestore: vi.fn() }))
vi.mock('../infra/telemetry_context', () => ({ runWithInternalSpan: (_name: string, operation: () => unknown) => operation() }))
vi.mock('./LaunchHistoryStore', () => ({
  LaunchHistoryStore: class {
    begin = h.historyBegin
    complete = h.historyComplete
    markReady = h.historyMarkReady
  },
}))

describe('Java process tracking during termination', () => {
  it.each(['client', 'server'] as const)('keeps a stopping %s tracked until exit', async (side) => {
    const kill = vi.fn().mockReturnValue(false)
    const write = vi.fn()
    const service: LaunchService = Object.create(LaunchService.prototype)
    Reflect.set(service, 'processes', {
      42: {
        pid: 42, side, ready: true, launchId: 'launch',
        options: { java: '/jre/old/bin/java' },
        process: { kill, stdin: { write } },
      },
    })

    await service.kill(42)

    if (side === 'server') expect(write).toHaveBeenCalledWith('/stop\n')
    else expect(kill).toHaveBeenCalledOnce()
    expect(await service.getGameProcesses()).toEqual([
      expect.objectContaining({ pid: 42, options: { java: '/jre/old/bin/java' } }),
    ])
  })

  it('keeps a process tracked if termination throws', async () => {
    const service: LaunchService = Object.create(LaunchService.prototype)
    Reflect.set(service, 'processes', {
      42: {
        pid: 42, side: 'client', ready: true, launchId: 'launch',
        options: { java: '/jre/old/bin/java' },
        process: { kill: () => { throw new Error('kill failed') } },
      },
    })

    await expect(service.kill(42)).rejects.toThrow('kill failed')
    expect(await service.getGameProcess(42)).toBeDefined()
  })
})

describe('Forge ZIP agent at client launch', () => {
  const agent = '-javaagent:/app data/forge-zip.jar'
  const forge = [{ groupId: 'net.minecraftforge', artifactId: 'forge', version: '1.20.1-47.3.0' }]

  async function start(libraries = forge, vmOptions?: string[], maxMemory?: number) {
    const app = { mutex: undefined as unknown, platform: { os: 'linux' }, appDataPath: '/app data', registry: { get: async () => ({ enableSandbox: false }) } }
    app.mutex = new MutexManager(app as never)
    const version = {
      id: 'custom', minecraftVersion: '1.20.1', pathChain: ['/game'], inheritances: ['1.20.1'],
      libraries, arguments: { game: [], jvm: [] },
    }
    const service = new LaunchService(app as never, () => '/data', { get: async () => '' } as never,
      {} as never, { resolveLocalVersion: async () => version } as never)
    h.launch.mockResolvedValue(Object.assign(new EventEmitter(), { pid: 43, unref: vi.fn() }))
    h.historyBegin.mockResolvedValue(undefined)
    await service.launch({
      java: '/jre/bin/java', side: 'client', version: 'custom', gameDirectory: '/game',
      user: { profiles: {}, selectedProfile: '' }, forgeZipIndex: true, vmOptions, maxMemory,
    } as never)
    return h.launch.mock.lastCall![0].extraJVMArgs
  }

  beforeEach(() => {
    vi.clearAllMocks()
    h.prepareForgeZipIndex.mockResolvedValue(agent)
  })

  it('preserves implicit JVM defaults, explicit memory and user flags', async () => {
    expect(await start()).toEqual(expect.arrayContaining(['-Xmx2G', '-XX:+UseG1GC', agent]))
    const customMemory = await start(forge, undefined, 4096)
    expect(customMemory).toContain('-XX:+UseG1GC')
    expect(customMemory).not.toContain('-Xmx2G')
    expect(await start(forge, ['-Dfoo=bar'])).toEqual(['-Dfoo=bar', agent])
    expect(await start(forge, [])).toEqual([agent])
  })

  it('skips resolved vanilla and falls back unchanged on preparation failure', async () => {
    expect(await start([], [])).toEqual([])
    expect(h.prepareForgeZipIndex).not.toHaveBeenCalled()
    h.prepareForgeZipIndex.mockRejectedValueOnce(new Error('write failed'))
    expect(await start(forge, ['-Dfoo=bar'])).toEqual(['-Dfoo=bar'])
    expect(h.prepareForgeZipIndex).toHaveBeenCalledWith('/app data')
  })
})

describe('Java sandbox launch admission', () => {
  function setup() {
    const settings = { enableSandbox: true }
    const app = { mutex: undefined as unknown, registry: { get: async () => settings }, platform: { os: 'linux' } }
    app.mutex = new MutexManager(app as never)
    const resolveLocalVersion = vi.fn().mockResolvedValue({ id: 'v', minecraftVersion: '1', pathChain: ['/game'], inheritances: ['v'], libraries: [], arguments: { game: [], jvm: [] } })
    const service = new LaunchService(app as never, () => '/data', { get: async () => '' } as never, {} as never, { resolveLocalVersion } as never)
    const options: LaunchOptions = { java: '/jdk/bin/java', version: 'v', gameDirectory: '/game', user: { profiles: {}, selectedProfile: '' } as never }
    const window = () => Object.assign(new EventEmitter(), { isDestroyed: () => false, send: vi.fn() })
    h.launch.mockResolvedValue(Object.assign(new EventEmitter(), { pid: 45, unref: vi.fn() }))
    h.historyBegin.mockResolvedValue(undefined)
    return { app, service, options, window, resolveLocalVersion }
  }

  beforeEach(() => vi.clearAllMocks())

  it('refuses an unconfirmed direct launch on hosts without a provider before side effects', async () => {
    const { service, options, resolveLocalVersion } = setup()
    await expect(service.launch(options)).rejects.toMatchObject({ exception: { type: 'launchSandboxUnavailable', reason: 'host-unsupported' } })
    await expect(service.launchInteractive(options)).rejects.toMatchObject({ exception: { type: 'launchSandboxUnavailable' } })
    expect(resolveLocalVersion).not.toHaveBeenCalled()
    expect(h.launch).not.toHaveBeenCalled()
  })

  it('honors the calling window, original options and one decision across two overlapping launches', async () => {
    const { service, options, window } = setup()
    const a = window(), b = window()
    const dir = await mkdtemp(join(tmpdir(), 'sandbox-confirm-'))
    try {
      // Shell built-in available on Windows and POSIX. Count actual precommands as well as spawns.
      Object.assign(options, { gameDirectory: dir, preExecuteCommand: 'echo once >> count.txt' })
      const offer = () => serviceCaller.run(a, () => service.launchInteractive(options)) as Promise<SandboxFallbackRequest>
      const decide = (owner: typeof a, id: string, allow: boolean) => serviceCaller.run(owner, () => service.resolveSandboxFallback(id, allow))
      const [first, second] = await Promise.all([offer(), offer()])
      expect(first.requestId).not.toBe(second.requestId)
      await decide(b, first.requestId, true)
      await decide(a, second.requestId, false)
      await expect(readFile(join(dir, 'count.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
      options.java = 'changed-after-prompt'
      await expect(Promise.all([decide(a, first.requestId, true), decide(a, first.requestId, true)])).resolves.toEqual([45, undefined])
      expect(h.launch).toHaveBeenCalledOnce()
      expect(h.launch.mock.lastCall![0].javaPath).toBe('/jdk/bin/java')
      expect((await readFile(join(dir, 'count.txt'), 'utf8')).trim()).toBe('once')
    } finally { await rm(dir, { recursive: true, force: true }) }
  })

  it('drops a disconnected request, never downgrades a changed reason, and prefers a recovered sandbox', async () => {
    const { app, service, options, window } = setup()
    const owner = window()
    const offer = () => serviceCaller.run(owner, () => service.launchInteractive(options)) as Promise<SandboxFallbackRequest>
    const resume = (req: SandboxFallbackRequest) => serviceCaller.run(owner, () => service.resolveSandboxFallback(req.requestId, true))
    const old = await offer()
    owner.emit('renderer-disconnected')
    await expect(resume(old)).resolves.toBeUndefined()
    const changed = await offer()
    registerSandboxProvider(app as never, async () => 'init-failed')
    await expect(resume(changed)).rejects.toMatchObject({ exception: { reason: 'init-failed' } })
    expect(h.launch).not.toHaveBeenCalled()
    const recovered = await offer()
    const spawn = vi.fn()
    registerSandboxProvider(app as never, async () => ({ spawn }))
    await expect(resume(recovered)).resolves.toBe(45)
    expect(h.launch.mock.lastCall![0].spawn).toBeTypeOf('function')
  })

  it('installs the admitted executor, and the core launcher passes Java argv instead of shell-quoting/reparsing the prepend', async () => {
    const { app, service, options, window } = setup()
    const spawn = vi.fn()
    options.prependCommand = 'preview --name="a b"'
    registerSandboxProvider(app as never, async () => ({ command: options.prependCommand, spawn }))
    await expect(serviceCaller.run(window(), () => service.launchInteractive(options))).resolves.toBe(45)
    const op = h.launch.mock.lastCall![0]
    expect(op.prependCommand).toBeUndefined()
    expect(op.extraExecOption.shell).toBeFalsy()
    op.spawn(op.javaPath, ['a b', ''], op.extraExecOption)
    expect(spawn).toHaveBeenCalledExactlyOnceWith(op, op.javaPath, ['a b', ''], op.extraExecOption)
  })

  it.each([undefined, {}, { command: 'another', spawn: vi.fn() }, () => {}])('rejects a malformed or mismatched plan before any launch side effects', async plan => {
    const { app, service, options, resolveLocalVersion } = setup()
    options.prependCommand = 'preview'
    registerSandboxProvider(app as never, async () => plan as never)
    await expect(service.launch(options)).rejects.toThrow('Invalid sandbox executor')
    expect(resolveLocalVersion).not.toHaveBeenCalled()
    expect(h.launch).not.toHaveBeenCalled()
  })
})

describe('Java lock during launch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.historyBegin.mockResolvedValue(undefined)
    h.historyComplete.mockResolvedValue(undefined)
    h.historyMarkReady.mockResolvedValue(undefined)
    h.watcher = undefined
  })

  describe('standalone server process', () => {
    it.skipIf(process.platform === 'win32').each([
      { type: 'fabric', key: 'fabricLoader', version: '0.16.0', jar: 'fabric-server-launch.jar', existing: false, extra: ['server', '-mcversion', '1.20.1', '-loader', '0.16.0', '-dir', '.', '-downloadMinecraft'] },
      { type: 'fabric', key: 'fabricLoader', version: '0.16.0', jar: 'fabric-server-launch.jar', existing: true, extra: ['server', '-mcversion', '1.20.1', '-loader', '0.16.0', '-dir', '.'] },
      { type: 'quilt', key: 'quiltLoader', version: '0.20.0', jar: 'quilt-server-launch.jar', existing: false, extra: ['install', 'server', '1.20.1', '0.20.0', '--install-dir=.', '--download-server'] },
      { type: 'quilt', key: 'quiltLoader', version: '0.20.0', jar: 'quilt-server-launch.jar', existing: true, extra: ['install', 'server', '1.20.1', '0.20.0', '--install-dir=.'] },
      { type: 'neoforge', key: 'neoForged', version: '21.1.219', jar: 'neoforge-server.jar', existing: false, extra: ['--installServer'] },
    ])('installs and launches selected $type (existing server: $existing)', async ({ type, key, version, jar, existing, extra }) => {
      const root = await mkdtemp(join(tmpdir(), 'xmcl-server-loader-process-'))
      let service: LaunchService | undefined
      let pid: number | undefined
      try {
        const java = join(root, 'java')
        const installer = join(root, 'temporary-installer.jar')
        await writeFile(installer, '')
        await writeFile(join(root, 'eula.txt'), 'eula=true\n')
        await mkdir(join(root, 'mods'))
        await writeFile(join(root, 'mods', 'example.jar'), '')
        if (existing) await writeFile(join(root, 'server.jar'), 'preserve me')
        await writeFile(java, `#!/bin/sh
if [ "$2" = "${installer}" ]; then
  printf '%s\\n' "$@" > installer-args
  : > "${jar}"
  if [ ! -e server.jar ]; then printf minecraft > server.jar; fi
  exit 0
fi
printf 'ready\\n'
while IFS= read -r line; do
  printf 'command:%s\\n' "$line"
  [ "$line" = "/stop" ] && exit 0
done
`)
        await chmod(java, 0o755)
        const instance = { instanceType: 'serverInstance', runtime: { minecraft: '1.20.1', [key]: version } }
        const metadata = {
          getNeoForgedVersions: vi.fn().mockResolvedValue(['21.1.219']),
          getFabricVersions: vi.fn().mockResolvedValue({ gameVersions: ['1.20.1'], loaderVersions: [{ version: '0.16.0' }] }),
          getQuiltVersions: vi.fn().mockResolvedValue({ gameVersions: ['1.20.1'], loaderVersions: [{ version: '0.20.0' }] }),
        }
        const cleanup = vi.fn().mockResolvedValue(undefined)
        h.downloadLoader.mockResolvedValue({ path: installer, cleanup })
        const app = {
          mutex: undefined as unknown,
          platform: { os: 'linux' },
          fetch,
          registry: { get: vi.fn(async (token: unknown) => {
            if (token === InstanceService) return { initialize: vi.fn(), state: { all: { [root]: instance } } }
            if (token === VersionMetadataService) return metadata
            if (token === kDownloadOptions) return {}
            throw new Error('Unexpected registry token')
          }) },
        }
        app.mutex = new MutexManager(app as never)
        service = new LaunchService(app as never, (() => root) as never, {} as never, {} as never, {} as never)
        Reflect.set(service, 'mutex', app.mutex)
        const emit = vi.spyOn(service, 'emit')
        pid = await service.launchServerPack({ java, gameDirectory: root, version: '1.20.1' } as never)
        expect((await readFile(join(root, 'installer-args'), 'utf8')).trimEnd().split('\n')).toEqual(['-jar', installer, ...extra])
        expect(h.downloadLoader).toHaveBeenCalledWith(type, version, fetch, {})
        expect(cleanup).toHaveBeenCalledOnce()
        if (existing) expect(await readFile(join(root, 'server.jar'), 'utf8')).toBe('preserve me')
        await vi.waitFor(() => expect(emit).toHaveBeenCalledWith('minecraft-stdout', expect.objectContaining({ pid, stdout: expect.stringContaining('ready') })))
        await service.sendServerCommand(pid, 'hello')
        await vi.waitFor(() => expect(emit).toHaveBeenCalledWith('minecraft-stdout', expect.objectContaining({ pid, stdout: expect.stringContaining('command:hello') })))
        await service.kill(pid)
        await vi.waitFor(async () => expect(await service!.getGameProcess(pid!)).toBeUndefined())
        pid = undefined
      } finally {
        if (pid && service) await service.kill(pid, true)
        await rm(root, { recursive: true, force: true })
      }
    })

    it('starts once, streams output, accepts commands and stops', async () => {
      const root = await mkdtemp(join(tmpdir(), 'xmcl-server-process-'))
      let service: LaunchService | undefined
      let pid: number | undefined
      try {
        const script = join(root, 'fake-java.js')
        await writeFile(join(root, 'server.jar'), '')
        await writeFile(join(root, 'eula.txt'), 'eula=true\n')
        await writeFile(script, `process.stdin.setEncoding('utf8'); process.stdin.on('data', data => { process.stdout.write('command:' + data); if (data.includes('stop')) process.exit(0) }); console.log('ready')`)
        const instance = { instanceType: 'serverInstance' }
        const app = {
          mutex: undefined as unknown,
          platform: { os: 'linux' },
          registry: { get: vi.fn().mockResolvedValue({ initialize: vi.fn(), state: { all: { [root]: instance } } }) },
        }
        app.mutex = new MutexManager(app as never)
        service = new LaunchService(app as never, (() => root) as never, {} as never, {} as never, {} as never)
        Reflect.set(service, 'mutex', app.mutex)
        h.historyBegin.mockResolvedValue(undefined)
        h.historyComplete.mockResolvedValue(undefined)
        const emit = vi.spyOn(service, 'emit')
        const options = { java: process.execPath, gameDirectory: root, version: '1.20.1', vmOptions: [script] } as never
        pid = await service.launchServerPack(options)
        expect((await service.getGameProcess(pid))?.side).toBe('server')
        await expect(service.launchServerPack(options)).rejects.toThrow('already running')
        await vi.waitFor(() => expect(emit).toHaveBeenCalledWith('minecraft-stdout', expect.objectContaining({ pid, stdout: expect.stringContaining('ready') })))
        await expect(service.sendServerCommand(pid, 'hello\nstop')).rejects.toThrow('single line')
        await service.sendServerCommand(pid, 'hello')
        await vi.waitFor(() => expect(emit).toHaveBeenCalledWith('minecraft-stdout', expect.objectContaining({ pid, stdout: expect.stringContaining('command:hello') })))
        await service.kill(pid)
        await vi.waitFor(async () => expect(await service!.getGameProcess(pid!)).toBeUndefined())
        expect(emit).toHaveBeenCalledWith('minecraft-exit', expect.objectContaining({ pid, code: 0 }))
        pid = undefined
      } finally {
        if (pid && service) await service.kill(pid, true)
        await rm(root, { recursive: true, force: true })
      }
    })
  })
  function setup(encoder: unknown = {}) {
    const app = { mutex: undefined as unknown, platform: { os: 'linux' } }
    app.mutex = new MutexManager(app as never)
    const versionService = { resolveServerVersion: vi.fn() }
    const service = new LaunchService(app as never, (() => '/data') as never, {} as never, encoder as never, versionService as never)
    vi.spyOn(service, 'generateServerOptions').mockResolvedValue({ javaPath: '/jre/actual/bin/java' } as never)
    return { app, service, versionService }
  }
  function child(pid: number) {
    return Object.assign(new EventEmitter(), { pid, unref: vi.fn() })
  }

  it('lets unrelated launches finish while version preparation is slow', async () => {
    const { service, versionService } = setup()
    let release!: (version: { id: string; minecraftVersion: string }) => void
    versionService.resolveServerVersion
      .mockReturnValueOnce(new Promise(resolve => { release = resolve }))
      .mockResolvedValueOnce({ id: 'ready', minecraftVersion: '1' })
    h.launchServer.mockResolvedValue(child(42))
    const options = { java: '/jre/old/bin/java', side: 'server', version: 'v', gameDirectory: '/game' } as never
    const slow = service.launch(options)
    await vi.waitFor(() => expect(versionService.resolveServerVersion).toHaveBeenCalledOnce())
    await expect(service.launch(options)).resolves.toBe(42)
    release({ id: 'slow', minecraftVersion: '1' })
    await expect(slow).resolves.toBe(42)
  })

  it('registers the actual middleware-selected Java before releasing the spawn lock', async () => {
    const { app, service, versionService } = setup()
    versionService.resolveServerVersion.mockResolvedValue({ id: 'v', minecraftVersion: '1' })
    let release!: (process: ReturnType<typeof child>) => void
    h.launchServer.mockReturnValue(new Promise(resolve => { release = resolve }))
    const launch = service.launch({ java: '/jre/old/bin/java', side: 'server', version: 'v', gameDirectory: '/game' } as never)
    await vi.waitFor(() => expect(h.launchServer).toHaveBeenCalled())
    let tracked = false
    const removal = withJavaRuntimeLock(app as never, '/jre/actual/bin/java', async () => {
      tracked = (await service.getGameProcesses()).some(game => game.options.java === '/jre/actual/bin/java')
    })
    await Promise.resolve()
    expect(tracked).toBe(false)
    release(child(43))
    await Promise.all([launch, removal])
    expect(tracked).toBe(true)
  })

  it('does not hold the spawn lock while launch history is being written', async () => {
    const { app, service, versionService } = setup()
    versionService.resolveServerVersion.mockResolvedValue({ id: 'v', minecraftVersion: '1' })
    h.launchServer.mockResolvedValue(child(44))
    let finish!: () => void
    h.historyBegin.mockReturnValue(new Promise<void>(resolve => { finish = resolve }))
    const options = { java: '/jre/old/bin/java', side: 'server', version: 'v', gameDirectory: '/game' } as never
    await expect(service.launch(options)).resolves.toBe(44)
    await expect(withJavaRuntimeLock(app as never, '/jre/actual/bin/java', async () => 'available')).resolves.toBe('available')
    finish()
  })

  it('preserves stream chunk boundaries and intentional blank lines in exit logs', async () => {
    const encoder = {
      guessEncodingByBuffer: vi.fn().mockResolvedValue('utf8'),
      decode: vi.fn(async (buffer: Buffer) => {
        const text = buffer.toString('utf8')
        if (text === 'one\n' || text === 'error\r\n') {
          await new Promise(resolve => setTimeout(resolve, 30))
        }
        return text
      }),
    }
    const { service, versionService } = setup(encoder)
    const emitted = vi.spyOn(service, 'emit')
    versionService.resolveServerVersion.mockResolvedValue({ id: 'v', minecraftVersion: '1' })
    const process = Object.assign(child(45), { stdout: new EventEmitter(), stderr: new EventEmitter() })
    h.launchServer.mockResolvedValue(process)
    await service.launch({ java: '/jre/old/bin/java', side: 'server', version: 'v', gameDirectory: '/game' } as never)

    process.stdout.emit('data', Buffer.from('one\n'))
    process.stdout.emit('data', Buffer.from('two'))
    process.stdout.emit('data', Buffer.from(' fragment\n\nintended\n'))
    process.stderr.emit('data', Buffer.from('error\r\n'))
    process.stderr.emit('data', Buffer.from('continued'))
    await vi.waitFor(() => expect(emitted).toHaveBeenCalledWith('minecraft-stderr', expect.objectContaining({ stderr: 'continued' })))
    h.watcher!.emit('minecraft-exit', { code: 1, signal: null })

    await vi.waitFor(() => expect(emitted).toHaveBeenCalledWith('minecraft-exit', expect.objectContaining({
      stdLog: 'one\ntwo fragment\n\nintended\n',
      errorLog: 'error\r\ncontinued',
    })))
  })

  it('discards pending and subsequent stdout when the game becomes ready', async () => {
    let finishDecode!: (text: string) => void
    const encoder = {
      guessEncodingByBuffer: vi.fn().mockResolvedValue('utf8'),
      decode: vi.fn(() => new Promise<string>(resolve => { finishDecode = resolve })),
    }
    const { service, versionService } = setup(encoder)
    const emitted = vi.spyOn(service, 'emit')
    versionService.resolveServerVersion.mockResolvedValue({ id: 'v', minecraftVersion: '1' })
    const process = Object.assign(child(46), { stdout: new EventEmitter() })
    h.launchServer.mockResolvedValue(process)
    await service.launch({ java: '/jre/old/bin/java', side: 'server', version: 'v', gameDirectory: '/game' } as never)

    process.stdout.emit('data', Buffer.from('before ready'))
    await vi.waitFor(() => expect(encoder.decode).toHaveBeenCalledOnce())
    h.watcher!.emit('minecraft-window-ready')
    finishDecode('before ready')
    await vi.waitFor(() => expect(emitted).toHaveBeenCalledWith('minecraft-stdout', expect.objectContaining({ stdout: 'before ready' })))
    encoder.decode.mockResolvedValueOnce('after ready')
    process.stdout.emit('data', Buffer.from('after ready'))
    await vi.waitFor(() => expect(emitted).toHaveBeenCalledWith('minecraft-stdout', expect.objectContaining({ stdout: 'after ready' })))
    h.watcher!.emit('minecraft-exit', { code: 1, signal: null })
    await vi.waitFor(() => expect(emitted).toHaveBeenCalledWith('minecraft-exit', expect.objectContaining({ stdLog: '' })))
  })
})
