import { describe, expect, test } from 'vitest'
import {
  getInstanceGroupFileName,
  getInstanceLockFileName,
  getModLockKeys,
  getModUpgradeFilenameMappings,
  getPrimaryModLockKey,
  InstanceGroupStateKey,
  InstanceLockStateKey,
  isModFileLocked,
  migrateModGroupFilenames,
  updateModLockKeys,
} from './InstanceModsGroupService'

describe('instance content group storage', () => {
  test('keeps mod storage compatible and isolates other content types', () => {
    expect(getInstanceGroupFileName()).toBe('mod-groups.json')
    expect(getInstanceGroupFileName('resourcepacks')).toBe('resourcepacks-groups.json')
    expect(getInstanceGroupFileName('shaderpacks')).toBe('shaderpacks-groups.json')

    expect(InstanceGroupStateKey('instance')).toBe('instance-mods-group-state://instance')
    expect(InstanceGroupStateKey('instance', 'resourcepacks')).toBe('instance-resourcepacks-group-state://instance')
    expect(InstanceGroupStateKey('instance', 'shaderpacks')).toBe('instance-shaderpacks-group-state://instance')
  })
})

describe('mod group filename migration', () => {
  test('maps provider upgrades and preserves unrelated group entries', () => {
    const mappings = getModUpgradeFilenameMappings([
      { path: 'mods/sodium-old.jar.disabled', hashes: {}, modrinth: { projectId: 'sodium', versionId: 'old' } },
      { path: 'mods/jei-old.jar', hashes: {}, curseforge: { projectId: 238222, fileId: 1 } },
      { path: 'mods/local.jar', hashes: {} },
    ], [
      { path: 'mods/sodium-new.jar', hashes: {}, modrinth: { projectId: 'sodium', versionId: 'new' } },
      { path: 'mods/jei-new.jar', hashes: {}, curseforge: { projectId: 238222, fileId: 2 } },
      { path: 'mods/other.jar', hashes: {} },
    ])

    expect(mappings).toEqual({
      'sodium-old.jar': 'sodium-new.jar',
      'jei-old.jar': 'jei-new.jar',
    })

    const groups = {
      performance: { color: 'green', files: ['sodium-old.jar.disabled', 'local.jar'] },
      utility: { color: 'blue', files: ['jei-old.jar'] },
    }
    expect(migrateModGroupFilenames(groups, mappings)).toEqual({
      performance: { color: 'green', files: ['sodium-new.jar', 'local.jar'] },
      utility: { color: 'blue', files: ['jei-new.jar'] },
    })
    expect(groups.performance.files).toEqual(['sodium-old.jar.disabled', 'local.jar'])
  })

  test('returns the original groups when no filename changes apply', () => {
    const groups = { utility: { color: '', files: ['jei.jar'] } }
    expect(migrateModGroupFilenames(groups, {})).toBe(groups)
  })
})

describe('mod version lock keys', () => {
  test('resolves storage file names and state keys by content type', () => {
    expect(getInstanceLockFileName()).toBe('mod-locks.json')
    expect(getInstanceLockFileName('resourcepacks')).toBe('resourcepacks-locks.json')
    expect(getInstanceLockFileName('shaderpacks')).toBe('shaderpacks-locks.json')
    expect(InstanceLockStateKey('inst')).toBe('instance-mods-lock-state://inst')
  })

  test('prioritizes modrinth > curseforge > normalized file name and strips .disabled', () => {
    const dual = {
      path: 'mods/sodium-0.5.jar.disabled',
      modrinth: { projectId: 'AANobbMI' },
      curseforge: { projectId: 394468 },
    }
    expect(getPrimaryModLockKey(dual)).toBe('modrinth:AANobbMI')
    expect(getModLockKeys(dual)).toEqual(['modrinth:AANobbMI', 'curseforge:394468', 'file:sodium-0.5.jar'])

    // Matches even if stored under curseforge or file key
    expect(isModFileLocked(dual, new Set(['curseforge:394468']))).toBe(true)
    expect(isModFileLocked(dual, new Set(['file:sodium-0.5.jar']))).toBe(true)

    // Unlocking removes all matching keys for the file
    const unlocked = updateModLockKeys(['modrinth:AANobbMI', 'curseforge:394468', 'file:other.jar'], [dual], false)
    expect(unlocked).toEqual(['file:other.jar'])

    // Fallback to normalized file name for local-only mods
    const local = { path: 'mods/custom-mod.jar.disabled' }
    expect(getPrimaryModLockKey(local)).toBe('file:custom-mod.jar')
    const locked = updateModLockKeys([], [local], true)
    expect(locked).toEqual(['file:custom-mod.jar'])
    expect(isModFileLocked({ path: 'mods/custom-mod.jar' }, locked)).toBe(true)
  })
})