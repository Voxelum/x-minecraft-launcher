import { InstanceState } from '@xmcl/runtime-api'
import { EventEmitter } from 'events'
import { InstanceSchema } from '@xmcl/instance'
import { ensureDir, mkdtemp, pathExists, readFile, readJson, realpath, rm, writeJson } from 'fs-extra'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, expect, test, vi } from 'vitest'
import { ServiceStateManager } from '~/service'
import { getRestoreGate } from '~/infra/restoreGate'

vi.mock('~/app', () => ({ Inject: () => () => {}, LauncherAppKey: Symbol('app'), kGameDataPath: Symbol('game') }))
vi.mock('~/infra', () => ({ ImageStorage: class {}, Tasks: class {}, kTasks: Symbol('tasks') }))
const { InstanceService } = await import('./InstanceService')
const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

async function fixture(setup?: (root: string) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'xmcl-restore-instance-')))
  roots.push(root)
  const original = join(root, 'instances', 'original')
  await ensureDir(original)
  await writeJson(join(original, 'instance.json'), InstanceSchema.parse({ name: 'original' }))
  await writeJson(join(root, 'instances.json'), {
    selectedInstance: 'original', instances: ['original'], groups: [{ id: 'group', name: 'Group', color: '', instances: ['original'] }],
  })
  await setup?.(root)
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
  return { root, original, app, service, manager, dispose: async () => { for (const fn of disposers.reverse()) await fn() } }
}

test('prepares relative launcher metadata without loading, renaming or writing prospective instances', async () => {
  const f = await fixture()
  const incoming = [{ path: join(f.root, 'instances', 'restore-path'), data: InstanceSchema.parse({ name: 'Different display name' }) }]
  const before = await readFile(join(f.root, 'instances.json'), 'utf8')
  const data = JSON.parse(f.service.prepareRestoreInstances(incoming).toString())
  expect(data.selectedInstance).toBe('original')
  expect(data.groups[0].instances).toEqual(['original'])
  expect(data.instances).toEqual(['original', 'restore-path'])
  const sibling = join(f.root, 'instances-not-managed', 'external')
  const external = JSON.parse(f.service.prepareRestoreInstances([{ path: sibling, data: incoming[0].data }]).toString())
  expect(external.instances).toEqual(['original', sibling])
  expect(f.service.state.instances).toHaveLength(1)
  expect(await pathExists(incoming[0].path)).toBe(false)
  expect(await readFile(join(f.root, 'instances.json'), 'utf8')).toBe(before)
  await f.dispose()
})

test('creates standalone server instances separately and persists their relative location', async () => {
  const f = await fixture()
  const path = await f.service.createInstance({ name: 'Dedicated', instanceType: 'serverInstance' })
  expect(path).toBe(join(f.root, 'server_instances', 'Dedicated'))
  expect((await readJson(join(path, 'instance.json'))).instanceType).toBe('serverInstance')
  expect(await pathExists(join(path, 'resourcepacks'))).toBe(false)
  expect(await pathExists(join(path, 'shaderpacks'))).toBe(false)
  const metadata = JSON.parse(f.service.prepareRestoreInstances([]).toString())
  expect(metadata.instances).toEqual(['original'])
  expect(JSON.parse(f.service.prepareServerInstances().toString()).instances).toEqual(['Dedicated'])
  f.service.state.instanceEdit({ path, java: '/server/java' })
  await getRestoreGate(f.app).flushWriters('java-update')
  expect(await readJson(join(path, 'instance.json'))).toMatchObject({
    instanceType: 'serverInstance',
    java: '/server/java',
  })
  expect(f.service.isUnderManaged(path)).toBe(true)
  expect(f.service.isUnderManaged(join(f.root, 'server_instances-other', 'Dedicated'))).toBe(false)
  await expect(f.service.createInstance({
    name: 'Invalid', instanceType: 'serverInstance', path: join(f.original, 'server'),
  })).rejects.toThrow('server_instances')
  await f.dispose()
})

test('loads servers and respects linked-directory exclusions when initializing', async () => {
  const f = await fixture(async root => {
    const server = join(root, 'server_instances', 'Dedicated')
    const excluded = join(root, 'instances', 'hidden')
    await ensureDir(server)
    await ensureDir(excluded)
    await writeJson(join(server, 'instance.json'), InstanceSchema.parse({ name: 'Dedicated', instanceType: 'serverInstance' }))
    await writeJson(join(excluded, 'instance.json'), InstanceSchema.parse({ name: 'hidden' }))
    await writeJson(join(root, 'server-instances.json'), { instances: ['Dedicated'] })
    await writeJson(join(root, 'instances.json'), {
      selectedInstance: server,
      instances: ['original', 'hidden'],
      groups: [server],
      excludedInstancePaths: [excluded],
    })
  })
  expect(f.service.state.all[join(f.root, 'server_instances', 'Dedicated')]?.instanceType).toBe('serverInstance')
  expect(f.service.state.all[join(f.root, 'instances', 'hidden')]).toBeUndefined()
  const metadata = JSON.parse(f.service.prepareRestoreInstances([]).toString())
  expect(metadata.instances).toEqual(['original'])
  expect(metadata.selectedInstance).toBe(join(f.root, 'server_instances', 'Dedicated'))
  expect(metadata.groups).toEqual([join(f.root, 'server_instances', 'Dedicated')])
  expect(metadata.excludedInstancePaths).toContain(join(f.root, 'instances', 'hidden'))
  expect(JSON.parse(f.service.prepareServerInstances().toString()).instances).toEqual(['Dedicated'])
  await f.dispose()
})

test('Java update flush persists an instance Java selection', async () => {
  const f = await fixture()
  f.service.state.instanceEdit({ path: f.original, java: '/new/java' })
  await getRestoreGate(f.app).flushWriters('java-update')
  expect((await readJson(join(f.original, 'instance.json'))).java).toBe('/new/java')
  await f.dispose()
})

test('drains real async instance subscriptions before publication; publication and undo do not persist or rename', async () => {
  const f = await fixture()
  const gate = getRestoreGate(f.app)
  f.service.state.instanceEdit({ path: f.original, description: 'last pre-maintenance edit' })
  await gate.enter(() => {})
  expect((await readJson(join(f.original, 'instance.json'))).description).toBe('last pre-maintenance edit')
  const beforeMetadata = await readFile(join(f.root, 'instances.json'), 'utf8')
  const incoming = [{ path: join(f.root, 'instances', 'restore-path'), data: InstanceSchema.parse({ name: 'Different display name' }) }]
  await ensureDir(incoming[0].path)
  await writeJson(join(incoming[0].path, 'instance.json'), incoming[0].data)
  const incomingJson = await readFile(join(incoming[0].path, 'instance.json'), 'utf8')
  expect(() => f.service.state.instanceEdit({ path: f.original, description: 'racing edit' })).toThrow('maintenance')
  const onAdd = vi.fn()
  const onRemove = vi.fn()
  f.service.state.subscribe('instanceAdd', onAdd)
  f.service.state.subscribe('instanceRemove', onRemove)
  const beforeInstances = JSON.parse(JSON.stringify(f.service.state.instances))
  const client = Object.assign(new EventEmitter(), { send: vi.fn(), isDestroyed: () => false })
  f.manager.serializeAndTrack(client as any, f.service.state)
  gate.publish(() => f.service.publishRestoreInstances(incoming))
  expect(f.service.state.all[incoming[0].path].name).toBe('Different display name')
  expect(await pathExists(join(f.root, 'instances', 'Different display name'))).toBe(false)
  gate.publish(() => {
    f.service.state.instanceRestore(beforeInstances)
    f.service.state.instanceGroupsSet(f.service.state.groups)
  })
  expect(onAdd).not.toHaveBeenCalled()
  expect(onRemove).not.toHaveBeenCalled()
  const commits = client.send.mock.calls.filter(call => call[2] === 'instanceRestore')
  expect(commits).toHaveLength(2)
  const renderer = new InstanceState()
  renderer.instanceRestore(commits[0][3])
  expect(renderer.all[incoming[0].path].name).toBe('Different display name')
  renderer.instanceRestore(commits[1][3])
  expect(renderer.instances).toEqual(beforeInstances)
  expect(renderer.all[incoming[0].path]).toBeUndefined()
  gate.release(false)
  await f.dispose()
  expect(await readFile(join(f.root, 'instances.json'), 'utf8')).toBe(beforeMetadata)
  expect(await readFile(join(incoming[0].path, 'instance.json'), 'utf8')).toBe(incomingJson)
})
