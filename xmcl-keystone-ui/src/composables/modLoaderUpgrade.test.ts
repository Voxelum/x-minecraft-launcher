import { describe, expect, it } from 'vitest'
import {
  checkLoaderAvailabilityForMinecraft,
  checkLoaderUpgrade,
  mergeRuntimePatch,
  pickTargetFabricOrQuiltVersion,
  pickTargetForgeVersion,
  pickTargetNeoForgeVersion,
  pickTargetOptifineVersion,
} from './modLoaderUpgrade'

import type { RuntimeVersions } from '@xmcl/instance'

function makeRuntime(overrides: Partial<RuntimeVersions> = {}): RuntimeVersions {
  return {
    minecraft: '1.21.1',
    forge: '',
    neoForged: '',
    fabricLoader: '',
    quiltLoader: '',
    optifine: '',
    labyMod: '',
    ...overrides,
  }
}

describe('modLoaderUpgrade', () => {
  it('picks Forge recommended when releaseOnly is true, falling back to latest', () => {
    const versions = [
      { version: '47.3.12', type: 'latest' as const, mcversion: '1.20.1', date: '' },
      { version: '47.3.0', type: 'recommended' as const, mcversion: '1.20.1', date: '' },
    ]
    expect(pickTargetForgeVersion(versions, true)).toBe('47.3.0')
    expect(pickTargetForgeVersion(versions, false)).toBe('47.3.12')

    const noRec = [{ version: '47.3.12', type: 'latest' as const, mcversion: '1.20.1', date: '' }]
    expect(pickTargetForgeVersion(noRec, true)).toBe('47.3.12')
  })

  it('picks NeoForge stable when releaseOnly is true and sorts properly', () => {
    const versions = ['21.1.50-beta', '21.1.40', '21.1.45']
    expect(pickTargetNeoForgeVersion(versions, true)).toBe('21.1.45')
    expect(pickTargetNeoForgeVersion(versions, false)).toBe('21.1.50-beta')
  })

  it('picks Fabric/Quilt stable version only when game version is supported', () => {
    const loaders = [
      { version: '0.16.6-beta.1', stable: false },
      { version: '0.16.5', stable: true },
    ]
    expect(pickTargetFabricOrQuiltVersion(['1.21.1'], loaders, '1.21.1', true)).toBe('0.16.5')
    expect(pickTargetFabricOrQuiltVersion(['1.21.1'], loaders, '1.21.1', false)).toBe('0.16.6-beta.1')
    expect(pickTargetFabricOrQuiltVersion(['1.21.1'], loaders, '1.21.5', true)).toBeUndefined()
  })

  it('picks latest OptiFine version in type_patch format', () => {
    const versions = [
      { mcversion: '1.20.1', type: 'HD_U', patch: 'I5', filename: '' },
      { mcversion: '1.20.1', type: 'HD_U', patch: 'I6', filename: '' },
      { mcversion: '1.21.0', type: 'HD_U', patch: 'J1', filename: '' },
    ]
    expect(pickTargetOptifineVersion(versions, '1.20.1')).toBe('HD_U_I6')
    expect(pickTargetOptifineVersion(versions, '1.21')).toBe('HD_U_J1')
  })

  it('skips loader upgrade when customVersion is set or no loader is installed', async () => {
    const service = {
      getForgeVersions: async () => [],
      getNeoForgedVersions: async () => [],
      getFabricVersions: async () => ({ gameVersions: ['1.21.1'], loaderVersions: [{ version: '0.16.5', stable: true, maven: '', separator: '.', build: 1 }] }),
      getQuiltVersions: async () => ({ gameVersions: [], loaderVersions: [] }),
      getOptifineVersions: async () => [],
    }
    expect(await checkLoaderUpgrade(makeRuntime({ minecraft: '1.21.1', fabricLoader: '0.15.11' }), 'custom-ver', true, service)).toBeUndefined()
    expect(await checkLoaderUpgrade(makeRuntime({ minecraft: '1.21.1' }), '', true, service)).toBeUndefined()

    const plan = await checkLoaderUpgrade(makeRuntime({ minecraft: '1.21.1', fabricLoader: '0.15.11' }), '', true, service)
    expect(plan?.items).toEqual([{ key: 'fabricLoader', name: 'Fabric Loader', from: '0.15.11', to: '0.16.5' }])
    expect(plan?.runtime).toEqual({ minecraft: '1.21.1', fabricLoader: '0.16.5' })

    // Never downgrade
    const noDowngrade = await checkLoaderUpgrade(makeRuntime({ minecraft: '1.21.1', fabricLoader: '0.16.9' }), '', true, service)
    expect(noDowngrade).toBeUndefined()

    // Legacy 1.20.1 NeoForge prefix (1.20.1-47.1.84 vs 47.1.84) should not false-trigger upgrade
    const neoService = {
      ...service,
      getNeoForgedVersions: async () => ['47.1.84', '47.1.83'],
    }
    const sameLegacyNeo = await checkLoaderUpgrade(
      makeRuntime({ minecraft: '1.20.1', neoForged: '1.20.1-47.1.84' }),
      '',
      true,
      neoService,
    )
    expect(sameLegacyNeo).toBeUndefined()
  })

  it('shallow merges runtime patch without clearing coexisting fields', () => {
    const merged = mergeRuntimePatch(
      makeRuntime({ minecraft: '1.20.1', forge: '47.2.0', optifine: 'HD_U_I5' }),
      { minecraft: '1.20.1', forge: '47.3.0' },
    )
    expect(merged).toEqual(makeRuntime({
      minecraft: '1.20.1',
      forge: '47.3.0',
      optifine: 'HD_U_I5',
    }))
  })

  it('checks loader availability for target Minecraft version', async () => {
    const service = {
      getForgeVersions: async () => [],
      getNeoForgedVersions: async () => [],
      getFabricVersions: async () => ({ gameVersions: ['1.21.5'], loaderVersions: [{ version: '0.16.10', stable: true, maven: '', separator: '.', build: 1 }] }),
      getQuiltVersions: async () => ({ gameVersions: [], loaderVersions: [] }),
      getOptifineVersions: async () => [],
    }
    const res = await checkLoaderAvailabilityForMinecraft(
      makeRuntime({ minecraft: '1.21.1', fabricLoader: '0.16.5', optifine: 'HD_U_J1' }),
      '1.21.5',
      true,
      service,
    )
    expect(res).toEqual(expect.arrayContaining([
      { key: 'fabricLoader', name: 'Fabric Loader', available: true, latestVersion: '0.16.10' },
      { key: 'optifine', name: 'OptiFine', available: false, latestVersion: undefined },
    ]))
  })
})
