import { describe, expect, it } from 'vitest'
import { selectModsWithoutUpgrade } from './modUpgrade'
import { checkCompatibilityForRuntime } from './modUpgradeCompatibility'

describe('checkCompatibilityForRuntime', () => {
  it('classifies compatible, upgradable, incompatible, and unknown items accurately', async () => {
    const modrinth = {
      getLatestVersionsFromHashes: async () => ({
        hash1: {
          id: 'ver-same',
          project_id: 'proj-compat',
          version_number: '1.0.0',
          version_type: 'release',
        } as any,
        hash2: {
          id: 'ver-new',
          project_id: 'proj-upgrade',
          version_number: '2.0.0',
          version_type: 'release',
        } as any,
      }),
      getProjectVersions: async () => [],
    }
    const curseforge = {
      getModFiles: async () => ({ data: [] }) as any,
    }

    const result = await checkCompatibilityForRuntime({
      files: [
        {
          path: '/mods/compat.jar',
          fileName: 'compat.jar',
          name: 'Compat Mod',
          hash: 'hash1',
          enabled: true,
          version: '1.0.0',
          modrinth: { projectId: 'proj-compat', versionId: 'ver-same' },
        },
        {
          path: '/mods/upgrade.jar',
          fileName: 'upgrade.jar',
          name: 'Upgrade Mod',
          hash: 'hash2',
          enabled: true,
          version: '1.0.0',
          modrinth: { projectId: 'proj-upgrade', versionId: 'ver-old' },
        },
        {
          path: '/mods/incompat.jar',
          fileName: 'incompat.jar',
          name: 'Incompat Mod',
          hash: 'hash3',
          enabled: true,
          modrinth: { projectId: 'proj-incompat', versionId: 'ver-x' },
        },
        {
          path: '/mods/local.jar',
          fileName: 'local.jar',
          name: 'Local Mod',
          enabled: true,
        },
        {
          path: '/mods/disabled.jar.disabled',
          fileName: 'disabled.jar.disabled',
          name: 'Disabled Mod',
          enabled: false,
        },
      ],
      targetRuntime: {
        minecraft: '1.21.5',
        forge: '',
        neoForged: '',
        fabricLoader: '0.16.10',
        quiltLoader: '',
        optifine: '',
        labyMod: '',
      },
      contentType: 'mods',
      policy: 'modrinth',
      releaseOnly: true,
      includeDisabled: false,
      deps: { modrinth, curseforge },
    })

    expect(result.map(r => [r.name, r.status])).toEqual([
      ['Compat Mod', 'compatible'],
      ['Upgrade Mod', 'upgradable'],
      ['Incompat Mod', 'incompatible'],
      ['Local Mod', 'unknown'],
    ])
    expect(result[1].targetVersion).toBe('2.0.0')
  })

  it('excludes version-locked mods from selectModsWithoutUpgrade', () => {
    const mods = [
      { path: '/mods/upgradable.jar', enabled: true, modrinth: { projectId: 'p1' } },
      { path: '/mods/locked.jar', enabled: true, modrinth: { projectId: 'p2' } },
      { path: '/mods/unlocked-no-plan.jar', enabled: true, curseforge: { projectId: 123 } },
      { path: '/mods/disabled.jar.disabled', enabled: false },
    ]
    const planned = new Set(['/mods/upgradable.jar'])
    const locked = new Set(['modrinth:p2'])
    expect(selectModsWithoutUpgrade(mods, planned, locked)).toEqual(['/mods/unlocked-no-plan.jar'])
  })
})
