import type { Instance } from '@xmcl/instance'
import { describe, expect, test } from 'vitest'
import type { UserProfile } from '../entities/user.schema'
import { generateLaunchOptionsWithGlobal } from './launch'

const createInstance = (overrides: Partial<Instance> = {}) =>
  ({
    path: '/instance',
    env: {},
    ...overrides,
  }) as Instance

const baseOptions = {
  token: '',
  operationId: 'test',
  javaPath: '/java/bin/java',
  globalEnv: {},
  globalMcOptions: [],
  globalAssignMemory: false,
  globalMinMemory: 0,
  globalMaxMemory: 0,
  modCount: 0,
  getOrInstallAuthlibInjector: async () => '/authlib.jar',
  track: async <T>(_token: string, operation: () => Promise<T>) => operation(),
}

describe('AOT playback selection', () => {
  const profile = { path: '/java28', vmOptions: ['-Dprofile=aot'] }
  const options = { ...baseOptions, globalJavaVmOptions: ['-Dprofile=default'], aotJava: profile }
  const user = { authority: 'x://dev' } as UserProfile
  const vanilla = createInstance({ vanillaAot: true, disableAuthlibInjector: true, runtime: { minecraft: '1.21.1' } as Instance['runtime'] })

  test('keeps the fallback profile intact and permits offline playback without an agent', async () => {
    const result = await generateLaunchOptionsWithGlobal(vanilla, user, '1.21.1', options)
    expect(result).toMatchObject({ java: baseOptions.javaPath, vmOptions: ['-Dprofile=default'], vanillaAot: 'use', aotJava: profile })
  })

  test('does not select playback for an injector, dry run, mod loader or server', async () => {
    for (const result of await Promise.all([
      generateLaunchOptionsWithGlobal({ ...vanilla, disableAuthlibInjector: false }, user, '1.21.1', options),
      generateLaunchOptionsWithGlobal(vanilla, user, '1.21.1', { ...options, dry: true }),
      generateLaunchOptionsWithGlobal({ ...vanilla, runtime: { ...vanilla.runtime, forge: '52' } }, user, '1.21.1', options),
      generateLaunchOptionsWithGlobal(vanilla, user, '1.21.1', { ...options, side: 'server' }),
    ])) expect(result.vanillaAot).toBeUndefined()
  })
})

describe('generateLaunchOptionsWithGlobal Java options', () => {
  test('falls back to global options when neither instance nor Java profile specifies them', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance(),
      { authority: '' } as UserProfile,
      '1.20.1',
      {
        ...baseOptions,
        globalPrependCommand: 'gamemoderun mangohud',
        globalVmOptions: ['-XX:+UseG1GC'],
      },
    )

    expect(options.prependCommand).toBe('gamemoderun mangohud')
    expect(options.vmOptions).toEqual(['-XX:+UseG1GC'])
  })

  test('uses per-Java options over global options when the instance has no overrides', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance(),
      { authority: '' } as UserProfile,
      '1.20.1',
      {
        ...baseOptions,
        globalPrependCommand: 'gamemoderun mangohud',
        globalVmOptions: ['-XX:+UseG1GC'],
        globalJavaPrependCommand: 'prime-run',
        globalJavaVmOptions: ['-Xmx4G'],
      },
    )

    expect(options.prependCommand).toBe('prime-run')
    expect(options.vmOptions).toEqual(['-Xmx4G'])
  })

  test('falls back to global options when the Java profile settings were cleared', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance(),
      { authority: '' } as UserProfile,
      '1.20.1',
      {
        ...baseOptions,
        globalPrependCommand: 'gamemoderun mangohud',
        globalVmOptions: ['-XX:+UseG1GC'],
        globalJavaPrependCommand: '',
        globalJavaVmOptions: [],
      },
    )

    expect(options.prependCommand).toBe('gamemoderun mangohud')
    expect(options.vmOptions).toEqual(['-XX:+UseG1GC'])
  })

  test('uses explicit empty instance settings instead of per-Java and global options', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ prependCommand: '', vmOptions: [] }),
      { authority: '' } as UserProfile,
      '1.20.1',
      {
        ...baseOptions,
        globalPrependCommand: 'gamemoderun mangohud',
        globalVmOptions: ['-XX:+UseG1GC'],
        globalJavaPrependCommand: 'prime-run',
        globalJavaVmOptions: ['-Xmx4G'],
      },
    )

    expect(options.prependCommand).toBe('')
    expect(options.vmOptions).toEqual([])
  })
})

describe('generateLaunchOptionsWithGlobal quick play targets', () => {
  test('passes the pinned instance world to the launch options', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ world: 'My World' }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...baseOptions },
    )

    expect(options.world).toBe('My World')
    expect(options.server).toBeUndefined()
  })

  test('has no world when the instance does not pin one', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance(),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...baseOptions },
    )

    expect(options.world).toBeUndefined()
  })

  test('a one-off world override wins over the pinned world', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ world: 'pinned-world' }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...baseOptions, overrides: { world: 'one-off-world' } },
    )

    expect(options.world).toBe('one-off-world')
  })
})
