import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, createRenderer, h, nextTick, provide, ref, shallowRef, triggerRef, watch } from 'vue'
import { InstanceState } from '@xmcl/runtime-api'
import { kInstances, useInstances } from './instances'
import { kUserContext } from './user'
import { useInstanceGroup } from './instanceGroup'
import { autoGroupConfig } from './instanceAutoGroup'

vi.mock('./service', () => ({ useService: () => ({ editInstance: vi.fn(async () => {}), persistInstanceGroups }) }))
vi.mock('./user', () => ({ kUserContext: Symbol('user') }))
vi.mock('./theme', () => ({ kTheme: Symbol('theme') }))
vi.mock('./version', () => ({ useMinecraftReleaseTimes: () => releaseTimes }))
vi.mock('./uiLayout', () => ({ useInstanceLayoutPreferences: () => ({}) }))
vi.mock('@vueuse/core', async (original) => ({
  ...(await original<typeof import('@vueuse/core')>()), useLocalStorage: () => ref(''),
}))
vi.mock('./syncableState', () => ({ useState: () => ({ state }) }))

const state = shallowRef<InstanceState>()
const releaseTimes = shallowRef<Map<string, number>>()
const persistInstanceGroups = vi.fn(async (groups: InstanceState['groups'], _legacy?: InstanceState['groups']) => {
  state.value!.instanceGroupsSet(groups)
  triggerRef(state)
  return true
})
const renderer = createRenderer<any, any>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  insert() {}, remove() {}, setText() {}, setElementText() {}, patchProp() {},
  parentNode: () => null, nextSibling: () => null,
})
let unmount: () => void

afterEach(() => {
  unmount?.()
  state.value = undefined
  releaseTimes.value = undefined
  autoGroupConfig.value.strategy = 'modloader'
  persistInstanceGroups.mockReset()
  vi.unstubAllGlobals()
})

function mount(legacy: string | null, mountedEarly = true) {
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  const storage = { source: legacy, getItem: () => storage.source, removeItem: () => { storage.source = null } }
  vi.stubGlobal('localStorage', storage)
  const visible = ref(mountedEarly)
  const sidebar = { setup() { useInstanceGroup(); return () => null } }
  let instances!: ReturnType<typeof useInstances>
  const app = renderer.createApp({ setup() {
    instances = useInstances()
    provide(kInstances, instances)
    return () => visible.value ? h(sidebar) : null
  } })
  app.provide(kUserContext, {} as any)
  app.mount({})
  unmount = () => app.unmount()
  return { storage, visible, instances }
}

function snapshot(paths: string[], saved: InstanceState['groups'] = []) {
  const data = new InstanceState()
  for (const path of paths) data.instanceAdd({ path, name: path, runtime: { minecraft: '1.21' } } as any)
  data.instanceGroupsSet(saved)
  state.value = data
  return data
}

it.each([
  { mountedEarly: false, legacy: '[]', saved: ['/b', '/a'], expected: ['/b', '/a'] },
  { mountedEarly: false, legacy: '["/missing"]', saved: [], expected: ['/a', '/b'] },
  { mountedEarly: true, legacy: '["/b"]', saved: [], expected: ['/b', '/a'] },
])('reconciles legacy layout $legacy with loaded instances (mounted early: $mountedEarly)', async ({ mountedEarly, legacy, saved, expected }) => {
  const { storage, visible } = mount(legacy, mountedEarly)
  const data = snapshot(['/a', '/b'], saved)
  await nextTick()
  visible.value = true
  await nextTick()
  expect(data.groups.flatMap(item => typeof item === 'string' ? [item] : item.instances)).toEqual(expected)
  expect(storage.source).toBeNull()
})

it('hides unavailable entries and empty folders without consuming legacy data until an instance loads', async () => {
  const { storage, instances } = mount('["/a"]')
  const folder = { id: 'manual', name: 'Manual', color: '', instances: ['/denied'] }
  const data = snapshot([], ['/gone', folder])
  await nextTick()
  expect(instances.groups.value).toEqual([])
  expect(data.groups).toEqual(['/gone', folder])
  expect(storage.source).toBe('["/a"]')
  expect(persistInstanceGroups).not.toHaveBeenCalled()
  data.instanceRestore([{ path: '/a', runtime: { minecraft: '1.21' } } as any])
  triggerRef(state)
  await nextTick()
  expect(persistInstanceGroups).not.toHaveBeenCalled()
  data.instanceRestoreSettled()
  triggerRef(state)
  await nextTick()
  expect(instances.groups.value.flatMap(g => typeof g === 'string' ? [g] : g.instances)).toEqual(['/a'])
  data.instanceRemove('/a')
  triggerRef(state)
  await nextTick()
  expect(instances.groups.value).toEqual([])
  expect(data.groups).toEqual([])
})

const manual = [{ id: 'manual', name: 'Keep', color: '', instances: ['/b', '/a'] }]

it('keeps the manual layout through version updates before IPC echo and only clears after the latest disk acknowledgement', async () => {
  autoGroupConfig.value.strategy = 'version'
  const source = JSON.stringify(manual)
  const { storage } = mount(source)
  const replies: Array<(ok: boolean) => void> = []
  persistInstanceGroups.mockImplementation(() => new Promise<boolean>(resolve => replies.push(resolve)))
  const data = snapshot(['/a', '/b'])
  await nextTick()
  releaseTimes.value = new Map([['1.21', 1]])
  await nextTick()
  expect(persistInstanceGroups.mock.calls).toEqual([[manual, manual], [manual, manual]])
  replies[0](true)
  await nextTick()
  expect(storage.source).toBe(source)
  for (const [layout] of persistInstanceGroups.mock.calls) {
    data.instanceGroupsSet(layout)
    triggerRef(state)
    await nextTick()
  }
  expect(storage.source).toBe(source)
  replies[1](true)
  await nextTick()
  expect(storage.source).toBeNull()
  expect(data.groups).toEqual(manual)
})

it.each(['read-only', 'failed write', 'new source'])('does not remove the migration source after %s', async (mode) => {
  const source = JSON.stringify(manual)
  const { storage } = mount(source)
  persistInstanceGroups.mockImplementationOnce(async () => {
    if (mode === 'failed write') throw new Error('write failed')
    if (mode === 'new source') storage.source = '["/new"]'
    return mode === 'new source'
  })
  snapshot(['/a', '/b'])
  await nextTick()
  await nextTick()
  expect(persistInstanceGroups).toHaveBeenCalledWith(manual, manual)
  expect(storage.source).toBe(mode === 'new source' ? '["/new"]' : source)
})

it('sends the original membership for denied paths and keeps the layout if acknowledgement beats the broadcast', async () => {
  const { storage } = mount(JSON.stringify(manual))
  persistInstanceGroups.mockResolvedValueOnce(true)
  const data = snapshot(['/a'])
  await nextTick()
  await nextTick()
  const available = [{ ...manual[0], instances: ['/a'] }]
  expect(persistInstanceGroups).toHaveBeenCalledWith(available, manual)
  expect(storage.source).toBeNull()
  expect(data.groups).toEqual([])
  releaseTimes.value = new Map([['1.21', 1]])
  await nextTick()
  expect(data.groups).toEqual(available)
})

it.each([false, true])('reconciles a hidden sidebar only after the restore gate releases (rollback: %s)', async rollback => {
  const { instances, visible } = mount(null, false)
  const data = snapshot(['/a'], ['/a'])
  await nextTick()
  const { RestoreGate } = await vi.importActual<any>('~/infra/restoreGate')
  const gate = new RestoreGate()
  gate.guardState(data)
  const commits = vi.spyOn(data, 'instanceGroupsSet')
  const before = data.instances
  await gate.enter(() => {})
  gate.publish(() => data.instanceRestore([...before, { ...before[0], path: '/b', name: 'B' }]))
  triggerRef(state)
  await nextTick() // hold at publish-after while the renderer sees the provisional snapshot
  releaseTimes.value = new Map([['1.21', 1]])
  await nextTick()
  expect(commits).not.toHaveBeenCalled()
  if (rollback) {
    gate.publish(() => {
      data.instanceRestore(before)
      data.instanceGroupsSet(['/a'])
    })
    commits.mockClear()
    triggerRef(state)
    await nextTick()
    expect(commits).not.toHaveBeenCalled()
  }
  gate.release(false)
  data.instanceRestoreSettled()
  triggerRef(state)
  await nextTick()
  visible.value = true
  triggerRef(state)
  await nextTick()
  expect(commits).toHaveBeenCalledTimes(rollback ? 0 : 1)
  expect(instances.groups.value.flatMap(g => typeof g === 'string' ? [g] : g.instances)).toEqual(rollback ? ['/a'] : ['/a', '/b'])
})

it.each([false, true])('does not treat restore release as fresh version metadata (times changed: %s)', async changed => {
  autoGroupConfig.value.strategy = 'version'
  const times = new Map([['1.21.1', 1], ['1.21.2', 2]])
  releaseTimes.value = times
  mount(null)
  const folder = { id: 'version', name: '1.21.x', color: '', instances: ['/a', '/b'], autoGroup: { strategy: 'version' as const, bucket: '1.21.x' } }
  const data = snapshot(['/a', '/b'], [folder])
  data.instances[0].runtime.minecraft = '1.21.1'
  data.instances[1].runtime.minecraft = '1.21.2'
  await nextTick()
  expect(data.groups).toEqual([{ ...folder, instances: ['/b', '/a'] }])
  data.instanceGroupsSet([folder]) // user drags the older version above the newer one
  const before = data.instances
  data.instanceRestore([...before, { ...before[0], path: '/c' }])
  triggerRef(state)
  await nextTick()
  if (changed) releaseTimes.value = new Map([...times, ['1.21.3', 3]])
  await nextTick()
  data.instanceRestore(before)
  data.instanceGroupsSet([folder])
  triggerRef(state)
  await nextTick()
  const commits = vi.spyOn(data, 'instanceGroupsSet')
  data.instanceRestoreSettled()
  triggerRef(state)
  await nextTick()
  expect(commits).toHaveBeenCalledTimes(changed ? 1 : 0)
  expect(data.groups).toEqual([{ ...folder, instances: changed ? ['/b', '/a'] : ['/a', '/b'] }])
})

const STORAGE_KEY = 'sidebar:expandedGroups'

function fakeStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value) },
    removeItem: (key: string) => { store.delete(key) },
  }
}

async function importComposable(initial: Record<string, string> = {}) {
  const storage = fakeStorage(initial)
  vi.resetModules()
  vi.stubGlobal('localStorage', storage)
  const mod = await import('./instanceGroup')
  return { mod, storage }
}

describe('useSidebarGroupExpansion', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads the persisted expansion state on import', async () => {
    const { mod } = await importComposable({ [STORAGE_KEY]: JSON.stringify({ g1: true }) })
    const { isGroupExpanded } = mod.useSidebarGroupExpansion()
    expect(isGroupExpanded('g1')).toBe(true)
    expect(isGroupExpanded('g2')).toBe(false)
  })

  it('falls back to an empty state when the persisted value is corrupt', async () => {
    const { mod } = await importComposable({ [STORAGE_KEY]: '{oops' })
    expect(mod.expandedSidebarGroups.value).toEqual({})
    expect(mod.useSidebarGroupExpansion().isGroupExpanded('g1')).toBe(false)
  })

  it('persists expansion, removes the key on collapse, and toggles', async () => {
    const { mod, storage } = await importComposable()
    const { isGroupExpanded, setGroupExpanded, toggleGroupExpanded } = mod.useSidebarGroupExpansion()

    setGroupExpanded('g1', true)
    expect(isGroupExpanded('g1')).toBe(true)
    expect(JSON.parse(storage.store.get(STORAGE_KEY)!)).toEqual({ g1: true })

    // Collapsing removes the key instead of writing false, keeping the shape
    // that previously persisted state used.
    setGroupExpanded('g1', false)
    expect(isGroupExpanded('g1')).toBe(false)
    expect(JSON.parse(storage.store.get(STORAGE_KEY)!)).toEqual({})

    toggleGroupExpanded('g2')
    expect(isGroupExpanded('g2')).toBe(true)
    toggleGroupExpanded('g2')
    expect(isGroupExpanded('g2')).toBe(false)
  })
})

describe('migrateInstanceGroupLayout', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('replaces a top-level path in place', async () => {
    const { mod } = await importComposable()
    const groups = [
      { id: 'g1', name: 'Folder', color: '', instances: ['/a/keep'] },
      '/a/old',
      '/b/c',
    ]
    expect(mod.migrateInstanceGroupLayout(groups, '/a/old', '/a/new')).toEqual([
      { id: 'g1', name: 'Folder', color: '', instances: ['/a/keep'] },
      '/a/new',
      '/b/c',
    ])
  })

  it('replaces a membership path in place, keeping group and slot order', async () => {
    const { mod } = await importComposable()
    const groups = [
      '/top',
      { id: 'g1', name: 'One', color: '', instances: ['/x/old', '/y'] },
      { id: 'g2', name: 'Two', color: '', instances: ['/z'] },
    ]
    const migrated = mod.migrateInstanceGroupLayout(groups, '/x/old', '/x/new')
    expect(migrated).toEqual([
      '/top',
      { id: 'g1', name: 'One', color: '', instances: ['/x/new', '/y'] },
      { id: 'g2', name: 'Two', color: '', instances: ['/z'] },
    ])
    // The input layout must not be mutated
    expect(groups[1]).toEqual({ id: 'g1', name: 'One', color: '', instances: ['/x/old', '/y'] })
  })

  it('returns undefined when the path is not in the layout', async () => {
    const { mod } = await importComposable()
    const groups = ['/a', { id: 'g1', name: 'One', color: '', instances: ['/b'] }]
    expect(mod.migrateInstanceGroupLayout(groups, '/missing', '/new')).toBeUndefined()
  })
})