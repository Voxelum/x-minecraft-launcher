import { InstanceState } from '@xmcl/runtime-api'
import { writeFile as writeFileAtomically } from 'atomically'
import { EventEmitter } from 'events'
import { InstanceSchema } from '@xmcl/instance'
import { ensureDir, mkdtemp, pathExists, readFile, readJson, realpath, rm, writeJson } from 'fs-extra'
import { chmod, writeFile } from 'node:fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, expect, test, vi } from 'vitest'
import { ServiceStateManager } from '~/service'
import { getRestoreGate } from '~/infra/restoreGate'
import { handleMigrateRoot, takeCompletedMigrationTelemetry } from '../app/migrate'

vi.mock('~/app', () => ({ Inject: () => () => {}, LauncherAppKey: Symbol('app'), kGameDataPath: Symbol('game') }))
vi.mock('~/infra', () => ({ ImageStorage: class {}, Tasks: class {}, kTasks: Symbol('tasks') }))
// Exercise both Windows-style stat failures and read failures even on CI hosts
// where chmod cannot deny access (Windows and root).
const denied = vi.hoisted(() => new Map<string, 'EPERM' | 'EACCES'>())
vi.mock('atomically', { spy: true })
vi.mock('fs-extra', async (original) => {
  const { default: fs } = await original<{ default: typeof import('fs-extra') }>()
  const guard = (fn: (...args: any[]) => any) => (path: string, ...args: any[]) => {
    const code = denied.get(path)
    if (code) return Promise.reject(Object.assign(new Error(code), { code, errno: -1, path }))
    return fn(path, ...args)
  }
  return { ...fs, default: fs, readJson: guard(fs.readJson), stat: guard(fs.stat), writeFile: guard(fs.writeFile) }
})
const { InstanceService } = await import('./InstanceService')
const roots: string[] = []
afterEach(async () => {
  denied.clear()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function fixture(seed?: (root: string) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'xmcl-restore-instance-')))
  roots.push(root)
  const original = join(root, 'instances', 'original')
  await ensureDir(original)
  await writeJson(join(original, 'instance.json'), InstanceSchema.parse({ name: 'original' }))
  await writeJson(join(root, 'instances.json'), {
    selectedInstance: 'original', instances: ['original'], groups: [{ id: 'group', name: 'Group', color: '', instances: ['original'] }],
  })
  await seed?.(root)
  return startService(root)
}

async function startService(root: string, appDataPath = root) {
  const original = join(root, 'instances', 'original')
  const disposers: Array<() => Promise<void> | void> = []
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const app = {
    appDataPath, minecraftDataPath: root,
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

async function seedExternal(root: string, groups: unknown) {
  const external = join(root, 'external')
  await ensureDir(external)
  await writeJson(join(external, 'instance.json'), { name: 'External' })
  await writeJson(join(root, 'instances.json'), { instances: [external], groups })
  return external
}

test('restores absolute external paths in folders and at the top level without prefixing the managed root', async () => {
  const f = await fixture(async root => {
    const external = join(root, 'external')
    await seedExternal(root, [external, { id: 'a', name: 'A', color: '', instances: ['original', external] }])
  })
  const external = join(f.root, 'external')
  expect(f.service.state.groups).toEqual([external, expect.objectContaining({ instances: [f.original, external] })])
  await f.dispose()
})

test('malformed folder metadata does not discard external registrations', async () => {
  const f = await fixture(async root => { await seedExternal(root, [null]) })
  expect(f.service.state.all[join(f.root, 'external')]?.name).toBe('External')
  expect(f.service.state.groups).toEqual([])
  await f.dispose()
})

const permissionTest = test.skipIf(process.platform === 'win32' || process.getuid?.() === 0)

permissionTest('keeps denied external siblings and their folders through cleanup and later layout writes', async () => {
  const f = await fixture(async root => {
    const external = join(root, 'instances-backup', 'Pack')
    await ensureDir(external)
    await writeJson(join(external, 'instance.json'), { name: 'Pack' })
    await chmod(join(external, 'instance.json'), 0)
    await writeJson(join(root, 'instances.json'), {
      instances: [external, join(root, 'gone')],
      groups: [{ id: 'manual', name: 'Manual', color: '', instances: [external] }],
    })
  })
  const external = join(f.root, 'instances-backup', 'Pack')
  expect(f.service.state.instances.map(i => i.path)).toEqual([f.original])
  expect((await readJson(join(f.root, 'instances.json'))).instances).toEqual([external])
  f.service.state.instanceGroupsSet([f.original])
  await f.dispose()
  const saved = await readJson(join(f.root, 'instances.json'))
  expect(saved.instances).toContain(external)
  expect(saved.groups).toEqual([expect.objectContaining({ id: 'manual', instances: [external] }), 'original'])
})

permissionTest('does not overwrite a write-only registry with a partial managed snapshot', async () => {
  const f = await fixture(async root => {
    await seedExternal(root, [])
    await chmod(join(root, 'instances.json'), 0o200)
  })
  expect(f.service.state.instances.map(i => i.path)).toEqual([f.original])
  f.service.state.instanceGroupsSet([f.original])
  await f.dispose()
  const file = join(f.root, 'instances.json')
  await chmod(file, 0o600)
  expect((await readJson(file)).instances).toEqual([join(f.root, 'external')])
})

const manual = { id: 'manual', name: 'Manual', color: '' }

test('retains the only denied instance and its layout through an empty snapshot and restart', async () => {
  const f = await fixture(async root => {
    await rm(join(root, 'instances'), { recursive: true })
    const path = await seedExternal(root, [join(root, 'external')])
    denied.set(path, 'EPERM')
  })
  const external = join(f.root, 'external')
  expect(f.service.state.instances).toEqual([])
  f.service.state.instanceGroupsSet([])
  await f.dispose()
  denied.clear()
  const restarted = await startService(f.root)
  expect(restarted.service.state.instances.map(i => i.path)).toEqual([external])
  expect(restarted.service.state.groups).toEqual([external])
  await restarted.dispose()
})

test('restores manual member order before broadcasting a same-session recovery', async () => {
  const f = await fixture(async root => {
    const path = await seedExternal(root, [{ ...manual, instances: [join(root, 'external'), 'original'] }])
    denied.set(join(path, 'instance.json'), 'EACCES')
  })
  const external = join(f.root, 'external')
  f.service.state.instanceGroupsSet([{ ...manual, instances: [f.original] }])
  const expected = [{ ...manual, instances: [external, 'original'] }]
  expect(JSON.parse(f.service.prepareRestoreInstances([]).toString()).groups).toEqual(expected)
  expect(f.service.state.groups).toEqual([{ ...manual, instances: [f.original] }])
  const client = Object.assign(new EventEmitter(), { send: vi.fn(), isDestroyed: () => false })
  f.manager.serializeAndTrack(client as any, f.service.state)
  denied.clear()
  expect(await f.service.loadInstance(external)).toBe(true)
  expect(client.send.mock.calls.filter(c => c[0] === 'commit').map(c => c[2])).toEqual(['instanceGroupsSet', 'instanceAdd'])
  expect(f.service.state.groups).toEqual([{ ...manual, instances: [external, f.original] }])
  await f.dispose()
  expect((await readJson(join(f.root, 'instances.json'))).groups).toEqual(expected)
})

test('merges a recreated auto bucket by strategy and bucket, not name or id, across restart', async () => {
  const auto = { name: 'Vanilla', color: '', autoGroup: { strategy: 'modloader' as const, bucket: 'Vanilla' } }
  const f = await fixture(async root => {
    const path = await seedExternal(root, [{ ...auto, id: 'old', instances: [join(root, 'external')] }])
    denied.set(path, 'EPERM')
  })
  const external = join(f.root, 'external')
  const sameName = { ...manual, name: 'Vanilla', instances: [] }
  f.service.state.instanceGroupsSet([sameName, { ...auto, id: 'new', instances: [f.original] }])
  await f.dispose()
  denied.clear()
  const restarted = await startService(f.root)
  expect(restarted.service.state.groups).toEqual([sameName, { ...auto, id: 'new', instances: [external, f.original] }])
  await restarted.dispose()
})

test('a failed primary registry migration preserves the legacy inventory and retries on restart', async () => {
  const f = await fixture()
  await f.dispose()
  const profile = join(f.root, 'profile')
  await ensureDir(profile)
  const source = await readFile(join(f.root, 'instances.json'), 'utf8')
  vi.mocked(writeFileAtomically).mockRejectedValueOnce(new Error('disk full'))
  const failed = await startService(f.root, profile)
  expect(failed.service.state.instances.map(i => i.path)).toEqual([f.original])
  expect(await failed.service.persistInstanceGroups([f.original])).toBe(false)
  await failed.dispose()
  expect(await pathExists(join(profile, 'instances.json'))).toBe(false)
  expect(await readFile(join(f.root, 'instances.json'), 'utf8')).toBe(source)
  const recovered = await startService(f.root, profile)
  await recovered.dispose()
  expect((await readJson(join(profile, 'instances.json'))).groups[0].instances).toEqual(['original'])
})

test.each(['unchanged', 'stale', 'renamed'])('migrates the %s game-root registry without a renderer commit before switching roots', async scenario => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'xmcl-legacy-root-')))
  roots.push(base)
  const root = join(base, 'old')
  const destination = join(base, 'new')
  const appDataPath = join(base, 'profile')
  const external = join(base, 'external')
  const managed = join(root, 'instances', 'A')
  const name = scenario === 'renamed' ? 'Renamed' : 'A'
  await Promise.all([managed, external, appDataPath].map(p => ensureDir(p)))
  await writeJson(join(managed, 'instance.json'), { name })
  await writeJson(join(external, 'instance.json'), { name: 'E' })
  const source = {
    selectedInstance: 'A', instances: scenario === 'stale' ? ['A', external, 'missing'] : ['A', external],
    groups: [{ ...manual, instances: ['A', external] }],
  }
  await writeJson(join(root, 'instances.json'), source)
  const first = await startService(root, appDataPath)
  await first.dispose() // no UI group mutation or explicit persist call
  expect(await readJson(join(appDataPath, 'instances.json'))).toMatchObject({
    selectedInstance: name, instances: [name, external], groups: [{ ...manual, instances: [name, external] }],
  })
  expect(await readJson(join(root, 'instances.json'))).toEqual(source)
  const argv = process.argv
  try {
    process.argv = [...argv, '--migrate', destination]
    const controller = { startMigrate: vi.fn(), handle: vi.fn(), broadcast: vi.fn(), endMigrate: vi.fn() }
    expect(await handleMigrateRoot(root, { log: vi.fn(), warn: vi.fn() }, { appDataPath, controller })).toBe(destination)
  } finally {
    process.argv = argv
    takeCompletedMigrationTelemetry()
  }
  expect(await pathExists(join(destination, 'instances.json'))).toBe(false)
  const next = await startService(destination, appDataPath)
  const moved = join(destination, 'instances', name)
  expect(new Set(next.service.state.instances.map(i => i.path))).toEqual(new Set([moved, external]))
  expect(next.service.state.groups).toEqual([{ ...manual, instances: [moved, external] }])
  await next.dispose()
})

test('only confirms a migrated layout after the separate app registry has been written', async () => {
  const f = await fixture()
  await f.dispose()
  const appData = join(f.root, 'profile')
  await ensureDir(appData)
  const current = await startService(f.root, appData)
  expect(current.service.state.groups).toMatchObject([{ id: 'group' }])
  expect(await current.service.persistInstanceGroups([{ ...manual, instances: [f.original] }])).toBe(true)
  expect((await readJson(join(appData, 'instances.json'))).groups).toEqual([{ ...manual, instances: ['original'] }])
  await current.dispose()
  const restarted = await startService(f.root, appData)
  expect(restarted.service.state.groups).toEqual([{ ...manual, instances: [f.original] }])
  await restarted.dispose()
})

test('rejects linked changes and retains the migration source when the current registry cannot be read', async () => {
  const f = await fixture()
  await f.dispose()
  const profile = join(f.root, 'profile')
  const file = join(profile, 'instances.json')
  await ensureDir(profile)
  await writeFile(file, '{invalid')
  const current = await startService(f.root, profile)
  expect(current.service.state.groups).toEqual([]) // do not fall back to stale game-root data
  expect(await current.service.persistInstanceGroups([f.original])).toBe(false)
  const link = await realpath(await mkdtemp(join(tmpdir(), 'xmcl-linked-')))
  roots.push(link)
  await expect(current.service.addLinkedDirectory({ path: link })).rejects.toThrow()
  await expect(current.service.toggleLinkedDirectory('id', true)).rejects.toThrow()
  await expect(current.service.removeLinkedDirectory('id')).rejects.toThrow()
  await expect(current.service.renameLinkedDirectory('id', 'name')).rejects.toThrow()
  await expect(current.service.resolveLinkedDirectoryConflicts([])).rejects.toThrow()
  expect(current.service.state.linkedDirectories).toEqual([])
  await current.dispose()
  expect(await readFile(file, 'utf8')).toBe('{invalid')
  await writeJson(file, {})
  const restarted = await startService(f.root, profile)
  expect(await restarted.service.persistInstanceGroups([f.original])).toBe(true)
  const { directory } = await restarted.service.addLinkedDirectory({ path: link })
  expect((await readJson(file)).linkedDirectories).toEqual([directory])
  await restarted.dispose()
})

test('migrates a legacy-only denied member in its original slot, but not unregistered stale paths', async () => {
  const f = await fixture(async root => {
    const path = await seedExternal(root, [])
    denied.set(join(path, 'instance.json'), 'EACCES')
  })
  const external = join(f.root, 'external')
  const layout = [{ ...manual, instances: [f.original] }]
  const source = [{ ...manual, instances: [external, f.original, join(f.root, 'stale')] }]
  expect(await f.service.persistInstanceGroups(layout, source)).toBe(true)
  expect((await readJson(join(f.root, 'instances.json'))).groups).toEqual([{ ...manual, instances: [external, 'original'] }])
  await f.dispose()
  denied.clear()
  const restarted = await startService(f.root)
  expect(restarted.service.state.groups).toEqual([{ ...manual, instances: [external, f.original] }])
  await restarted.dispose()
})

test('reports a failed link write and retries it even when the repeated scan makes no changes', async () => {
  const f = await fixture()
  const file = join(f.root, 'instances.json')
  const link = await realpath(await mkdtemp(join(tmpdir(), 'xmcl-retry-link-')))
  roots.push(link)
  denied.set(file, 'EPERM') // access() succeeded but the actual write failed
  await expect(f.service.addLinkedDirectory({ path: link })).rejects.toMatchObject({ code: 'EPERM' })
  denied.clear()
  const { directory } = await f.service.addLinkedDirectory({ path: link })
  expect((await readJson(file)).linkedDirectories).toEqual([directory])
  await f.dispose()
  const restarted = await startService(f.root)
  expect(restarted.service.state.linkedDirectories).toEqual([directory])
  await restarted.dispose()
})

test('retries a failed unlink even if the directory has already disappeared from memory', async () => {
  const f = await fixture()
  const file = join(f.root, 'instances.json')
  const link = await realpath(await mkdtemp(join(tmpdir(), 'xmcl-retry-unlink-')))
  roots.push(link)
  const { directory } = await f.service.addLinkedDirectory({ path: link })
  denied.set(file, 'EPERM')
  await expect(f.service.removeLinkedDirectory(directory.id)).rejects.toMatchObject({ code: 'EPERM' })
  expect(f.service.state.linkedDirectories).toEqual([])
  denied.clear()
  expect((await readJson(file)).linkedDirectories).toEqual([directory])
  await f.service.removeLinkedDirectory(directory.id)
  expect((await readJson(file)).linkedDirectories).toEqual([])
  await f.dispose()
  const restarted = await startService(f.root)
  expect(restarted.service.state.linkedDirectories).toEqual([])
  await restarted.dispose()
})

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
