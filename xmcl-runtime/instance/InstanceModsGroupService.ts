import { getRestoreGate } from '~/infra/restoreGate'
import { getInstanceGroupFileName, getInstanceLockFileName, InstanceContentGroupType, InstanceModsGroupService as IInstanceModsGroupService, InstanceModsGroupState, InstanceModsLockState, InstanceGroupStateKey, InstanceLockStateKey, InstanceModsGroupServiceKey, ModGroupRules, SharedState, ModGroupData } from '@xmcl/runtime-api'
import { FSWatcher } from 'chokidar'
import { ensureFile, pathExists, readFile, writeFile } from 'fs-extra'
import { join } from 'path'
import { Inject, LauncherAppKey } from '~/app'
import { AbstractService, ExposeServiceKey, ServiceStateManager } from '~/service'
import { AnyError } from '@xmcl/utils'
import { LauncherApp } from '../app/LauncherApp'

/**
 * Provide services to manage mod groups and shared group rules
 */
@ExposeServiceKey(InstanceModsGroupServiceKey)
export class InstanceModsGroupService extends AbstractService implements IInstanceModsGroupService {
  constructor(@Inject(LauncherAppKey) app: LauncherApp) {
    super(app)
    getRestoreGate(app).guardMethods(this, ['updateModsGroups', 'updateModsLocks', 'updateSharedGroupRules'])
  }

  /**
   * Get the shared state object for mod groups in an instance
   * @param instancePath The instance path
   */
  async getGroupState(instancePath: string, type: InstanceContentGroupType = 'mods'): Promise<SharedState<InstanceModsGroupState>> {
    if (!instancePath) throw new AnyError('GetGroupStateError', 'Cannot get group state on empty path')
    if (type !== 'mods' && type !== 'resourcepacks' && type !== 'shaderpacks') {
      throw new AnyError('GetGroupStateError', `Unsupported content group type: ${type}`)
    }

    const stateManager = await this.app.registry.get(ServiceStateManager)

    return stateManager.registerOrGet(InstanceGroupStateKey(instancePath, type), async () => {
      const state = new InstanceModsGroupState()

      const groupsPath = join(instancePath, getInstanceGroupFileName(type))

      const loadGroups = async () => {
        const data = await readFile(groupsPath, 'utf-8').catch(() => undefined)
        if (!data) return false
        try {
          const groups = JSON.parse(data)
          if (typeof groups !== 'object') return false
          state.groupsSet(groups)
          return true
        } catch (error) {
          this.warn(`Failed to read mod groups from ${groupsPath}`, error)
          return false
        }
      }

      await loadGroups()

      const watcher = new FSWatcher()
      watcher.add(groupsPath)
      watcher.on('all', async (e) => {
        if (e === 'add' || e === 'change') {
          await loadGroups()
        } else {
          state.groupsSet({})
        }
      })

      const dispose = () => {
        watcher.close()
      }

      return [state, dispose]
    })
  }

  /**
   * Update all mod group assignments for an instance
   * @param instancePath The instance path
   * @param groups Object mapping group names to arrays of mod hashes
   */
  async updateModsGroups(instancePath: string, groups: Record<string, ModGroupData>, type: InstanceContentGroupType = 'mods'): Promise<void> {
    const groupState = await this.getGroupState(instancePath, type)
    const groupsPath = join(instancePath, getInstanceGroupFileName(type))

    // Update all groups at once
    groupState.groupsSet(groups)
    try {
      await ensureFile(groupsPath)
      await writeFile(groupsPath, JSON.stringify(groups, null, 2), 'utf-8')
    } catch (e) {
      this.warn(`Failed to save mod groups to ${groupsPath}`, e)
    }

    this.log(`Updated ${type} groups for instance ${instancePath} with ${Object.keys(groups).length} groups`)
  }

  /**
   * Get the shared state object for locked mod versions in an instance
   * @param instancePath The instance path
   */
  async getLockState(instancePath: string, type: InstanceContentGroupType = 'mods'): Promise<SharedState<InstanceModsLockState>> {
    if (!instancePath) throw new AnyError('GetLockStateError', 'Cannot get lock state on empty path')
    if (type !== 'mods' && type !== 'resourcepacks' && type !== 'shaderpacks') {
      throw new AnyError('GetLockStateError', `Unsupported content lock type: ${type}`)
    }

    const stateManager = await this.app.registry.get(ServiceStateManager)

    return stateManager.registerOrGet(InstanceLockStateKey(instancePath, type), async () => {
      const state = new InstanceModsLockState()

      const locksPath = join(instancePath, getInstanceLockFileName(type))

      const loadLocks = async () => {
        const data = await readFile(locksPath, 'utf-8').catch(() => undefined)
        if (!data) return false
        try {
          const parsed = JSON.parse(data)
          const locked = Array.isArray(parsed)
            ? parsed.filter((x): x is string => typeof x === 'string')
            : (parsed && typeof parsed === 'object' && Array.isArray(parsed.locked))
              ? parsed.locked.filter((x: unknown): x is string => typeof x === 'string')
              : undefined
          if (!locked) return false
          state.lockedSet(locked)
          return true
        } catch (error) {
          this.warn(`Failed to read mod locks from ${locksPath}`, error)
          return false
        }
      }

      await loadLocks()

      const watcher = new FSWatcher()
      watcher.add(locksPath)
      watcher.on('all', async (e) => {
        if (e === 'add' || e === 'change') {
          await loadLocks()
        } else {
          state.lockedSet([])
        }
      })

      const dispose = () => {
        watcher.close()
      }

      return [state, dispose]
    })
  }

  /**
   * Update all locked mod keys for an instance
   * @param instancePath The instance path
   * @param locked Array of canonical lock keys
   */
  async updateModsLocks(instancePath: string, locked: string[], type: InstanceContentGroupType = 'mods'): Promise<void> {
    const lockState = await this.getLockState(instancePath, type)
    const locksPath = join(instancePath, getInstanceLockFileName(type))
    const normalized = Array.from(new Set(locked.filter(k => typeof k === 'string' && k.length > 0)))

    lockState.lockedSet(normalized)
    try {
      await ensureFile(locksPath)
      await writeFile(locksPath, JSON.stringify({ version: 1, locked: normalized }, null, 2), 'utf-8')
    } catch (e) {
      this.warn(`Failed to save mod locks to ${locksPath}`, e)
    }

    this.log(`Updated ${type} locks for instance ${instancePath} with ${normalized.length} locked items`)
  }

  /**
   * Get the shared group rules that map mod IDs to group names
   * These rules can be applied across all instances
   */
  async getSharedGroupRules(): Promise<ModGroupRules> {
    const appDataPath = this.app.appDataPath
    const rulesPath = join(appDataPath, 'shared-mod-group-rules.json')

    try {
      if (await pathExists(rulesPath)) {
        const data = await readFile(rulesPath, 'utf-8')
        const rules = JSON.parse(data)
        return rules
      }
    } catch (e) {
      this.warn(`Failed to load shared group rules from ${rulesPath}`, e)
    }

    return {}
  }

  /**
   * Update shared group rules by extracting mod ID to group mappings from an instance
   * @param instancePath Path to the instance to extract rules from
   */
  async updateSharedGroupRules(groupRules: Record<string, string[]>, replaceGroups: string[] = []): Promise<void> {
    const appDataPath = this.app.appDataPath
    const rulesPath = join(appDataPath, 'shared-mod-group-rules.json')

    // Get existing shared rules
    const sharedRules = await this.getSharedGroupRules()
    const newRules = {} as ModGroupRules

    const visited = new Set<string>()
    const replaceSet = new Set(replaceGroups)

    for (const [key, modIds] of Object.entries(groupRules)) {
      if (!newRules[key]) {
        newRules[key] = []
      }

      for (const modId of modIds) {
        if (!newRules[key].includes(modId)) {
          newRules[key].push(modId)
        }
        visited.add(modId)
      }
    }

    for (const [key, modIds] of Object.entries(sharedRules)) {
      // Discard the existing shared items for groups explicitly marked to be replaced
      if (replaceSet.has(key)) {
        continue
      }
      if (!newRules[key]) {
        newRules[key] = []
      }

      for (const modId of modIds) {
        if (visited.has(modId)) {
          continue
        }
        if (!newRules[key].includes(modId)) {
          newRules[key].push(modId)
        }
        visited.add(modId)
      }
    }

    // Save to file
    try {
      await ensureFile(rulesPath)
      await writeFile(rulesPath, JSON.stringify(newRules, null, 2), 'utf-8')
      this.log(`Updated shared group rules with ${Object.keys(newRules).length} new or changed mod ID mappings`)
    } catch (e) {
      this.warn(`Failed to save shared group rules to ${rulesPath}`, e)
      throw new AnyError('UpdateSharedGroupRulesError', `Failed to save shared group rules: ${e}`)
    }
  }
}