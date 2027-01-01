import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AUTHORITY_DEV, type LaunchOptions } from '@xmcl/runtime-api'
import { LaunchService } from './LaunchService'

const h = vi.hoisted(() => ({
  generateArguments: vi.fn().mockResolvedValue(['java']),
}))

vi.mock('@xmcl/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@xmcl/core')>(),
  generateArguments: h.generateArguments,
}))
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
vi.mock('~/user', () => ({ kUserTokenStorage: Symbol('kUserTokenStorage') }))
vi.mock('~/encoding', () => ({ kEncodingWorker: Symbol('kEncodingWorker') }))
vi.mock('~/user/YggdrasilSeriveRegistry', () => ({ kYggdrasilSeriveRegistry: Symbol('kYggdrasilSeriveRegistry') }))
vi.mock('~/infra/recoverRestore', () => ({ recoverRestore: vi.fn() }))
vi.mock('../infra/telemetry_context', () => ({ runWithInternalSpan: (_name: string, operation: () => unknown) => operation() }))
vi.mock('./LaunchHistoryStore', () => ({ LaunchHistoryStore: class {} }))

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

function createTempInstance() {
  const dir = mkdtempSync(join(tmpdir(), 'xmcl-quickplay-'))
  tempDirs.push(dir)
  mkdirSync(join(dir, 'saves'), { recursive: true })
  return dir
}

function createLaunchService(minecraftVersion: string) {
  const app = {
    version: '1.0.0',
    platform: { os: 'linux', osRelease: '6.0' },
  }
  const getPath = () => '/minecraft'
  const userTokenStorage = { get: vi.fn().mockResolvedValue('mc-token') }
  const versionService = {
    resolveLocalVersion: vi.fn().mockResolvedValue({
      id: minecraftVersion,
      minecraftVersion,
      mainClass: 'net.minecraft.client.main.Main',
      libraries: [],
      arguments: { game: [], jvm: [] },
      pathChain: [`/minecraft/versions/${minecraftVersion}`],
      inheritances: [minecraftVersion],
      assetIndex: { id: minecraftVersion, sha1: '', size: 0, totalSize: 0, url: '' },
      assets: minecraftVersion,
      downloads: {},
      logging: {},
      minimumLauncherVersion: 21,
      releaseTime: '',
      time: '',
      type: 'release',
      minecraftDirectory: '/minecraft',
    }),
  }
  return new LaunchService(
    app as any,
    getPath as any,
    userTokenStorage as any,
    {} as any,
    versionService as any,
  )
}

function createLaunchOptions(gameDirectory: string, overrides: Partial<LaunchOptions> = {}): LaunchOptions {
  return {
    side: 'client',
    version: '1.20.1',
    gameDirectory,
    java: process.execPath,
    user: {
      id: 'offline-id',
      username: 'Player',
      authority: AUTHORITY_DEV,
      invalidated: false,
      expiredAt: Date.now() + 3600_000,
      profiles: {
        p1: { id: 'p1', name: 'Player', textures: { SKIN: { url: '' } } },
      },
      selectedProfile: 'p1',
    },
    ...overrides,
  }
}

describe('LaunchService quickPlaySingleplayer validation', () => {
  it('sets quickPlaySingleplayer for an existing save directory on Minecraft 1.20+', async () => {
    h.generateArguments.mockClear()
    const instanceDir = createTempInstance()
    mkdirSync(join(instanceDir, 'saves', 'My World'))

    const service = createLaunchService('1.20.1')
    await service.generateArguments(createLaunchOptions(instanceDir, { world: 'My World' }))

    expect(h.generateArguments).toHaveBeenCalledWith(expect.objectContaining({
      quickPlaySingleplayer: 'My World',
    }))
  })

  it('ignores quickPlaySingleplayer on Minecraft < 1.20', async () => {
    h.generateArguments.mockClear()
    const instanceDir = createTempInstance()
    mkdirSync(join(instanceDir, 'saves', 'My World'))

    const service = createLaunchService('1.19.4')
    await service.generateArguments(createLaunchOptions(instanceDir, { version: '1.19.4', world: 'My World' }))

    const passed = h.generateArguments.mock.calls[0][0]
    expect(passed.quickPlaySingleplayer).toBeUndefined()
  })

  it('lets a pinned server take precedence over a pinned world', async () => {
    h.generateArguments.mockClear()
    const instanceDir = createTempInstance()
    mkdirSync(join(instanceDir, 'saves', 'My World'))

    const service = createLaunchService('1.20.1')
    await service.generateArguments(createLaunchOptions(instanceDir, {
      world: 'My World',
      server: { host: 'mc.example.com', port: 25565 },
    }))

    const passed = h.generateArguments.mock.calls[0][0]
    expect(passed.quickPlayMultiplayer).toBe('mc.example.com:25565')
    expect(passed.quickPlaySingleplayer).toBeUndefined()
  })

  it('rejects relative traversal names like "." and ".." and path separators', async () => {
    const instanceDir = createTempInstance()
    const service = createLaunchService('1.20.1')

    for (const bad of ['.', '..', 'sub/world', 'sub\\world', '../other']) {
      h.generateArguments.mockClear()
      await service.generateArguments(createLaunchOptions(instanceDir, { world: bad }))
      const passed = h.generateArguments.mock.calls[0][0]
      expect(passed.quickPlaySingleplayer, `expected "${bad}" to be ignored`).toBeUndefined()
    }
  })

  it('ignores a target path that is a regular file instead of a directory', async () => {
    h.generateArguments.mockClear()
    const instanceDir = createTempInstance()
    writeFileSync(join(instanceDir, 'saves', 'not-a-world.txt'), 'hello')

    const service = createLaunchService('1.20.1')
    await service.generateArguments(createLaunchOptions(instanceDir, { world: 'not-a-world.txt' }))

    const passed = h.generateArguments.mock.calls[0][0]
    expect(passed.quickPlaySingleplayer).toBeUndefined()
  })

  it('ignores a world whose save folder no longer exists', async () => {
    h.generateArguments.mockClear()
    const instanceDir = createTempInstance()

    const service = createLaunchService('1.20.1')
    await service.generateArguments(createLaunchOptions(instanceDir, { world: 'DeletedWorld' }))

    const passed = h.generateArguments.mock.calls[0][0]
    expect(passed.quickPlaySingleplayer).toBeUndefined()
  })
})
