import { mkdtemp, readJson, realpath, rm, writeJson } from 'fs-extra'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, expect, test, vi } from 'vitest'
import { ServiceStateManager } from '~/service'

vi.mock('~/app', () => ({ Inject: () => () => {}, LauncherAppKey: Symbol('app'), kGameDataPath: Symbol('game') }))
vi.mock('~/infra', () => ({ ImageStorage: class {}, Tasks: class {}, kTasks: Symbol('tasks') }))
const { InstanceService } = await import('./InstanceService')
const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'xmcl-create-collision-')))
  roots.push(root)
  await writeJson(join(root, 'instances.json'), { selectedInstance: '', instances: [], groups: [] })
  const disposers: Array<() => Promise<void> | void> = []
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const app = {
    appDataPath: root, minecraftDataPath: root,
    getLogger: () => logger,
    registryDisposer: (fn: () => Promise<void> | void) => disposers.push(fn),
    controller: { handle: vi.fn(), broadcast: vi.fn() },
  } as any
  const manager = new ServiceStateManager(app)
  const service = new InstanceService(app, manager, { getLatestRelease: () => '1.21' } as any,
    (...paths) => join(root, ...paths), {} as any, {} as any)
  await service.initialize()
  return { root, service, dispose: async () => { for (const fn of disposers.reverse()) await fn() } }
}

test('server instance created over an existing name gets a suffixed folder and a matching display name', async () => {
  const f = await fixture()
  const first = await f.service.createInstance({ name: 'Dup', instanceType: 'serverInstance' })
  expect(first).toBe(join(f.root, 'server_instances', 'Dup'))
  expect((await readJson(join(first, 'instance.json'))).name).toBe('Dup')

  const second = await f.service.createInstance({ name: 'Dup', instanceType: 'serverInstance' })
  expect(second).toBe(join(f.root, 'server_instances', 'Dup (2)'))
  expect((await readJson(join(second, 'instance.json'))).name).toBe('Dup (2)')

  const third = await f.service.createInstance({ name: 'Dup', instanceType: 'serverInstance' })
  expect(third).toBe(join(f.root, 'server_instances', 'Dup (3)'))
  expect((await readJson(join(third, 'instance.json'))).name).toBe('Dup (3)')
  await f.dispose()
})

test('client instance collision also syncs the display name with the folder', async () => {
  const f = await fixture()
  const first = await f.service.createInstance({ name: 'Cli' })
  expect(first).toBe(join(f.root, 'instances', 'Cli'))
  const second = await f.service.createInstance({ name: 'Cli' })
  expect(second).toBe(join(f.root, 'instances', 'Cli (2)'))
  expect((await readJson(join(second, 'instance.json'))).name).toBe('Cli (2)')
  await f.dispose()
})

test('a non-colliding name keeps its display name even when the folder is sanitized', async () => {
  const f = await fixture()
  // No collision: the display name must stay untouched.
  const path = await f.service.createInstance({ name: 'Plain Server', instanceType: 'serverInstance' })
  expect((await readJson(join(path, 'instance.json'))).name).toBe('Plain Server')
  await f.dispose()
})
