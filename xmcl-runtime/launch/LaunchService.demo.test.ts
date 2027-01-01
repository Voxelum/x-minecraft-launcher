import { describe, expect, it, vi } from 'vitest'
import { AUTHORITY_DEV, AUTHORITY_MICROSOFT, type LaunchOptions } from '@xmcl/runtime-api'
import { LaunchService } from './LaunchService'

const h = vi.hoisted(() => ({
  generateArguments: vi.fn().mockResolvedValue(['java', '--demo']),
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

function createLaunchService() {
  const app = {
    version: '1.0.0',
    platform: { os: 'linux', osRelease: '6.0' },
  }
  const getPath = () => '/minecraft'
  const userTokenStorage = { get: vi.fn().mockResolvedValue('mc-token') }
  const versionService = {
    resolveLocalVersion: vi.fn().mockResolvedValue({
      id: '1.21.4',
      minecraftVersion: '1.21.4',
      mainClass: 'net.minecraft.client.main.Main',
      libraries: [],
      arguments: { game: [], jvm: [] },
      pathChain: ['/minecraft/versions/1.21.4'],
      inheritances: ['1.21.4'],
      assetIndex: { id: '1.21.4', sha1: '', size: 0, totalSize: 0, url: '' },
      assets: '1.21.4',
      downloads: {},
      logging: {},
      minimumLauncherVersion: 21,
      releaseTime: '',
      time: '',
      type: 'release',
      minecraftDirectory: '/minecraft',
    }),
  }
  const service = new LaunchService(
    app as any,
    getPath as any,
    userTokenStorage as any,
    {} as any,
    versionService as any,
  )
  return service
}

describe('LaunchService demo mode option generation', () => {
  it('sets demo=true for a Microsoft account without a game profile', async () => {
    h.generateArguments.mockClear()
    const service = createLaunchService()
    const options: LaunchOptions = {
      side: 'client',
      version: '1.21.4',
      gameDirectory: '/minecraft/instances/test',
      java: process.execPath,
      user: {
        id: 'ms-user-id',
        username: 'demo@example.invalid',
        authority: AUTHORITY_MICROSOFT,
        invalidated: false,
        expiredAt: Date.now() + 3600_000,
        profiles: {},
        selectedProfile: '',
      },
    }

    await service.generateArguments(options)

    expect(h.generateArguments).toHaveBeenCalledWith(expect.objectContaining({
      demo: true,
    }))
  })

  it('sets demo=false for a Microsoft account with a valid game profile', async () => {
    h.generateArguments.mockClear()
    const service = createLaunchService()
    const options: LaunchOptions = {
      side: 'client',
      version: '1.21.4',
      gameDirectory: '/minecraft/instances/test',
      java: process.execPath,
      user: {
        id: 'ms-user-id',
        username: 'paid@example.invalid',
        authority: AUTHORITY_MICROSOFT,
        invalidated: false,
        expiredAt: Date.now() + 3600_000,
        profiles: {
          'uuid-1': { id: 'uuid-1', name: 'PaidPlayer', textures: { SKIN: { url: '' } } },
        },
        selectedProfile: 'uuid-1',
      },
    }

    await service.generateArguments(options)

    expect(h.generateArguments).toHaveBeenCalledWith(expect.objectContaining({
      demo: false,
    }))
  })

  it('sets demo=false for an offline account', async () => {
    h.generateArguments.mockClear()
    const service = createLaunchService()
    const options: LaunchOptions = {
      side: 'client',
      version: '1.21.4',
      gameDirectory: '/minecraft/instances/test',
      java: process.execPath,
      user: {
        id: 'offline-id',
        username: 'OfflinePlayer',
        authority: AUTHORITY_DEV,
        invalidated: false,
        expiredAt: Date.now() + 3600_000,
        profiles: {
          'offline-uuid': { id: 'offline-uuid', name: 'OfflinePlayer', textures: { SKIN: { url: '' } } },
        },
        selectedProfile: 'offline-uuid',
      },
    }

    await service.generateArguments(options)

    expect(h.generateArguments).toHaveBeenCalledWith(expect.objectContaining({
      demo: false,
    }))
  })
})
