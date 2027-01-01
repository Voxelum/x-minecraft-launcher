import { InstanceSchema } from '@xmcl/instance'
import { InstanceState } from '@xmcl/runtime-api'
import { ensureDir, mkdtemp, writeFile } from 'fs-extra'
import { rm as cleanup } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MutexManager from '~/app/MutexManager'

vi.mock('~/app', () => ({
  Inject: () => () => {},
  LauncherAppKey: Symbol('LauncherAppKey'),
  kGameDataPath: Symbol('kGameDataPath'),
  PathResolver: class {},
}))
vi.mock('~/infra', () => ({
  ImageStorage: class {},
  Tasks: class {},
  kTasks: Symbol('kTasks'),
}))

vi.mock('~/launch/LaunchService', () => ({ LaunchService: class {} }))

const { InstanceService } = await import('./InstanceService')

describe('InstanceService linked directories', () => {
  const roots: string[] = []

  afterEach(async () => {
    vi.restoreAllMocks()
    await Promise.all(roots.splice(0).map(p => cleanup(p, { recursive: true, force: true })))
  })

  async function fixture() {
    const base = await mkdtemp(join(tmpdir(), 'xmcl-linked-service-'))
    roots.push(base)
    const managedRoot = join(base, 'managed')
    const managedInstances = join(managedRoot, 'instances')
    await ensureDir(managedInstances)

    const state = new InstanceState()
    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const app = {
      registry: { get: async () => ({ getGameProcesses: async () => [] }) },
      appDataPath: managedRoot,
      minecraftDataPath: managedRoot,
      getLogger: () => logger,
      controller: { broadcast: vi.fn() },
    } as any
    app.mutex = new MutexManager(app)

    const service = new InstanceService(
      app,
      { registerStatic: () => state } as any,
      { getLatestRelease: () => '1.21.1' } as any,
      (...paths) => join(managedRoot, ...paths),
      {} as any,
      {} as any,
    )
    vi.spyOn(service, 'initialize').mockResolvedValue(undefined)
    return { base, managedRoot, managedInstances, state, service }
  }

  it('rejects linking the managed directory, its parent, or overlapping linked directories', async () => {
    const f = await fixture()
    await expect(f.service.addLinkedDirectory({ path: f.managedRoot })).rejects.toMatchObject({
      name: 'LinkedDirectoryManagedError',
    })
    await expect(f.service.addLinkedDirectory({ path: f.base })).rejects.toMatchObject({
      name: 'LinkedDirectoryManagedError',
    })

    const externalParent = join(f.base, 'external')
    const externalChild = join(externalParent, 'sub')
    await ensureDir(externalChild)

    await f.service.addLinkedDirectory({ path: externalParent })
    await expect(f.service.addLinkedDirectory({ path: externalChild })).rejects.toMatchObject({
      name: 'LinkedDirectoryOverlapError',
    })
  })

  it('detects duplicate conflicts across multiple linked directories and resolves them', async () => {
    const f = await fixture()
    const primaryPath = resolve(join(f.managedInstances, 'PackA'))
    await ensureDir(primaryPath)
    await writeFile(join(primaryPath, 'instance.json'), JSON.stringify({ name: 'PackA', runtime: { minecraft: '1.21.1' } }))
    f.state.instanceAdd({ ...InstanceSchema.parse({ name: 'PackA', runtime: { minecraft: '1.21.1' } }), path: primaryPath })

    const extA = join(f.base, 'extA')
    const extAPack = join(extA, 'PackA')
    await ensureDir(join(extAPack, 'mods'))
    const extAUnique = join(extA, 'UniqueA')
    await ensureDir(join(extAUnique, 'mods'))

    const added = await f.service.addLinkedDirectory({ path: extA, name: 'External A' })
    expect(added.discoveredCount).toBe(1)
    expect(added.conflicts).toHaveLength(1)
    expect(added.conflicts[0].name).toBe('PackA')
    expect(added.conflicts[0].candidates.map(c => c.path)).toEqual([primaryPath, resolve(extAPack)])

    // Keep both
    await f.service.resolveLinkedDirectoryConflicts([
      { keepPaths: [primaryPath, resolve(extAPack)], hidePaths: [] },
    ])
    expect(f.state.all[primaryPath]).toBeDefined()
    expect(f.state.all[resolve(extAPack)]).toBeDefined()
    expect(f.state.all[resolve(extAUnique)]).toBeDefined()
    expect(JSON.parse(f.service.prepareRestoreInstances([]).toString()).instances).toEqual(['PackA'])

    // Deleting a linked instance excludes it so rescan does not bring it back
    await f.service.deleteInstance(resolve(extAUnique))
    expect(f.state.all[resolve(extAUnique)]).toBeUndefined()

    const rescan = await f.service.scanAllLinkedDirectories()
    expect(rescan.conflicts).toHaveLength(0)
    expect(f.state.all[resolve(extAUnique)]).toBeUndefined()
  })

  it('detects conflicts between two linked directories during scanAllLinkedDirectories without race', async () => {
    const f = await fixture()
    const dir1 = join(f.base, 'dir1')
    const dir2 = join(f.base, 'dir2')
    await ensureDir(dir1)
    await ensureDir(dir2)

    await f.service.addLinkedDirectory({ path: dir1, name: 'Dir 1' })
    await f.service.addLinkedDirectory({ path: dir2, name: 'Dir 2' })

    // Now create identically named instances in both linked directories
    await ensureDir(join(dir1, 'SharedName', 'mods'))
    await ensureDir(join(dir2, 'SharedName', 'mods'))

    const scanResult = await f.service.scanAllLinkedDirectories()
    expect(scanResult.conflicts).toHaveLength(1)
    expect(scanResult.conflicts[0].name).toBe('SharedName')
  })
})
