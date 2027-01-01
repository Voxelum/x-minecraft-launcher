import type { LaunchOptions } from '../services/LaunchService'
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

  test('uses per-Java options over global options when the Java profile is set to only', async () => {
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
        globalJavaVmOptionsMergeMode: 'only',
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
      createInstance({ prependCommand: '', vmOptions: [], vmOptionsMergeMode: 'onlyLocal' }),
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

  test('keeps the selected JVM merge policy when indexing is enabled', async () => {
    const result = await generateLaunchOptionsWithGlobal(
      createInstance({ runtime: forge as Instance['runtime'], forgeZipIndex: true, vmOptions: ['-Dlocal'], vmOptionsMergeMode: 'mergeJavaProfileAndLocal' }),
      { authority: '' } as UserProfile,
      'custom-version',
      { ...baseOptions, globalVmOptions: ['-Dglobal'], globalJavaVmOptions: ['-Dprofile'] },
    )
    expect(result.forgeZipIndex).toBe(true)
    expect(result.vmOptions).toEqual(['-Dprofile', '-Dlocal'])
  })
})

describe('generateLaunchOptionsWithGlobal JVM options merge modes', () => {
  const globalOptions = {
    ...baseOptions,
    globalVmOptions: ['-XX:+UseG1GC'],
    globalJavaVmOptions: ['-Xmx4G'],
  }

  test('merges global and per-Java options when the Java profile merge mode is merge', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance(),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...globalOptions, globalJavaVmOptionsMergeMode: 'merge' },
    )

    expect(options.vmOptions).toEqual(['-XX:+UseG1GC', '-Xmx4G'])
  })

  test.each([
    { vmOptions: undefined, expected: ['-Xmx4G'] },
    { vmOptions: [], expected: [] },
    { vmOptions: ['-XX:+UseZGC'], expected: ['-XX:+UseZGC'] },
  ])('preserves legacy precedence for local options $vmOptions', async ({ vmOptions, expected }) => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ vmOptions }),
      { authority: '' } as UserProfile,
      '1.20.1',
      globalOptions,
    )
    expect(options.vmOptions).toEqual(expected)
  })

  test.each([
    ['mergeGlobalAndJavaProfile', ['-XX:+UseG1GC', '-Xmx4G']],
    ['mergeGlobalAndLocal', ['-XX:+UseG1GC']],
    ['mergeJavaProfileAndLocal', ['-Xmx4G']],
    ['onlyLocal', []],
    ['followJavaProfile', ['-Xmx4G']],
  ] as const)('honors %s even without local options', async (vmOptionsMergeMode, expected) => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ vmOptionsMergeMode }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...globalOptions, globalJavaVmOptionsMergeMode: 'only' },
    )
    expect(options.vmOptions).toEqual(expected)
  })

  test('an explicitly empty Java-only profile excludes global options', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance(),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...globalOptions, globalJavaVmOptions: [], globalJavaVmOptionsMergeMode: 'only' },
    )
    expect(options.vmOptions).toEqual([])
  })

  test('follows the Java profile merge mode when the instance has local options', async () => {
    const followed = await generateLaunchOptionsWithGlobal(
      createInstance({ vmOptions: ['-Dfoo=bar'], vmOptionsMergeMode: 'followJavaProfile' }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...globalOptions, globalJavaVmOptionsMergeMode: 'merge' },
    )

    expect(followed.vmOptions).toEqual(['-XX:+UseG1GC', '-Xmx4G', '-Dfoo=bar'])

    const only = await generateLaunchOptionsWithGlobal(
      createInstance({ vmOptions: ['-Dfoo=bar'], vmOptionsMergeMode: 'followJavaProfile' }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...globalOptions, globalJavaVmOptionsMergeMode: 'only' },
    )

    expect(only.vmOptions).toEqual(['-Xmx4G', '-Dfoo=bar'])
  })

  test('merges global and per-Java options with local options in mergeGlobalAndJavaProfile mode', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ vmOptions: ['-Dfoo=bar'], vmOptionsMergeMode: 'mergeGlobalAndJavaProfile' }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...globalOptions },
    )

    expect(options.vmOptions).toEqual(['-XX:+UseG1GC', '-Xmx4G', '-Dfoo=bar'])
  })

  test('merges global options with local options in mergeGlobalAndLocal mode', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ vmOptions: ['-Dfoo=bar'], vmOptionsMergeMode: 'mergeGlobalAndLocal' }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...globalOptions },
    )

    expect(options.vmOptions).toEqual(['-XX:+UseG1GC', '-Dfoo=bar'])
  })

  test('merges per-Java options with local options in mergeJavaProfileAndLocal mode', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ vmOptions: ['-Dfoo=bar'], vmOptionsMergeMode: 'mergeJavaProfileAndLocal' }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...globalOptions },
    )

    expect(options.vmOptions).toEqual(['-Xmx4G', '-Dfoo=bar'])
  })

  test('uses only local options in onlyLocal mode', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ vmOptions: ['-Dfoo=bar'], vmOptionsMergeMode: 'onlyLocal' }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...globalOptions },
    )

    expect(options.vmOptions).toEqual(['-Dfoo=bar'])
  })

  test('keeps a legacy local override independent of Java profile changes', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ vmOptions: ['-Dfoo=bar'] }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...globalOptions, globalJavaVmOptionsMergeMode: 'merge' },
    )

    expect(options.vmOptions).toEqual(['-Dfoo=bar'])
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

describe('generateLaunchOptionsWithGlobal prepend command source', () => {
  test('marks instance-level prepend commands as instance', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance({ prependCommand: 'gamemoderun' }),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...baseOptions, globalPrependCommand: 'mangohud' },
    )

    expect(options.prependCommand).toBe('gamemoderun')
    expect(options.prependCommandSource).toBe('instance')
  })

  test('marks global prepend commands as settings', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance(),
      { authority: '' } as UserProfile,
      '1.20.1',
      { ...baseOptions, globalPrependCommand: 'mangohud' },
    )

    expect(options.prependCommand).toBe('mangohud')
    expect(options.prependCommandSource).toBe('settings')
  })

  test('marks Java-profile prepend commands as settings', async () => {
    const options = await generateLaunchOptionsWithGlobal(
      createInstance(),
      { authority: '' } as UserProfile,
      '1.20.1',
      {
        ...baseOptions,
        globalPrependCommand: 'mangohud',
        globalJavaPrependCommand: 'prime-run',
      },
    )

    expect(options.prependCommand).toBe('prime-run')
    expect(options.prependCommandSource).toBe('settings')
  })

  test.each(['', '  '])('an explicit blank instance command disables inheritance: %j', async value => {
    const options = await generateLaunchOptionsWithGlobal(createInstance({ prependCommand: value }), { authority: '' } as UserProfile, '1', {
      ...baseOptions, globalJavaPrependCommand: 'profile', globalPrependCommand: 'global',
    })
    expect(options.prependCommand).toBe(value)
    expect(options.prependCommandSource).toBeUndefined()
  })

  test('command-only overrides do not inherit settings provenance; source-only overrides do not relabel a configured command', async () => {
    const generate = (overrides: Partial<LaunchOptions>) => generateLaunchOptionsWithGlobal(createInstance(), { authority: '' } as UserProfile, '1', {
      ...baseOptions, globalPrependCommand: 'global', overrides,
    })
    expect(await generate({ prependCommand: 'one-off' })).toMatchObject({ prependCommand: 'one-off', prependCommandSource: 'instance' })
    expect(await generate({ prependCommandSource: 'instance' })).toMatchObject({ prependCommand: 'global', prependCommandSource: 'settings' })
    expect((await generate({ prependCommand: '' })).prependCommandSource).toBeUndefined()
  })
})
