import type { InstanceFile } from '@xmcl/instance'
import type { SharedState } from '../util/SharedState'
import type { ServiceKey } from './Service'

export interface ModGroupData {
  color: string
  files: string[]
  icon?: string
  pinned?: boolean
}

export type InstanceContentGroupType = 'mods' | 'resourcepacks' | 'shaderpacks'

export function normalizeModFileName(path: string) {
  const normalizedPath = path.replace(/\\/g, '/')
  return normalizedPath.slice(normalizedPath.lastIndexOf('/') + 1).replace(/\.disabled$/, '')
}

export function getModUpgradeFilenameMappings(oldFiles: readonly InstanceFile[], files: readonly InstanceFile[]) {
  const newFilesByProject = new Map<string, InstanceFile>()
  for (const file of files) {
    const identity = file.modrinth
      ? `modrinth:${file.modrinth.projectId}`
      : file.curseforge
        ? `curseforge:${file.curseforge.projectId}`
        : undefined
    if (identity) newFilesByProject.set(identity, file)
  }

  const mappings: Record<string, string> = {}
  for (const oldFile of oldFiles) {
    const identity = oldFile.modrinth
      ? `modrinth:${oldFile.modrinth.projectId}`
      : oldFile.curseforge
        ? `curseforge:${oldFile.curseforge.projectId}`
        : undefined
    const newFile = identity ? newFilesByProject.get(identity) : undefined
    if (!newFile) continue
    const oldName = normalizeModFileName(oldFile.path)
    const newName = normalizeModFileName(newFile.path)
    if (oldName !== newName) mappings[oldName] = newName
  }
  return mappings
}

export function migrateModGroupFilenames(groups: Record<string, ModGroupData>, mappings: Record<string, string>) {
  let changed = false
  const migrated = Object.fromEntries(Object.entries(groups).map(([name, group]) => [name, {
    ...group,
    files: group.files.map((file) => {
      const replacement = mappings[normalizeModFileName(file)]
      if (!replacement) return file
      changed = true
      return replacement
    }),
  }]))
  return changed ? migrated : groups
}

export interface ModLockIdentitySource {
  path: string
  fileName?: string
  modrinth?: { projectId: string }
  curseforge?: { projectId: number }
}

/**
 * Return all stable lock keys for a content file, ordered by priority:
 * 1. `modrinth:<projectId>`
 * 2. `curseforge:<projectId>`
 * 3. `file:<normalizedName>` (fallback only when neither platform id is present, or always included for matching)
 */
export function getModLockKeys(file: ModLockIdentitySource): string[] {
  const keys: string[] = []
  if (file.modrinth?.projectId) {
    keys.push(`modrinth:${file.modrinth.projectId}`)
  }
  if (file.curseforge?.projectId) {
    keys.push(`curseforge:${file.curseforge.projectId}`)
  }
  const normalized = normalizeModFileName(file.fileName || file.path)
  if (normalized) {
    keys.push(`file:${normalized}`)
  }
  return keys
}

/**
 * Return the primary canonical lock key to persist for a content file.
 */
export function getPrimaryModLockKey(file: ModLockIdentitySource): string | undefined {
  if (file.modrinth?.projectId) {
    return `modrinth:${file.modrinth.projectId}`
  }
  if (file.curseforge?.projectId) {
    return `curseforge:${file.curseforge.projectId}`
  }
  const normalized = normalizeModFileName(file.fileName || file.path)
  return normalized ? `file:${normalized}` : undefined
}

/**
 * Check whether a file matches any key in the persisted lock set.
 */
export function isModFileLocked(file: ModLockIdentitySource, lockedKeys: ReadonlySet<string> | readonly string[]): boolean {
  const keys = getModLockKeys(file)
  if (Array.isArray(lockedKeys)) {
    return keys.some(k => lockedKeys.includes(k))
  }
  return keys.some(k => (lockedKeys as ReadonlySet<string>).has(k))
}

/**
 * Compute updated lock key list after locking or unlocking a set of files.
 */
export function updateModLockKeys(
  currentKeys: readonly string[],
  files: readonly ModLockIdentitySource[],
  locked: boolean,
): string[] {
  const next = new Set(currentKeys)
  for (const file of files) {
    const allKeys = getModLockKeys(file)
    if (locked) {
      const primary = getPrimaryModLockKey(file)
      if (primary) {
        next.add(primary)
      }
    } else {
      for (const k of allKeys) {
        next.delete(k)
      }
    }
  }
  return Array.from(next)
}

export class InstanceModsLockState {
  locked: string[] = []

  lockedSet(locked: string[]) {
    this.locked = locked
  }
}

export function InstanceLockStateKey(path: string, type: InstanceContentGroupType = 'mods') {
  return `instance-${type}-lock-state://${path}`
}

export function getInstanceLockFileName(type: InstanceContentGroupType = 'mods') {
  return type === 'mods' ? 'mod-locks.json' : `${type}-locks.json`
}

export class InstanceModsGroupState {
  groups: Record<string, ModGroupData> = {}

  groupsSet(groups: Record<string, ModGroupData>) {
    this.groups = groups
  }
}

/**
 * Group mod id by group name
 */
export interface ModGroupRules extends Record<string, string[]> {
}

/**
 * Function to get the instance content group state key
 */
export function InstanceGroupStateKey(path: string, type: InstanceContentGroupType = 'mods') {
  return `instance-${type}-group-state://${path}`
}

export function getInstanceGroupFileName(type: InstanceContentGroupType = 'mods') {
  return type === 'mods' ? 'mod-groups.json' : `${type}-groups.json`
}

/**
 * Key for accessing the shared group rules
 */
export const SharedGroupRulesKey = 'shared-mod-group-rules'

/**
 * Service to manage content groups within instances and import/export modlists with group information
 */
export interface InstanceModsGroupService {
  /**
   * Get the shared state object for one content type's groups in an instance
   * @param instancePath The instance path
   */
  getGroupState(instancePath: string, type?: InstanceContentGroupType): Promise<SharedState<InstanceModsGroupState>>

  /**
   * Update all group assignments for one content type in an instance
   * @param instancePath The instance path
   * @param groups Object mapping group names to grouped file names
   */
  updateModsGroups(instancePath: string, groups: Record<string, ModGroupData>, type?: InstanceContentGroupType): Promise<void>
  
  /**
   * Get the shared group rules that map mod IDs to group names
   * These rules can be applied across all instances
   */
  getSharedGroupRules(): Promise<ModGroupRules>
  
  /**
   * Update shared group rules by extracting mod ID to group mappings from an instance
   * @param mapping The mod ID to group mappings to save
   * @param replaceGroups The names of the groups whose existing shared items should be
   * discarded (replaced) instead of appended/merged. Groups not listed here keep their
   * existing shared items and only append the new ones.
   */
  updateSharedGroupRules(mapping: ModGroupRules, replaceGroups?: string[]): Promise<void>
  /**
   * Get the shared state object for one content type's version locks in an instance
   * @param instancePath The instance path
   */
  getLockState(instancePath: string, type?: InstanceContentGroupType): Promise<SharedState<InstanceModsLockState>>

  /**
   * Update all locked mod keys for one content type in an instance
   * @param instancePath The instance path
   * @param locked Array of canonical lock keys
   */
  updateModsLocks(instancePath: string, locked: string[], type?: InstanceContentGroupType): Promise<void>
}

export const InstanceModsGroupServiceKey: ServiceKey<InstanceModsGroupService> = 'InstanceModsGroupService'