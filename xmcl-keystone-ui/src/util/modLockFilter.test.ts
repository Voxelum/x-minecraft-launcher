import { isModFileLocked, type ModLockIdentitySource } from '@xmcl/runtime-api'
import { describe, expect, it } from 'vitest'
import { computed, ref } from 'vue'
import type { ModFile } from './mod'
import { flattenVisibleModGroups } from './modGroupFilter'
import { isModProjectLocked } from './modLockFilter'
import { matchesModVendorFilter } from './modVendorFilter'
import type { ProjectEntry } from './search'

function project(id: string, ...installed: ModLockIdentitySource[]) {
  return { id, installed } as ProjectEntry<ModFile>
}

describe(isModProjectLocked.name, () => {
  it('matches a disabled version even when the first installed file is unlocked', () => {
    const locked = (file: ModLockIdentitySource) => isModFileLocked(file, ['file:second.jar'])
    const first = { path: 'mods/first.jar' }
    const second = { path: 'mods/second.jar.disabled' }
    expect(isModProjectLocked(project('empty'), locked)).toBe(false)
    expect(isModProjectLocked(project('plain', first), locked)).toBe(false)
    expect(isModProjectLocked(project('mixed', first, second), locked)).toBe(true)
  })

  it('reacts to lock changes while filtering a group by vendor', () => {
    const keys = ref(['file:local.jar'])
    const locked = (file: ModLockIdentitySource) => isModFileLocked(file, keys.value)
    const local = project('local', { path: 'mods/local.jar' })
    const remote = project('remote', { path: 'mods/remote.jar', modrinth: { projectId: 'abc' } })
    const group = { name: 'group', projects: [local, remote], mtime: 0 }
    const visible = computed(() => flattenVisibleModGroups(
      [group],
      item => isModProjectLocked(item, locked) && matchesModVendorFilter(item, 'modrinth'),
      {},
    ))
    expect(visible.value).toEqual([])
    keys.value.push('modrinth:abc')
    expect(visible.value).toEqual([group, remote])
    keys.value = []
    expect(visible.value).toEqual([])
  })
})
