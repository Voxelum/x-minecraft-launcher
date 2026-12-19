import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import MutexManager from '../app/MutexManager'
import { withJavaRuntimeLock } from '../java/javaRuntimeLock'
import { LaunchService } from './LaunchService'

const h = vi.hoisted(() => ({
  launch: vi.fn(),
  prepareForgeZipIndex: vi.fn(),
  launchServer: vi.fn(),
  historyBegin: vi.fn(),
  historyComplete: vi.fn(),
  historyMarkReady: vi.fn(),
  watcher: undefined as EventEmitter | undefined,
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
    const app = { mutex: undefined as unknown, platform: { os: 'linux' }, appDataPath: '/app data' }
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

describe('Java lock during launch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.historyBegin.mockResolvedValue(undefined)
    h.historyComplete.mockResolvedValue(undefined)
    h.historyMarkReady.mockResolvedValue(undefined)
    h.watcher = undefined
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
