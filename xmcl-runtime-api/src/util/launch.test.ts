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

describe('Forge ZIP index opt-in', () => {
  const forge = { minecraft: '1.20.1', forge: '47.3.0' }
  const neo = { minecraft: '1.21.1', neoForged: '21.1.80' }

  async function enabled(runtime: Partial<Instance['runtime']>, optIn: boolean | undefined, options: Partial<Parameters<typeof generateLaunchOptionsWithGlobal>[3]> = {}) {
    const result = await generateLaunchOptionsWithGlobal(
      createInstance({ runtime: runtime as Instance['runtime'], forgeZipIndex: optIn }),
      { authority: '' } as UserProfile,
      'custom-version',
      { ...baseOptions, ...options },
    )
    return !!result.forgeZipIndex
  }

  test('requires the instance opt-in and respects a one-off opt-out', async () => {
    expect(await enabled(forge, undefined)).toBe(false)
    expect(await enabled(forge, false, { overrides: { forgeZipIndex: true } })).toBe(false)
    expect(await enabled(neo, true, { overrides: { forgeZipIndex: false } })).toBe(false)
    expect(await enabled(forge, true)).toBe(true)
    expect(await enabled({ ...forge, forge: '1.20.1-47.3.0' }, true)).toBe(true)
    expect(await enabled(neo, true)).toBe(true)
  })

  test('cannot be forced on for dry runs, servers or unsupported loaders', async () => {
    const overrides = { forgeZipIndex: true }
    expect(await enabled(neo, true, { overrides, dry: true })).toBe(false)
    expect(await enabled(forge, true, { overrides, side: 'server' })).toBe(false)
    expect(await enabled(neo, true, { overrides: { ...overrides, side: 'server' } })).toBe(false)
    for (const runtime of [
      { minecraft: '1.20.1' }, { ...forge, minecraft: '1.20.2' }, { ...neo, neoForged: '21.10.1' },
      { ...forge, fabricLoader: '0.16.0' }, { ...neo, quiltLoader: '0.28.0' }, { ...neo, forge: '52.0.0' },
    ]) {
      expect(await enabled(runtime, true, { overrides })).toBe(false)
    }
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
