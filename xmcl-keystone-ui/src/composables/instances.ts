import { uiJourney } from '@/uiJourney'
import { useEventBus, useLocalStorage } from '@vueuse/core'
import type { EditInstanceOptions, Instance, InstanceDataWithTime } from '@xmcl/instance'
import { InstanceServiceKey, InstanceState, AUTHORITY_DEV, AUTHORITY_MICROSOFT } from '@xmcl/runtime-api'
import { InjectionKey, inject } from 'vue'
import { useService } from './service'
import { useState } from './syncableState'
import { InstanceOrGroupData, migrateInstanceGroupLayout } from './instanceGroup'
import { autoGroupConfig } from './instanceAutoGroup'
import { kUserContext } from './user'
import { useMinecraftReleaseTimes } from './version'
import { useInstanceLayoutPreferences } from './uiLayout'

export const kInstances: InjectionKey<ReturnType<typeof useInstances>> = Symbol('Instances')

/**
 * Emits when a folder move (e.g. a rename under the managed root) remaps the
 * selected instance path to the same instance's new folder. Views that keep
 * their mounted page keyed on the selection path use it to hold the key
 * steady instead of replaying the instance-switch transition.
 */
export const instanceSelectionMoveBus = useEventBus<{ from: string; to: string }>('instance-selection-move')

/**
 * Hook of a view of all instances & some deletion/selection functions
 */
export function useInstances() {
  const { getSharedInstancesState, editInstance, deleteInstance, validateInstancePath } = useService(InstanceServiceKey)
  const { initializeInstance } = useInstanceLayoutPreferences()
  const _path = useLocalStorage('selectedInstancePath', '' as string)
  const path = ref('')
  // Guard against `watch(instances)` clobbering the restored selection before
  // the async `watch(state)` initializer has finished. Without this, the
  // instances list populates (synchronously) while `path` is still empty,
  // causing the first instance to be selected and persisted over the real
  // last-selected instance.
  const initialized = ref(false)
  // Set by `instanceMove` right before it remaps the selection, consumed by
  // `watch(path)` so a rename remap is not recorded as an instance switch.
  let selectionRemap: { from: string; to: string } | undefined
  const { state, isValidating, error } = useState(getSharedInstancesState, class extends InstanceState {
    constructor() {
      super()
      this.all = markRaw({})
      this.instances = markRaw([])
    }

    override instanceRemove(path: string): void {
      delete this.all[path]
      this.instances = markRaw(this.instances.filter(i => i.path !== path))
    }

    override instanceAdd(instance: Instance) {
      if (!this.all[instance.path]) {
        initializeInstance(instance.path)
        const object = markRaw({
          ...instance,
        })
        this.all[instance.path] = object
        this.instances = markRaw([...this.instances, this.all[instance.path]])
      }
    }

    override instanceEdit(settings: Partial<InstanceDataWithTime> & { path: string }) {
      const inst = this.instances.find(i => i.path === (settings.path))
      if (!inst) return

      // Apply the same JIT mutations the renderer used to do in-place, but
      // produce a brand-new instance object reference instead. The previous
      // implementation mutated a `markRaw`-wrapped object, which Vue cannot
      // observe — downstream `watch(... { deep: true })` consumers therefore
      // never re-evaluated after `editInstance`, leaving stale state in the UI.
      const next = markRaw({ ...inst })
      if ('showLog' in settings) next.showLog = settings.showLog
      if ('hideLauncher' in settings) next.hideLauncher = settings.hideLauncher
      if ('fastLaunch' in settings) next.fastLaunch = settings.fastLaunch
      if ('maxMemory' in settings) next.maxMemory = settings.maxMemory
      if ('minMemory' in settings) next.minMemory = settings.minMemory
      if ('assignMemory' in settings) next.assignMemory = settings.assignMemory
      if ('vmOptions' in settings) next.vmOptions = settings.vmOptions
      if ('vmOptionsMergeMode' in settings) next.vmOptionsMergeMode = settings.vmOptionsMergeMode
      if ('mcOptions' in settings) next.mcOptions = settings.mcOptions
      if ('preExecuteCommand' in settings) next.preExecuteCommand = settings.preExecuteCommand

      // Let the shared base apply the rest of the diff (runtime, icon, etc.)
      // onto the new object so all downstream fields stay in sync.
      const previousInstances = this.instances
      this.instances = [next]
      try {
        super.instanceEdit(settings)
      } finally {
        this.instances = previousInstances
      }

      this.all[next.path] = next
      const idx = this.instances.indexOf(inst)
      this.instances = markRaw([
        ...this.instances.slice(0, idx),
        next,
        ...this.instances.slice(idx + 1),
      ])
    }

    override instanceMove({ from, to }: { from: string; to: string }): void {
      // A managed-root rename moves the instance folder. The base class
      // mutates the stored entry's `.path` in place, which the watchers
      // cannot observe (entries are markRaw), leaving the selection on the
      // vanished old path — the instances-list watcher would then treat it
      // as a deletion and open the first instance instead. Swap in a fresh
      // observable copy and remap the selection in the same tick.
      const idx = this.instances.findIndex((i) => i.path === from)
      if (idx === -1) return
      const next = markRaw({ ...this.instances[idx], path: to })
      delete this.all[from]
      this.all[to] = next
      this.instances = markRaw([
        ...this.instances.slice(0, idx),
        next,
        ...this.instances.slice(idx + 1),
      ])
      // Migrate the saved sidebar layout in the same tick: the main process
      // broadcasts the migrated `instanceGroupsSet` as a separate message,
      // and the reconcile pass (watching `instances`) would otherwise run
      // before it lands, treat the old path as a deletion and refile the
      // instance somewhere else (end of the list, or an auto folder).
      // Keeping the layout consistent here preserves the instance's folder
      // and slot. Direct assignment mirrors the base `instanceGroupsSet`
      // (parse + assign); the swap preserves the structure, so re-parsing
      // would add nothing.
      const migratedGroups = migrateInstanceGroupLayout(this.groups, from, to)
      if (migratedGroups) {
        this.groups = migratedGroups
      }
      if (path.value === from) {
        selectionRemap = { from, to }
        path.value = to
        instanceSelectionMoveBus.emit({ from, to })
      }
    }
  })
  const userContext = inject(kUserContext)
  const userProfile = userContext?.userProfile

  const instances = computed(() => {
    const list = state.value?.instances ?? []
    const isOffline = userProfile?.value?.authority && userProfile?.value?.authority !== AUTHORITY_MICROSOFT
    if (isOffline) {
      return list.filter(i => i.edition !== 'bedrock')
    }
    return list
  })

  const allInstances = computed(() => state.value?.instances ?? [])
  const linkedDirectories = computed(() => state.value?.linkedDirectories ?? [])

  const duplicateInstanceNames = computed<ReadonlySet<string>>(() => {
    const counts = new Map<string, number>()
    for (const inst of allInstances.value) {
      const key = (inst.name || '').trim().toLowerCase()
      if (!key) continue
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const dupes = new Set<string>()
    for (const [key, count] of counts.entries()) {
      if (count > 1) dupes.add(key)
    }
    return dupes
  })

  const getInstanceDuplicateFolder = (instance?: { path: string; name?: string }): string | undefined => {
    if (!instance) return undefined
    const key = (instance.name || '').trim().toLowerCase()
    if (!key || !duplicateInstanceNames.value.has(key)) return undefined
    const norm = (p: string) => {
      const slash = p.replace(/\\/g, '/').replace(/\/+$/, '')
      return /^[a-zA-Z]:/.test(slash) ? slash.toLowerCase() : slash
    }
    const instNorm = norm(instance.path)
    for (const dir of linkedDirectories.value) {
      const dirNorm = norm(dir.path)
      if (instNorm === dirNorm || instNorm.startsWith(`${dirNorm}/`)) {
        return dir.name
      }
    }
    // Default layout (.../instances/<Name>, .../server_instances/<Name>): the
    // parent component is the generic root folder ("instances",
    // "server_instances", ...) and carries no distinguishing information —
    // an "(instances)" suffix helped nobody. Use the instance's own folder
    // name when it differs from the display name (colliding folders get a
    // numeric suffix), otherwise no suffix at all.
    const parts = instance.path.replace(/\\/g, '/').replace(/\/+$/, '').split('/').filter(Boolean)
    const own = parts[parts.length - 1]
    if (own && own.toLowerCase() !== key) return own
    return undefined
  }

  const migrationBus = useEventBus<{ oldRoot: string; newRoot: string }>('migration')

  migrationBus.once((e) => {
    _path.value = _path.value.replace(e.oldRoot, e.newRoot)
  })

  async function edit(options: EditInstanceOptions & { instancePath: string }) {
    await editInstance({
      ...options,
      env: {
        ...(options.env ? JSON.parse(JSON.stringify(options.env)) : undefined),
      },
      // Keep `null` (the IPC-safe "reset to global" marker) intact instead of
      // collapsing it back to `undefined` — Electron IPC would drop the latter
      // and the resolution override would never be removed from instance.json.
      resolution: options.resolution ? JSON.parse(JSON.stringify(options.resolution)) : options.resolution,
    })
  }
  async function remove(instancePath: string, deleteData = true, savesAction?: 'moveToShared' | 'delete') {
    const index = instances.value.findIndex(i => i.path === instancePath)
    const lastSelected = path.value
    await deleteInstance(instancePath, deleteData, savesAction)
    if (instancePath === lastSelected) {
      path.value = instances.value[Math.max(index - 1, 0)]?.path ?? ''
    }
    return allInstances.value.length === 0
  }
  watch(state, async (newVal, oldVal) => {
    if (!newVal) return
    if (!oldVal) {
      // initialize
      const lastSelectedPath = _path.value

      const selectDefault = async () => {
        // Select the first instance
        const defaultPath = instances.value[0]?.path ?? ''
        _path.value = defaultPath
      }

      if (lastSelectedPath) {
        // Validate the last selected path
        if (!instances.value.some(i => i.path === lastSelectedPath)) {
          await selectDefault()
        } else {
          const badInstance = await validateInstancePath(lastSelectedPath)
          if (badInstance) {
            await selectDefault()
          }
        }
      } else {
        // No selected, try to select the first instance
        await selectDefault()
      }

      path.value = _path.value
      initialized.value = true
    }
  })
  watch(path, (newPath, oldPath) => {
    // A rename remap keeps the same instance selected; only a real switch
    // counts as an instance-switch journey action.
    const isMoveRemap = !!selectionRemap && selectionRemap.from === oldPath && selectionRemap.to === newPath
    selectionRemap = undefined
    if (initialized.value && oldPath && newPath && newPath !== oldPath && !isMoveRemap) {
      uiJourney.recordAction('instance.switch')
    }
    if (newPath !== _path.value) {
      // save to local storage
      _path.value = newPath
    }
    if (!newPath) return
    // Selecting instances rapidly should not enqueue a disk-backed edit for
    // every intermediate selection. The access timestamp is informational;
    // refreshing it once per minute preserves its meaning while avoiding
    // repeated IPC + instance.json writes during quick navigation.
    const selected = state.value?.all[newPath]
    const now = Date.now()
    if (selected && now - (selected.lastAccessDate || 0) < 60_000) return
    void editInstance({
      instancePath: newPath,
      lastAccessDate: now,
    }).catch(() => {
      // Selection must remain responsive if this non-critical timestamp
      // update fails; the next selection after the throttle window retries.
    })
  })

  watch(instances, (newInstances) => {
    if (initialized.value && ready.value && !newInstances.some(i => i.path === path.value)) {
      if (newInstances.length > 0) {
        path.value = newInstances[0].path
      } else {
        path.value = ''
      }
    }
  })

  const ready = computed(() => state.value !== undefined)
  const minecraftReleaseTimes = useMinecraftReleaseTimes(() => autoGroupConfig.value.strategy === 'version')
  const persistedGroups = computed(() => state.value?.groups ?? [])
  const groups = computed(() => {
    const rawGroups = persistedGroups.value
    const isOffline = userProfile?.value?.authority && userProfile?.value?.authority !== AUTHORITY_MICROSOFT
    if (isOffline && state.value) {
      const all = state.value.all
      return rawGroups.map(item => {
        if (typeof item === 'string') {
          const inst = all[item]
          if (inst && inst.edition === 'bedrock') {
            return null
          }
          return item
        } else {
          const filtered = item.instances.filter(instPath => {
            const inst = all[instPath]
            return !(inst && inst.edition === 'bedrock')
          })
          if (filtered.length === 0) return null
          return { ...item, instances: filtered }
        }
      }).filter((v): v is InstanceOrGroupData => v !== null)
    }
    return rawGroups
  })
  const groupsSet = (groups: InstanceOrGroupData[]) => {
    state.value?.instanceGroupsSet(groups)
  }
  return {
    selectedInstance: path,
    groups,
    persistedGroups,
    minecraftReleaseTimes,
    groupsSet,
    ready,
    instances,
    allInstances,
    linkedDirectories,
    getInstanceDuplicateFolder,
    isValidating,
    error,
    edit,
    remove,
  }
}
