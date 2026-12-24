import { afterEach, describe, expect, it, vi } from 'vitest'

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