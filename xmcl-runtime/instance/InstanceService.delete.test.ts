import { InstanceSchema } from '@xmcl/instance'
import { InstanceState } from '@xmcl/runtime-api'
import { ensureDir, mkdtemp, pathExists, rm, writeFile } from 'fs-extra'
import { rm as cleanup } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
vi.mock('fs-extra', async (importOriginal) => {
  const { default: actual } = await importOriginal<{ default: typeof import('fs-extra') }>()
  return { ...actual, default: actual, rm: vi.fn(actual.rm) }
})
// The deletion guard resolves LaunchService lazily; stub the module so the
// test never pulls the whole launch graph (its .vbs asset and user stack do
// not load under this file's partial ~/app mock). The registry stub below
// ignores the token, so an empty class is a valid stand-in.
vi.mock('~/launch/LaunchService', () => ({ LaunchService: class {} }))

const { InstanceService } = await import('./InstanceService')

describe('InstanceService deletion', () => {
  const roots: string[] = []
  afterEach(async () => {
    vi.restoreAllMocks()
    await Promise.all(roots.splice(0).map(path => cleanup(path, { recursive: true, force: true })))
  })

  async function fixture() {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-delete-instance-'))
    roots.push(root)
    const path = join(root, 'instances', 'test')
    await ensureDir(path)
    await writeFile(join(path, 'instance.json'), '{}')
    const state = new InstanceState()
    state.instanceAdd({ ...InstanceSchema.parse({ name: 'Test' }), path })
    const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const app = {
      registry: { get: async () => ({ getGameProcesses: async () => [] }) },
      appDataPath: root,
      minecraftDataPath: root,
      getLogger: () => logger,
      controller: { broadcast: vi.fn() },
      // No trash handler in the fixture: deletions go straight to `remove`.
      deletePathToTrashOrRemove: async (_path: string, remove: () => Promise<void>) => {
        await remove()
      },
    } as any
    app.mutex = new MutexManager(app)
    const service = new InstanceService(
      app, { registerStatic: () => state } as any, {} as any,
      (...paths) => join(root, ...paths), {} as any, {} as any,
    )
    vi.spyOn(service, 'initialize').mockResolvedValue(undefined)
    return { path, state, service, logger, app, root }
  }

  it.each(['registry', 'second check', 'EPERM', 'ENOENT', 'rename'])('keeps the instance on %s failure', async (failure) => {
    const f = await fixture()
    const error = Object.assign(new Error(failure), { code: failure })
    if (failure === 'registry') {
      f.app.registry.get = vi.fn().mockRejectedValue(error)
    } else if (failure === 'second check') {
      const getGameProcesses = vi.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(error)
      f.app.registry.get = async () => ({ getGameProcesses })
    } else if (failure === 'rename') {
      await writeFile(join(f.root, 'instances', '.test'), 'occupied')
    } else {
      f.app.deletePathToTrashOrRemove = vi.fn().mockRejectedValue(error)
    }
    await expect(f.service.deleteInstance(f.path, failure !== 'rename')).rejects.toThrow()
    expect(await pathExists(join(f.path, 'instance.json'))).toBe(true)
    expect(f.state.instances.map(i => i.path)).toContain(f.path)
  })

  it('refuses to delete an instance whose game process is still running', async () => {
    const f = await fixture()
    f.app.registry = {
      get: async () => ({
        getGameProcesses: async () => [{ pid: 123, side: 'game', options: { gameDirectory: f.path } }],
      }),
    } as any
    await expect(f.service.deleteInstance(f.path)).rejects.toThrow(/still running/)
    expect(await pathExists(f.path)).toBe(true)
  })

  it('deletes when the only running process belongs to another instance', async () => {
    const f = await fixture()
    f.app.registry = {
      get: async () => ({
        getGameProcesses: async () => [{ pid: 123, side: 'game', options: { gameDirectory: join(f.root, 'other') } }],
      }),
    } as any
    await f.service.deleteInstance(f.path)
    expect(await pathExists(f.path)).toBe(false)
  })

  it('rescues saves into the shared pool when the deletion goes through trash', async () => {
    const f = await fixture()
    await ensureDir(join(f.path, 'saves', 'WorldA'))
    await writeFile(join(f.path, 'saves', 'WorldA', 'level.dat'), 'x')
    const trashDir = join(f.root, 'trash')
    f.app.deletePathToTrashOrRemove = async (path: string, remove: () => Promise<void>) => {
      try {
        const { rename } = await import('fs-extra')
        await ensureDir(trashDir)
        await rename(path, join(trashDir, 'test'))
      } catch {
        await remove()
      }
    }

    await f.service.deleteInstance(f.path)

    // The requested rescue applies before the folder goes through the trash,
    // so the worlds land in the shared pool instead of inside the trashed copy.
    expect(await pathExists(join(f.root, 'saves', 'WorldA', 'level.dat'))).toBe(true)
    expect(await pathExists(join(trashDir, 'test', 'saves', 'WorldA'))).toBe(false)
  })

  it('lets the saves travel with the folder through the trash when the user chose that', async () => {
    const f = await fixture()
    await ensureDir(join(f.path, 'saves', 'WorldA'))
    await writeFile(join(f.path, 'saves', 'WorldA', 'level.dat'), 'x')
    const trashDir = join(f.root, 'trash')
    f.app.deletePathToTrashOrRemove = async (path: string, remove: () => Promise<void>) => {
      try {
        const { rename } = await import('fs-extra')
        await ensureDir(trashDir)
        await rename(path, join(trashDir, 'test'))
      } catch {
        await remove()
      }
    }

    await f.service.deleteInstance(f.path, true, 'delete')

    expect(await pathExists(join(trashDir, 'test', 'saves', 'WorldA', 'level.dat'))).toBe(true)
    expect(await pathExists(join(f.root, 'saves', 'WorldA'))).toBe(false)
  })

  it('rescues saves into the shared pool when the deletion is permanent', async () => {
    const f = await fixture()
    await ensureDir(join(f.path, 'saves', 'WorldA'))
    await writeFile(join(f.path, 'saves', 'WorldA', 'level.dat'), 'x')

    await f.service.deleteInstance(f.path)

    expect(await pathExists(join(f.root, 'saves', 'WorldA', 'level.dat'))).toBe(true)
    expect(await pathExists(f.path)).toBe(false)
  })

  it('deletes the saves with the instance when the user chose that', async () => {
    const f = await fixture()
    await ensureDir(join(f.path, 'saves', 'WorldA'))
    await writeFile(join(f.path, 'saves', 'WorldA', 'level.dat'), 'x')

    await f.service.deleteInstance(f.path, true, 'delete')

    expect(await pathExists(join(f.root, 'saves', 'WorldA'))).toBe(false)
    expect(await pathExists(f.path)).toBe(false)
  })

  it.each(['EBUSY', 'EACCES', 'EIO'])('propagates %s and preserves the instance for retry', async (code) => {
    const f = await fixture()
    const error = Object.assign(new Error('cannot remove files'), { code, errno: -1 })
    vi.mocked(rm).mockRejectedValueOnce(error)
    await expect(f.service.deleteInstance(f.path)).rejects.toBe(error)
    expect(error.name).toBe('InstanceDeleteError')
    expect(f.state.all[f.path]).toBeDefined()
    expect(await pathExists(f.path)).toBe(true)

    await f.service.deleteInstance(f.path)
    expect(f.state.all[f.path]).toBeUndefined()
    expect(await pathExists(f.path)).toBe(false)
  })

  it.each(['ENOENT', 'EPERM'])('keeps the entry when rm reports %s but the root remains', async (code) => {
    const f = await fixture()
    vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error('remove failed'), { code, errno: -1 }))
    await expect(f.service.deleteInstance(f.path)).rejects.toThrow('remove failed')
    expect(f.state.all[f.path]).toBeDefined()
  })

  it('forgets an already missing managed directory', async () => {
    const f = await fixture()
    await cleanup(f.path, { recursive: true })
    await f.service.deleteInstance(f.path)
    expect(f.state.all[f.path]).toBeUndefined()
  })

  it('waits for removal handlers before deleting files and state', async () => {
    const f = await fixture()
    const writer = Promise.withResolvers<void>()
    const entered = Promise.withResolvers<void>()
    f.service.registerRemoveHandler(f.path, () => {
      entered.resolve()
      return writer.promise
    })
    const deleting = f.service.deleteInstance(f.path)
    try {
      await entered.promise
      expect(await pathExists(f.path)).toBe(true)
      expect(f.state.all[f.path]).toBeDefined()
    } finally {
      writer.resolve()
      await deleting
    }
    expect(await pathExists(f.path)).toBe(false)
    expect(f.state.all[f.path]).toBeUndefined()
  })
})
