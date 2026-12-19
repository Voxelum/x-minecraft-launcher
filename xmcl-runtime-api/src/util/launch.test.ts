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
