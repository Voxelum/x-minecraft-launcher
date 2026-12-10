import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  buildLeanServerBundleZip,
  planLeanServerBundle,
  resolveInstanceLoaderSpec,
} from './leanBundle'

describe('dedicatedRental leanBundle', () => {
  it('splits official Modrinth/CurseForge mods (remote download) from local/opt-out mods & configs (bundled)', async () => {
    const plan = planLeanServerBundle(
      { minecraft: '1.20.1', fabricLoader: '0.16.10' },
      [
        {
          path: 'mods/fabric-api.jar',
          hashes: { sha1: 'a'.repeat(40), sha256: '1'.repeat(64) },
          modrinth: { projectId: 'P7dR8mSH', versionId: 'yrEIcolH' },
          downloads: ['https://cdn.modrinth.com/data/P7dR8mSH/versions/yrEIcolH/fabric-api.jar'],
        },
        {
          path: 'mods/jei.jar',
          hashes: { sha1: 'b'.repeat(40) },
          curseforge: { projectId: 238222, fileId: 5846810 },
          downloads: ['https://edge.forgecdn.net/files/5846/810/jei.jar'],
        },
        {
          // CurseForge distribution disabled -> no official download URL -> must be bundled!
          path: 'mods/cf-optout.jar',
          hashes: { sha1: 'c'.repeat(40) },
          curseforge: { projectId: 99999, fileId: 12345 },
          downloads: [],
        },
        {
          // Local custom mod -> bundled
          path: 'mods/custom-smp.jar',
          hashes: { sha1: 'd'.repeat(40) },
        },
        {
          path: 'config/lithium.properties',
          hashes: { sha1: 'e'.repeat(40) },
        },
        {
          // Client-only paths must be ignored
          path: 'shaderpacks/complementary.zip',
          hashes: { sha1: 'f'.repeat(40) },
        },
        {
          path: 'saves/world/level.dat',
          hashes: { sha1: '0'.repeat(40) },
        },
      ],
    )

    expect(plan.loaderKind).toBe('fabric')
    expect(plan.loaderVersion).toBe('0.16.10')
    expect(plan.remoteMods).toHaveLength(2)
    expect(plan.remoteMods.map((m) => m.provider)).toEqual(['modrinth', 'curseforge'])
    expect(plan.bundledMods.map((m) => m.path)).toEqual([
      'mods/cf-optout.jar',
      'mods/custom-smp.jar',
    ])
    expect(plan.bundledConfigs.map((c) => c.path)).toEqual(['config/lithium.properties'])

    const dir = await mkdtemp(join(tmpdir(), 'xmcl-lean-bundle-'))
    try {
      await mkdir(join(dir, 'mods'), { recursive: true })
      await mkdir(join(dir, 'config'), { recursive: true })
      await writeFile(join(dir, 'mods/cf-optout.jar'), 'optout-bytes')
      await writeFile(join(dir, 'mods/custom-smp.jar'), 'custom-bytes')
      await writeFile(join(dir, 'config/lithium.properties'), 'mixin.world=true\n')

      const built = await buildLeanServerBundleZip(dir, plan)
      expect(built.entryCount).toBe(3)
      expect(built.sizeBytes).toBeGreaterThan(50)
      expect(built.sha256).toMatch(/^[a-f0-9]{64}$/)
      // Verify ZIP magic header PK\x03\x04
      expect(built.zipBytes.subarray(0, 4).toString('hex')).toBe('504b0304')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('detects NeoForge, Forge, Fabric, and Vanilla loaders', () => {
    expect(resolveInstanceLoaderSpec({ minecraft: '1.21.1', neoForged: '21.1.115' })).toEqual({
      minecraftVersion: '1.21.1',
      loaderKind: 'neoforge',
      loaderVersion: '21.1.115',
    })
    expect(resolveInstanceLoaderSpec({ minecraft: '1.20.1', forge: '47.3.0' })).toEqual({
      minecraftVersion: '1.20.1',
      loaderKind: 'forge',
      loaderVersion: '47.3.0',
    })
    expect(resolveInstanceLoaderSpec({ minecraft: '1.20.1' })).toEqual({
      minecraftVersion: '1.20.1',
      loaderKind: 'vanilla',
    })
  })
})
