import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  buildLeanServerBundleZip,
  createSimpleZip,
  detectClientOnlyModPaths,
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
    expect(plan.skippedClientOnlyMods).toEqual([])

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

  it('filters client-only mods from Modrinth server_side, fabric.mod.json/quilt.mod.json, and curated fallback list', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-client-mods-'))
    try {
      await mkdir(join(dir, 'mods'), { recursive: true })

      // Fabric jar with environment: "client"
      const fabricClientJar = createSimpleZip([
        {
          name: 'fabric.mod.json',
          data: Buffer.from(JSON.stringify({ id: 'my-hud-mod', environment: 'client' }), 'utf8'),
        },
      ])
      await writeFile(join(dir, 'mods/my-hud-mod-1.0.jar'), fabricClientJar)

      // Quilt jar with minecraft.environment: "client"
      const quiltClientJar = createSimpleZip([
        {
          name: 'quilt.mod.json',
          data: Buffer.from(
            JSON.stringify({
              quilt_loader: { id: 'quilt-client-thing' },
              minecraft: { environment: 'client' },
            }),
            'utf8',
          ),
        },
      ])
      await writeFile(join(dir, 'mods/quilt-client-thing.jar'), quiltClientJar)

      // Both-sides jar (should NOT be skipped)
      const serverModJar = createSimpleZip([
        {
          name: 'fabric.mod.json',
          data: Buffer.from(JSON.stringify({ id: 'lithium', environment: '*' }), 'utf8'),
        },
      ])
      await writeFile(join(dir, 'mods/lithium-0.12.jar'), serverModJar)

      const files = [
        { path: 'mods/my-hud-mod-1.0.jar', hashes: { sha1: '1'.repeat(40) } },
        { path: 'mods/quilt-client-thing.jar', hashes: { sha1: '2'.repeat(40) } },
        {
          path: 'mods/sodium-fabric-0.5.11.jar',
          hashes: { sha1: '3'.repeat(40) },
          modrinth: { projectId: 'AANobbMI', versionId: 'v1' },
          downloads: ['https://cdn.modrinth.com/data/AANobbMI/versions/v1/sodium.jar'],
        },
        {
          path: 'mods/unknown-client-mod.jar',
          hashes: { sha1: '4'.repeat(40) },
          modrinth: { projectId: 'CLNT1234', versionId: 'v2' },
          downloads: ['https://cdn.modrinth.com/data/CLNT1234/versions/v2/unknown.jar'],
        },
        {
          path: 'mods/lithium-0.12.jar',
          hashes: { sha1: '5'.repeat(40) },
          modrinth: { projectId: 'gvQqBUqZ', versionId: 'v3' },
          downloads: ['https://cdn.modrinth.com/data/gvQqBUqZ/versions/v3/lithium.jar'],
        },
        {
          // appleskin has optional server sync -> must NOT be skipped by fallback list
          path: 'mods/appleskin-fabric-2.5.1.jar',
          hashes: { sha1: '6'.repeat(40) },
          modrinth: { projectId: 'EsAfCjCV', versionId: 'v4' },
          downloads: ['https://cdn.modrinth.com/data/EsAfCjCV/versions/v4/appleskin.jar'],
        },
      ]

      const clientOnlyModPaths = await detectClientOnlyModPaths(dir, files)
      expect(clientOnlyModPaths.has('mods/my-hud-mod-1.0.jar')).toBe(true)
      expect(clientOnlyModPaths.has('mods/quilt-client-thing.jar')).toBe(true)
      expect(clientOnlyModPaths.has('mods/lithium-0.12.jar')).toBe(false)

      const plan = planLeanServerBundle({ minecraft: '1.21.1', fabricLoader: '0.16.10' }, files, {
        clientOnlyModPaths,
        clientOnlyModrinthProjectIds: new Set(['CLNT1234']),
      })

      expect(plan.skippedClientOnlyMods).toEqual([
        'my-hud-mod-1.0.jar',
        'quilt-client-thing.jar',
        'sodium-fabric-0.5.11.jar',
        'unknown-client-mod.jar',
      ])
      expect(plan.remoteMods.map((m) => m.path)).toEqual([
        'mods/lithium-0.12.jar',
        'mods/appleskin-fabric-2.5.1.jar',
      ])
      expect(plan.bundledMods).toHaveLength(0)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('detects NeoForge, Quilt, Forge, Fabric, and Vanilla loaders', () => {
    expect(resolveInstanceLoaderSpec({ minecraft: '1.21.1', neoForged: '21.1.115' })).toEqual({
      minecraftVersion: '1.21.1',
      loaderKind: 'neoforge',
      loaderVersion: '21.1.115',
    })
    expect(resolveInstanceLoaderSpec({ minecraft: '1.20.1', quiltLoader: '0.26.4' })).toEqual({
      minecraftVersion: '1.20.1',
      loaderKind: 'quilt',
      loaderVersion: '0.26.4',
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

  it('respects explicit selectedModPaths from local instance.serverConfig.mods', () => {
    const plan = planLeanServerBundle(
      { minecraft: '1.21.1', fabricLoader: '0.16.10' },
      [
        {
          path: 'mods/lithium.jar',
          hashes: { sha1: '1'.repeat(40) },
          modrinth: { projectId: 'gvQqBUqZ', versionId: 'v1' },
          downloads: ['https://cdn.modrinth.com/data/gvQqBUqZ/versions/v1/lithium.jar'],
        },
        {
          path: 'mods/custom-conflict.jar',
          hashes: { sha1: '2'.repeat(40) },
        },
        {
          path: 'config/lithium.properties',
          hashes: { sha1: '3'.repeat(40) },
        },
      ],
      {
        selectedModPaths: ['C:\\Games\\instances\\smp\\mods\\lithium.jar'],
      },
    )

    expect(plan.remoteMods.map((m) => m.path)).toEqual(['mods/lithium.jar'])
    expect(plan.bundledMods).toEqual([])
    expect(plan.bundledConfigs.map((c) => c.path)).toEqual(['config/lithium.properties'])
  })
})
