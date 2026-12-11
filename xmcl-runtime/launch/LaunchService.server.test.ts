import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import { join } from 'path'
import { MinecraftFolder, ResolvedServerVersion } from '@xmcl/core'
import { LaunchService } from './LaunchService'
import { VersionService } from './VersionService'

const h = vi.hoisted(() => ({
  launchServer: vi.fn(),
  historyBegin: vi.fn(),
  access: vi.fn(),
}))
vi.mock('fs-extra', async (importOriginal) => ({
  ...await importOriginal<typeof import('fs-extra')>(),
  access: h.access,
}))
vi.mock('@xmcl/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@xmcl/core')>(),
  launchServer: h.launchServer,
  createMinecraftProcessWatcher: () => new EventEmitter(),
}))
vi.mock('create-desktop-shortcuts/src/windows.vbs', () => ({ default: '' }))
vi.mock('~/app', () => ({
  Inject: () => () => {},
  LauncherAppKey: Symbol('LauncherAppKey'),
  kGameDataPath: Symbol('kGameDataPath'),
}))
vi.mock('~/service', () => {
  class Base {
    constructor(public app: unknown) {}
    getAppDataPath(path: string) { return path }
    log() {}
    warn() {}
    error() {}
    emit() {}
  }
  return {
    ExposeServiceKey: () => () => {},
    AbstractService: Base,
    StatefulService: Base,
    ServiceStateManager: class {},
    Singleton: () => () => {},
  }
})
vi.mock('../app/LauncherApp', () => ({ LauncherApp: class {} }))
vi.mock('~/user', () => ({ kUserTokenStorage: Symbol('kUserTokenStorage') }))
vi.mock('~/encoding', () => ({ kEncodingWorker: Symbol('kEncodingWorker') }))
vi.mock('~/user/YggdrasilSeriveRegistry', () => ({ kYggdrasilSeriveRegistry: Symbol('kYggdrasilSeriveRegistry') }))
vi.mock('~/infra/recoverRestore', () => ({ recoverRestore: vi.fn() }))
vi.mock('../infra/telemetry_context', () => ({ runWithInternalSpan: (_name: string, operation: () => unknown) => operation() }))
vi.mock('./LaunchHistoryStore', () => ({
  LaunchHistoryStore: class {
    begin = h.historyBegin
  },
}))

function createLaunchService(sharedRoot: string) {
  const app = {} as any
  return new LaunchService(
    app,
    (...args: string[]) => join(sharedRoot, ...args),
    {} as any,
    {} as any,
    {} as any,
  )
}

describe('Local Server launch & version resolution regressions', () => {
  it('P0-1: generateServerOptions resolves libraries and server jar from shared gameDataPath, not instance gameDirectory', async () => {
    h.access.mockRejectedValue(new Error('ENOENT'))
    const sharedRoot = '/shared/minecraft-data'
    const instanceDir = '/instances/my-server-instance'
    const sharedFolder = MinecraftFolder.from(sharedRoot)
    const service = createLaunchService(sharedRoot)

    const version: ResolvedServerVersion = {
      id: '1.21.1',
      minecraftVersion: '1.21.1',
      mainClass: 'net.fabricmc.loader.impl.launch.server.FabricServerLauncher',
      libraries: [
        {
          name: 'net.fabricmc:fabric-loader:0.16.0',
          groupId: 'net.fabricmc',
          artifactId: 'fabric-loader',
          version: '0.16.0',
          isSnapshot: false,
          type: 'jar',
          classifier: '',
          isNative: false,
          path: 'net/fabricmc/fabric-loader/0.16.0/fabric-loader-0.16.0.jar',
          download: {
            path: 'net/fabricmc/fabric-loader/0.16.0/fabric-loader-0.16.0.jar',
            sha1: 'abc',
            size: 100,
            url: 'https://example.com/fabric-loader.jar',
          },
        },
      ],
      arguments: { jvm: [], game: [] },
    }

    const opts = await service.generateServerOptions(
      {
        version: '1.21.1',
        gameDirectory: instanceDir,
        java: '/usr/bin/java',
        side: 'server',
      } as any,
      version,
    )

    expect(opts.extraExecOption?.cwd).toBe(join(instanceDir, 'server'))
    expect(opts.classPath).toContain(
      sharedFolder.getLibraryByPath('net/fabricmc/fabric-loader/0.16.0/fabric-loader-0.16.0.jar'),
    )
    expect(opts.classPath).not.toContain(
      MinecraftFolder.from(instanceDir).getLibraryByPath('net/fabricmc/fabric-loader/0.16.0/fabric-loader-0.16.0.jar'),
    )
  })

  it('P0-1b: generateServerOptions does not inject vanilla server.jar into classpath for modern Forge/NeoForge args mode', async () => {
    h.access.mockRejectedValue(new Error('ENOENT'))
    const sharedRoot = '/shared/minecraft-data'
    const instanceDir = '/instances/neoforge-instance'
    const sharedFolder = MinecraftFolder.from(sharedRoot)
    const service = createLaunchService(sharedRoot)

    const version: ResolvedServerVersion = {
      id: '1.21.1-neoforge-21.1.77',
      minecraftVersion: '1.21.1',
      mainClass: 'cpw.mods.bootstraplauncher.BootstrapLauncher',
      libraries: [],
      arguments: {
        jvm: ['-p', 'libraries/cpw/mods/bootstraplauncher.jar'],
        game: ['--launchTarget', 'forgeserver'],
      },
    }

    const opts = await service.generateServerOptions(
      {
        version: version.id,
        gameDirectory: instanceDir,
        java: '/usr/bin/java',
        side: 'server',
      } as any,
      version,
    )

    expect(opts.classPath?.some((p) => p.endsWith('1.21.1-server.jar'))).toBe(false)
  })

  it('P0-2: generateServerOptions keeps java.exe instead of replacing with javaw.exe on Windows', async () => {
    h.access.mockResolvedValue(undefined)
    const sharedRoot = '/shared/minecraft-data'
    const service = createLaunchService(sharedRoot)

    const version: ResolvedServerVersion = {
      id: '1.21.1',
      minecraftVersion: '1.21.1',
      mainClass: '',
      jar: '../versions/1.21.1/1.21.1-server.jar',
      libraries: [],
      arguments: { jvm: [], game: [] },
    }

    const opts = await service.generateServerOptions(
      {
        version: '1.21.1',
        gameDirectory: '/instances/win-server',
        java: 'C:\\Java\\jdk-21\\bin\\java.exe',
        side: 'server',
      } as any,
      version,
    )

    expect(opts.javaPath).toBe('C:\\Java\\jdk-21\\bin\\java.exe')
  })

  it('P0-4: VersionService.refreshServerVersion preserves type="vanilla" for vanilla server profiles', async () => {
    const { Version } = await import('@xmcl/core')
    const parseServerSpy = vi.spyOn(Version, 'parseServer').mockResolvedValue({
      id: '1.21.1',
      minecraftVersion: '1.21.1',
      mainClass: '',
      jar: '../versions/1.21.1/1.21.1-server.jar',
      libraries: [],
      arguments: { jvm: [], game: [] },
    })

    const added: any[] = []
    const versionService: VersionService = Object.create(VersionService.prototype)
    Reflect.set(versionService, 'getPath', (...args: string[]) => join('/shared/minecraft-data', ...args))
    Reflect.set(versionService, 'state', {
      serverProfileAdd: (v: any) => added.push(v),
      serverProfileRemove: vi.fn(),
    })

    try {
      await versionService.refreshServerVersion('1.21.1')
      expect(added).toHaveLength(1)
      expect(added[0]).toEqual({
        id: '1.21.1',
        type: 'vanilla',
        minecraft: '1.21.1',
        version: undefined,
      })
    } finally {
      parseServerSpy.mockRestore()
    }
  })

  it('sendServerCommand writes command with trailing newline to running server stdin', async () => {
    const write = vi.fn((_chunk: string, cb?: (err?: Error | null) => void) => {
      cb?.(null)
      return true
    })
    const service = createLaunchService('/shared/minecraft-data')
    Reflect.set(service, 'processes', {
      99: {
        pid: 99,
        side: 'server',
        ready: true,
        launchId: 'launch-1',
        options: { java: '/usr/bin/java' },
        process: { stdin: { writable: true, destroyed: false, write } },
      },
    })

    await expect(service.sendServerCommand(99, 'list')).resolves.toBe(true)
    expect(write).toHaveBeenCalledWith('list\n', expect.any(Function))
    await expect(service.sendServerCommand(100, 'list')).resolves.toBe(false)
  })
})
