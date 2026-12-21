import { uiJourney } from '@/uiJourney'
import { useEventBus, useLocalStorage } from '@vueuse/core'
import type { EditInstanceOptions, Instance, InstanceDataWithTime } from '@xmcl/instance'
import { InstanceGroupDataOrStringArray, InstanceServiceKey, InstanceState, AUTHORITY_MICROSOFT } from '@xmcl/runtime-api'
import { InjectionKey, inject } from 'vue'
import { useService } from './service'
import { useState } from './syncableState'
import { InstanceOrGroupData } from './instanceGroup'
import { autoGroupConfig, reconcileInstanceGroups } from './instanceAutoGroup'
import { kUserContext } from './user'
import { useMinecraftReleaseTimes } from './version'
import { useInstanceLayoutPreferences } from './uiLayout'

export const kInstances: InjectionKey<ReturnType<typeof useInstances>> = Symbol('Instances')

/**
 * Hook of a view of all instances & some deletion/selection functions
 */
export function useInstances() {
  const { getSharedInstancesState, editInstance, deleteInstance, validateInstancePath } = useService(InstanceServiceKey)
  const { initializeInstance } = useInstanceLayoutPreferences()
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
    const parts = instance.path.replace(/\\/g, '/').replace(/\/+$/, '').split('/').filter(Boolean)
    if (parts.length >= 3 && parts[parts.length - 2].toLowerCase() === 'instances') {
      return parts[parts.length - 3]
    }
    return parts.length >= 2 ? parts[parts.length - 2] : instance.path
  }

  const _path = useLocalStorage('selectedInstancePath', '' as string)
  const path = ref('')
  // Guard against `watch(instances)` clobbering the restored selection before
  // the async `watch(state)` initializer has finished. Without this, the
  // instances list populates (synchronously) while `path` is still empty,
  // causing the first instance to be selected and persisted over the real
  // last-selected instance.
  const initialized = ref(false)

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
  async function remove(instancePath: string, deleteData = true) {
    const index = instances.value.findIndex(i => i.path === instancePath)
    const lastSelected = path.value
    await deleteInstance(instancePath, deleteData)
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
    if (initialized.value && oldPath && newPath && newPath !== oldPath) {
      uiJourney.recordAction('instance.switch')
    }
    if (newPath !== _path.value) {
      // save to local storage
      _path.value = newPath
    }
    if (!newPath) return
    editInstance({
      instancePath: newPath,
      lastAccessDate: Date.now(),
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

  // The sidebar and My Stuff can mount before or after the shared state arrives.
  // Migrate once here, never committing a legacy layout over the reconciled one.
  watch([allInstances, minecraftReleaseTimes, ready], ([list, times, isReady], [previous, previousTimes, wasReady]) => {
    if (!isReady || (!list.length && !previous?.length)) return
    let layout = persistedGroups.value
    if (!previous?.length && list.length) {
      try {
        const legacy = localStorage.getItem('instanceGroup')
        if (legacy !== null) {
          if (!layout.length) layout = InstanceGroupDataOrStringArray.parse(JSON.parse(legacy))
          localStorage.removeItem('instanceGroup')
        }
      } catch {
        // Unavailable storage or malformed legacy data must not hide instances.
      }
    }
    const refreshVersionOrder = !!times && (!wasReady || times !== previousTimes)
    groupsSet(reconcileInstanceGroups(layout, list, autoGroupConfig.value, times, refreshVersionOrder))
  }, { immediate: true })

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
