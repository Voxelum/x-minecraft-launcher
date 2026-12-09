import { describe, expect, it, vi } from 'vitest'
import {
  extractSharedProfileMods,
  parseSharedProfilePayload,
  resolveSharedProfileMods,
  sanitizeRuntimeForSharedProfile,
} from './utils/sharedProfile'

describe('SharedProfileService helpers', () => {
  it('extracts only enabled downloadable Modrinth/CurseForge mods and reports local-only mods', () => {
    const result = extractSharedProfileMods([
      {
        path: 'mods/sodium-fabric-0.5.8.jar',
        hashes: { sha1: 'aaa' },
        modrinth: { projectId: 'AANobbMI', versionId: '4GyFXV12' },
      },
      {
        path: 'mods/sodium-duplicate.jar',
        hashes: { sha1: 'aaa' },
        modrinth: { projectId: 'AANobbMI', versionId: '4GyFXV12' },
      },
      {
        path: 'mods/jei-1.20.1.jar',
        hashes: { sha1: 'bbb' },
        curseforge: { projectId: 238222, fileId: 5123456 },
      },
      {
        path: 'mods/custom-private.jar',
        hashes: { sha1: 'ccc' },
      },
      {
        path: 'mods/disabled-mod.jar.disabled',
        hashes: { sha1: 'ddd' },
        modrinth: { projectId: '12345678', versionId: '87654321' },
      },
      {
        path: 'config/sodium-options.json',
        hashes: { sha1: 'eee' },
      },
      {
        path: 'mods/subfolder/nested.jar',
        hashes: { sha1: 'fff' },
      },
    ])

    expect(result.mods).toEqual([
      { modrinth: { projectId: 'AANobbMI', versionId: '4GyFXV12' } },
      { curseforge: { projectId: 238222, fileId: 5123456 } },
    ])
    expect(result.skippedMods).toEqual(['custom-private.jar'])
  })

  it('sanitizes runtime to non-empty fields only', () => {
    expect(
      sanitizeRuntimeForSharedProfile({
        minecraft: '1.20.1',
        fabricLoader: '0.16.9',
        forge: '',
        neoForged: '',
        quiltLoader: '',
        optifine: '',
        labyMod: '',
      }),
    ).toEqual({
      minecraft: '1.20.1',
      fabricLoader: '0.16.9',
    })
  })

  it('resolves Modrinth and CurseForge mod entries to downloadable InstanceFile entries', async () => {
    const modrinthClient = {
      getProjectVersionsById: vi.fn(async () => [
        {
          id: '4GyFXV12',
          project_id: 'AANobbMI',
          files: [
            {
              filename: '../evil/sodium-0.5.8.jar',
              primary: true,
              size: 12345,
              url: 'https://cdn.modrinth.com/data/AANobbMI/versions/4GyFXV12/sodium-0.5.8.jar',
              hashes: { sha1: 'mrsha1', sha512: 'mrsha512' },
            },
          ],
        },
      ]),
    } as any

    const curseforgeClient = {
      getFiles: vi.fn(async () => [
        {
          id: 5123456,
          modId: 238222,
          fileName: 'jei-1.20.1.jar',
          fileLength: 67890,
          downloadUrl: 'https://edge.forgecdn.net/files/5123/456/jei-1.20.1.jar',
          hashes: [{ algo: 1, value: 'cfsha1' }],
        },
      ]),
    } as any

    const { files, unresolvedCount } = await resolveSharedProfileMods(
      [
        { modrinth: { projectId: 'AANobbMI', versionId: '4GyFXV12' } },
        { curseforge: { projectId: 238222, fileId: 5123456 } },
        { modrinth: { projectId: 'MISSING1', versionId: 'MISSING2' } },
      ],
      curseforgeClient,
      modrinthClient,
    )

    expect(unresolvedCount).toBe(1)
    expect(files).toHaveLength(2)
    expect(files[0]).toMatchObject({
      path: 'mods/sodium-0.5.8.jar',
      hashes: { sha1: 'mrsha1', sha512: 'mrsha512' },
      size: 12345,
      modrinth: { projectId: 'AANobbMI', versionId: '4GyFXV12' },
    })
    expect(files[1]).toMatchObject({
      path: 'mods/jei-1.20.1.jar',
      hashes: { sha1: 'cfsha1' },
      size: 67890,
      curseforge: { projectId: 238222, fileId: 5123456 },
    })
  })

  it('parses valid shared profile payloads and rejects invalid ones', () => {
    const parsed = parseSharedProfilePayload({
      id: 'aB3x9K2m',
      url: 'https://api.xmcl.app/p/aB3x9K2m',
      name: 'Friends Pack',
      revision: 3,
      runtime: { minecraft: '1.20.1', fabricLoader: '0.16.9' },
      mods: [{ modrinth: { projectId: 'AANobbMI', versionId: '4GyFXV12' } }],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    })
    expect(parsed.id).toBe('aB3x9K2m')
    expect(parsed.revision).toBe(3)
    expect(parsed.mods).toHaveLength(1)

    expect(() => parseSharedProfilePayload({ id: 'x' })).toThrow()
  })
})
