import { describe, test, expect, vi } from 'vitest'
import { launchInstanceCommand, LaunchInstanceInputSchema } from './launch'
import type { CommandContext } from '../types'
import { AuthlibInjectorServiceKey } from '../../services/AuthlibInjectorService'
import { BaseServiceKey } from '../../services/BaseService'
import { VersionInstallServiceKey } from '../../services/InstallService'
import { InstanceServiceKey } from '../../services/InstanceService'
import { JavaServiceKey } from '../../services/JavaService'
import { LaunchServiceKey } from '../../services/LaunchService'
import { UserServiceKey } from '../../services/UserService'
import { VersionServiceKey } from '../../services/VersionService'

function makeInstance(overrides: Partial<any> = {}) {
  return {
    path: '/home/u/inst/foo',
    name: 'foo',
    runtime: {
      minecraft: '1.21.1',
      forge: '',
      fabricLoader: '',
      quiltLoader: '',
      neoForged: '',
      optifine: '',
      labyMod: '',
    },
    java: '',
    version: '',
    ...overrides,
  }
}

function makeUser(overrides: Partial<any> = {}) {
  return {
    id: 'u1',
    username: 'tester',
    authority: 'https://example.com',
    profiles: {},
    ...overrides,
  }
}

function makeSettings(overrides: Partial<any> = {}) {
  return {
    globalEnv: {},
    globalMcOptions: [],
    globalAssignMemory: false,
    globalMinMemory: 0,
    globalMaxMemory: 0,
    globalHideLauncher: false,
    globalShowLog: false,
    globalFastLaunch: false,
    globalDisableAuthlibInjector: true, // skip authlib install in test
    globalDisableElyByAuthlib: false,
    globalPreExecuteCommand: '',
    ...overrides,
  }
}

function makeCtx(callImpl: (key: string, method: string, ...args: any[]) => any): CommandContext {
  const ctx: CommandContext = {
    mode: 'cli',
    signal: new AbortController().signal,
    call: vi.fn((key: any, method: any, ...args: any[]) =>
      Promise.resolve(callImpl(String(key), String(method), ...args)),
    ) as any,
    state: vi.fn() as any,
    resolveInstance: vi.fn(async (ref: string) => makeInstance({ path: ref })) as any,
    resolveUser: vi.fn(async () => makeUser()) as any,
    pickInstance: vi.fn() as any,
    pickUser: vi.fn() as any,
    prompt: vi.fn() as any,
    confirm: vi.fn() as any,
    select: vi.fn() as any,
    task: ((_n: string, run: any) => run({ update: () => {}, child: () => ({}) as any })) as any,
    out: { log: vi.fn(), json: vi.fn(), table: vi.fn() },
  }
  return ctx
}

describe('LaunchInstanceInputSchema', () => {
  test('accepts minimal input and applies defaults', () => {
    const parsed = LaunchInstanceInputSchema.parse({ instance: '/p/i' })
    expect(parsed).toEqual({
      instance: '/p/i',
      side: 'client',
      modCount: 0,
      dry: false,
    })
  })

  test('validates server shape', () => {
    expect(() =>
      LaunchInstanceInputSchema.parse({
        instance: '/p/i',
        server: { host: 'mc.example.com', port: 25565 },
      }),
    ).not.toThrow()
    expect(() =>
      LaunchInstanceInputSchema.parse({
        instance: '/p/i',
        server: { host: '', port: 25565 },
      }),
    ).toThrow()
  })

  test('rejects empty instance ref', () => {
    expect(() => LaunchInstanceInputSchema.parse({ instance: '' })).toThrow()
  })
})

describe('launchInstanceCommand', () => {
  test('orchestrates services through ctx.call and returns the launch pid', async () => {
    const launchSpy = vi.fn(async () => 4242)
    const ctx = makeCtx((key, method) => {
      if (key === UserServiceKey && method === 'refreshUser') return makeUser()
      if (key === VersionInstallServiceKey && method === 'installInstance') return { version: 'v1' }
      if (key === InstanceServiceKey && method === 'editInstance') return undefined
      if (key === VersionServiceKey && method === 'resolveLocalVersion')
        return { id: 'v1', minecraftVersion: '1.21.1', libraries: [], pathChain: ['/v'] }
      if (key === JavaServiceKey && method === 'getJavaState')
        return {
          all: [{ path: '/java', valid: true, version: '21', majorVersion: 21, arch: 'x64' }],
        }
      if (key === JavaServiceKey && method === 'resolveJava')
        return { path: '/java', valid: true, version: '21', majorVersion: 21, arch: 'x64' }
      if (key === BaseServiceKey && method === 'getSettings') return makeSettings()
      if (key === AuthlibInjectorServiceKey && method === 'getOrInstallAuthlibInjector')
        return '/authlib.jar'
      if (key === LaunchServiceKey && method === 'launch') return launchSpy()
      throw new Error(`Unexpected ctx.call(${key}, ${method})`)
    })

    const pid = await launchInstanceCommand.handler(
      LaunchInstanceInputSchema.parse({ instance: '/inst/foo', user: 'u1', modCount: 5 }),
      ctx,
    )

    expect(pid).toBe(4242)
    expect(launchSpy).toHaveBeenCalledOnce()
    expect(ctx.resolveInstance).toHaveBeenCalledWith('/inst/foo')
    expect(ctx.resolveUser).toHaveBeenCalledWith('u1')
    expect(ctx.call).toHaveBeenCalledWith(
      VersionInstallServiceKey,
      'installInstance',
      expect.objectContaining({
        type: 'instance',
        instancePath: '/inst/foo',
        selectedVersion: '',
      }),
    )
    expect(ctx.call).toHaveBeenCalledWith(InstanceServiceKey, 'editInstance', {
      instancePath: '/inst/foo',
      version: 'v1',
    })
  })

  test('installs a missing version before launching', async () => {
    const installSpy = vi.fn(() => ({ version: 'installed-v1' }))
    let launchedVersion: string | undefined
    const ctx = makeCtx((key, method, options) => {
      if (key === UserServiceKey && method === 'refreshUser') return makeUser()
      if (key === VersionInstallServiceKey && method === 'installInstance') return installSpy()
      if (key === InstanceServiceKey && method === 'editInstance') return undefined
      if (key === VersionServiceKey && method === 'resolveLocalVersion')
        return { id: 'installed-v1', minecraftVersion: '1.21.1', libraries: [], pathChain: ['/v'] }
      if (key === JavaServiceKey && method === 'getJavaState')
        return {
          all: [{ path: '/java', valid: true, version: '21', majorVersion: 21, arch: 'x64' }],
        }
      if (key === JavaServiceKey && method === 'resolveJava')
        return { path: '/java', valid: true, version: '21', majorVersion: 21, arch: 'x64' }
      if (key === BaseServiceKey && method === 'getSettings') return makeSettings()
      if (key === LaunchServiceKey && method === 'launch') {
        launchedVersion = options.version
        return 4242
      }
      throw new Error(`Unexpected ctx.call(${key}, ${method})`)
    })

    await expect(
      launchInstanceCommand.handler(
        LaunchInstanceInputSchema.parse({ instance: '/inst/foo' }),
        ctx,
      ),
    ).resolves.toBe(4242)
    expect(installSpy).toHaveBeenCalledOnce()
    expect(launchedVersion).toBe('installed-v1')
  })

  test('dry mode still throws when no version matches the instance', async () => {
    const ctx = makeCtx((key, method) => {
      if (key === VersionServiceKey && method === 'getLocalVersions') return { local: [] }
      throw new Error(`Unexpected ctx.call(${key}, ${method})`)
    })

    await expect(
      launchInstanceCommand.handler(
        LaunchInstanceInputSchema.parse({ instance: '/inst/foo', dry: true }),
        ctx,
      ),
    ).rejects.toThrow(/No local version matches/)
  })

  test('does not launch when the instance changes during installation', async () => {
    const launchSpy = vi.fn()
    const ctx = makeCtx((key, method) => {
      if (key === VersionInstallServiceKey && method === 'installInstance') return { version: 'v1' }
      if (key === LaunchServiceKey && method === 'launch') return launchSpy()
      throw new Error(`Unexpected ctx.call(${key}, ${method})`)
    })
    ;(ctx.resolveInstance as any)
      .mockResolvedValueOnce(makeInstance({ path: '/inst/foo', version: 'old' }))
      .mockResolvedValueOnce(makeInstance({ path: '/inst/foo', version: 'changed' }))

    await expect(
      launchInstanceCommand.handler(
        LaunchInstanceInputSchema.parse({ instance: '/inst/foo' }),
        ctx,
      ),
    ).rejects.toThrow(/changed while preparing launch/)
    expect(launchSpy).not.toHaveBeenCalled()
  })

  test('falls back to auto-detected Java when the pinned instance.java path is gone', async () => {
    // Bug #1 regression: when the user has pinned a Java path that no longer
    // resolves (uninstalled / moved), launch must NOT spawn with that broken
    // path. It should silently use the auto-detected Java instead.
    let spawnedJava: string | undefined
    const ctx = makeCtx((key, method, _arg) => {
      if (key === UserServiceKey && method === 'refreshUser') return makeUser()
      if (key === VersionInstallServiceKey && method === 'installInstance') return { version: 'v1' }
      if (key === InstanceServiceKey && method === 'editInstance') return undefined
      if (key === VersionServiceKey && method === 'resolveLocalVersion')
        return { id: 'v1', minecraftVersion: '1.21.1', libraries: [], pathChain: ['/v'] }
      if (key === JavaServiceKey && method === 'getJavaState') {
        return {
          all: [
            {
              path: '/usr/local/jdk-21/bin/java',
              valid: true,
              version: '21',
              majorVersion: 21,
              arch: 'x64',
            },
          ],
        }
      }
      if (key === JavaServiceKey && method === 'resolveJava') {
        // Pinned path no longer exists on disk.
        return undefined
      }
      if (key === BaseServiceKey && method === 'getSettings') return makeSettings()
      if (key === LaunchServiceKey && method === 'launch') {
        spawnedJava = (_arg as any)?.java
        return 9999
      }
      throw new Error(`Unexpected ctx.call(${key}, ${method})`)
    })

    // Pin a deleted path.
    ;(ctx.resolveInstance as any).mockImplementation(async (ref: string) =>
      makeInstance({
        path: ref,
        java: '/deleted/old-jdk/bin/java',
      }),
    )

    const pid = await launchInstanceCommand.handler(
      LaunchInstanceInputSchema.parse({ instance: '/inst/foo' }),
      ctx,
    )

    expect(pid).toBe(9999)
    expect(spawnedJava).toBe('/usr/local/jdk-21/bin/java')
  })

  test('dry mode skips LaunchService.launch', async () => {
    const launchSpy = vi.fn()
    const ctx = makeCtx((key, method) => {
      if (key === UserServiceKey && method === 'refreshUser') return makeUser()
      if (key === VersionServiceKey && method === 'getLocalVersions')
        return { local: [{ id: 'v1', minecraft: '1.21.1' }] }
      if (key === VersionServiceKey && method === 'resolveLocalVersion')
        return { id: 'v1', minecraftVersion: '1.21.1', libraries: [], pathChain: ['/v'] }
      if (key === JavaServiceKey && method === 'getJavaState')
        return {
          all: [{ path: '/java', valid: true, version: '21', majorVersion: 21, arch: 'x64' }],
        }
      if (key === JavaServiceKey && method === 'resolveJava')
        return { path: '/java', valid: true, version: '21', majorVersion: 21, arch: 'x64' }
      if (key === BaseServiceKey && method === 'getSettings') return makeSettings()
      if (key === LaunchServiceKey && method === 'launch') {
        launchSpy()
        return 0
      }
      throw new Error(`Unexpected ctx.call(${key}, ${method})`)
    })

    const result = await launchInstanceCommand.handler(
      LaunchInstanceInputSchema.parse({ instance: '/inst/foo', dry: true }),
      ctx,
    )
    expect(result).toBeUndefined()
    expect(launchSpy).not.toHaveBeenCalled()
  })

  test('server side skips client installInstance/refreshUser and passes nogui', async () => {
    const launchSpy = vi.fn(async (opts: any) => {
      expect(opts.side).toBe('server')
      expect(opts.nogui).toBe(true)
      expect(opts.version).toBe('1.20.1-fabric0.16.10')
      return 7777
    })
    const ctx = makeCtx((key, method, arg) => {
      if (key === VersionInstallServiceKey && method === 'installInstance') {
        throw new Error('server launch must not call client installInstance')
      }
      if (key === UserServiceKey && method === 'refreshUser') {
        throw new Error('server launch must not call refreshUser')
      }
      if (key === VersionServiceKey && method === 'resolveServerVersion')
        return { id: '1.20.1-fabric0.16.10', minecraftVersion: '1.20.1', libraries: [], pathChain: ['/v'] }
      if (key === JavaServiceKey && method === 'getJavaState')
        return {
          all: [{ path: '/java21', valid: true, version: '21.0.8', majorVersion: 21, arch: 'x64' }],
        }
      if (key === JavaServiceKey && method === 'resolveJava')
        return { path: '/java21', valid: true, version: '21.0.8', majorVersion: 21, arch: 'x64' }
      if (key === BaseServiceKey && method === 'getSettings') return makeSettings()
      if (key === LaunchServiceKey && method === 'launch') return launchSpy(arg)
      throw new Error(`Unexpected ctx.call(${key}, ${method})`)
    })

    const pid = await launchInstanceCommand.handler(
      LaunchInstanceInputSchema.parse({
        instance: '/inst/foo',
        side: 'server',
        version: '1.20.1-fabric0.16.10',
        nogui: true,
      }),
      ctx,
    )
    expect(pid).toBe(7777)
    expect(launchSpy).toHaveBeenCalledOnce()
  })
})
