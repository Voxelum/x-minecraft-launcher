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
  const { getSharedInstancesState, persistInstanceGroups, editInstance, deleteInstance, validateInstancePath } = useService(InstanceServiceKey)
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
  // instanceRestore arrives before commit or rollback is final. Wait for the
  // lease-release broadcast before selecting an instance or reconciling groups.
  const settled = computed(() => !!state.value && !state.value.restorePending)
  watch(settled, async (canSelect) => {
    if (canSelect && !initialized.value) {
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

  watch([instances, settled], ([newInstances, canSelect]) => {
    if (initialized.value && canSelect && !newInstances.some(i => i.path === path.value)) {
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
    // The persisted layout can contain unavailable or account-filtered paths.
    // Never render a clickable item unless it resolves to a visible instance.
    const visible = new Set(instances.value.map(i => i.path))
    const result: InstanceOrGroupData[] = []
    for (const item of persistedGroups.value) {
      if (typeof item === 'string') {
        if (visible.has(item)) result.push(item)
      } else {
        const paths = item.instances.filter(path => visible.has(path))
        if (paths.length) result.push({ ...item, instances: paths })
      }
    }
    return result
  })
  const groupsSet = async (groups: InstanceOrGroupData[]) => {
    try {
      // The preload forwards mutations through an asynchronous IPC call.
      await state.value?.instanceGroupsSet(groups)
    } catch (e) {
      console.warn('Failed to update instance groups', e)
    }
  }

  // Group broadcasts and service replies travel independently. A release-time
  // update before the first broadcast must reuse the pending manual layout.
  let pending: { base: InstanceOrGroupData[]; layout: InstanceOrGroupData[] } | undefined
  let legacy: { source: string; layout?: InstanceOrGroupData[] } | undefined
  let revision = 0
  // Remember only metadata actually used for reconciliation. A lease release
  // alone must not sort a version folder the user has rearranged.
  let appliedTimes: ReadonlyMap<string, number> | undefined
  watch([allInstances, minecraftReleaseTimes, settled], async ([list, times, isReady], [previous, , wasReady]) => {
    const current = ++revision
    if (!isReady || (!list.length && !previous?.length)) return
    const base = persistedGroups.value
    let layout = pending?.base === base ? pending.layout : base
    if ((!wasReady || !previous?.length) && list.length) {
      try {
        const source = localStorage.getItem('instanceGroup')
        legacy = source === null ? undefined : { source }
        if (legacy && !layout.length) {
          layout = InstanceGroupDataOrStringArray.parse(JSON.parse(legacy.source))
          legacy.layout = layout
        }
      } catch {
        legacy = undefined
      }
    }
    const refreshVersionOrder = !!times && times !== appliedTimes
    const next = reconcileInstanceGroups(layout, list, autoGroupConfig.value, times, refreshVersionOrder)
    appliedTimes = times
    if (!legacy || !list.length) {
      pending = pending?.base === base && list.length ? { base, layout: next } : undefined
      // In particular, undoPublish already restored the original registry.
      if (JSON.stringify(next) !== JSON.stringify(base)) await groupsSet(next)
      return
    }
    pending = { base, layout: next }
    const { source } = legacy
    try {
      const saved = await persistInstanceGroups(next, legacy.layout)
      if (saved && current === revision && localStorage.getItem('instanceGroup') === source) {
        localStorage.removeItem('instanceGroup')
        legacy = undefined
      }
    } catch {
      // Keep the only migration source on IPC, registry or storage failure.
    }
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
