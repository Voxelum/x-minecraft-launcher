import { describe, expect, it, vi } from 'vitest'
import { createCurseforgeHandler } from './curseforgeHandler'

vi.mock('~/app', () => ({ LauncherApp: class {} }))
vi.mock('~/resource', () => ({ kResourceWorker: Symbol('kResourceWorker') }))

function createFile(id: number, modId: number, fileName: string, downloadUrl: string | null) {
  return {
    id,
    modId,
    fileName,
    downloadUrl,
    fileLength: 100,
    hashes: [{ value: `sha1-${id}`, algo: 1 }],
    modules: [{ name: 'META-INF', fingerprint: 1 }],
  }
}

function createHandler(files: any[], mods: any[]) {
  const client = {
    getFiles: vi.fn(async () => files),
    getMods: vi.fn(async () => mods),
  }
  const app = {
    registry: {
      getOrCreate: vi.fn(async () => client),
    },
  }
  return createCurseforgeHandler(app as any)
}

describe('curseforge modpack handler manual files', () => {
  const manifest = {
    manifestType: 'minecraftModpack',
    manifestVersion: 1,
    name: 'pack',
    version: '1.0.0',
    author: 'me',
    overrides: 'overrides',
    minecraft: { version: '1.20.1', modLoaders: [] },
    files: [
      { projectID: 1, fileID: 11, required: true },
      { projectID: 2, fileID: 22, required: true },
      { projectID: 3, fileID: 33, required: true },
    ],
  } as any

  it('keeps distributable files for download and reports blocked files as missing', async () => {
    const handler = createHandler(
      [
        createFile(11, 1, 'allowed.jar', 'https://edge.forgecdn.net/files/0/11/allowed.jar'),
        createFile(22, 2, 'blocked.jar', null),
        createFile(33, 3, 'unknown.jar', null),
      ],
      [
        { id: 1, name: 'Allowed', allowModDistribution: true, primaryCategoryId: 6, links: { websiteUrl: 'https://example.com/1' } },
        { id: 2, name: 'Blocked', allowModDistribution: false, primaryCategoryId: 6, links: { websiteUrl: 'https://example.com/2' } },
        { id: 3, name: 'Unknown', allowModDistribution: null, primaryCategoryId: 6, links: { websiteUrl: 'https://example.com/3' } },
      ],
    )

    const infos = await handler.resolveInstanceFiles(manifest)
    expect(infos.map(f => f.path)).toEqual(['mods/allowed.jar', 'mods/unknown.jar'])
    expect(infos.every(f => (f.downloads?.length ?? 0) > 0)).toBe(true)

    expect(handler.resolveMissingFiles!(manifest)).toEqual([
      {
        path: 'mods/blocked.jar',
        fileName: 'blocked.jar',
        projectId: 2,
        fileId: 22,
        projectName: 'Blocked',
        projectUrl: 'https://example.com/2',
      },
    ])
  })

  it('reports no missing files when every file is distributable', async () => {
    const handler = createHandler(
      [createFile(11, 1, 'allowed.jar', 'https://edge.forgecdn.net/files/0/11/allowed.jar')],
      [{ id: 1, name: 'Allowed', allowModDistribution: true, primaryCategoryId: 6, links: {} }],
    )
    const single = { ...manifest, files: [{ projectID: 1, fileID: 11, required: true }] }
    await handler.resolveInstanceFiles(single)
    expect(handler.resolveMissingFiles!(single)).toEqual([])
  })
})
