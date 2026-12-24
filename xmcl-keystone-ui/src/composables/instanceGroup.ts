import { injection } from '@/util/inject'
import { get } from '@vueuse/core'
import { InstanceGroupData, InstanceGroupDataOrString } from '@xmcl/runtime-api'
import type { MaybeRef } from 'vue'
import { onMounted, ref, watch } from 'vue'
import { kInstances } from './instances'
import { kTheme } from './theme'
import { autoGroupConfig, reconcileInstanceGroups } from './instanceAutoGroup'

export enum OverState {
  TopQuad, // top 1/4
  Middle, // middle 1/2
  BottomQuad, // bottom 1/4
}

export type InstanceOrGroupData = InstanceGroupDataOrString

/**
 * Replace an instance path in the saved sidebar layout, keeping its exact
 * position (top-level entry index or membership index inside its folder).
 * A managed-root rename emits `instanceMove`, and the migrated
 * `instanceGroupsSet` arrives as a separate sync message — without this,
 * the reconcile pass (which watches `instances`) can run in between, treat
 * the old path as a deletion and refile the instance somewhere else.
 * Returns `undefined` when the path is not found, so callers can skip the
 * assignment.
 */
export function migrateInstanceGroupLayout(
  groups: InstanceOrGroupData[],
  from: string,
  to: string,
): InstanceOrGroupData[] | undefined {
  let touched = false
  const next = groups.map((item): InstanceOrGroupData => {
    if (typeof item === 'string') {
      if (item === from) {
        touched = true
        return to
      }
      return item
    }
    const idx = item.instances.indexOf(from)
    if (idx === -1) return item
    touched = true
    const instances = [...item.instances]
    instances[idx] = to
    return { ...item, instances }
  })
  return touched ? next : undefined
}

/**
 * Global flag indicating whether an instance (or instance-group) is currently
 * being dragged. Used by the sidebar scroll container to enable mouse-wheel
 * scrolling while a drag is in progress (native HTML5 drag-and-drop does not
 * scroll containers automatically). See gh #1396.
 */
export const isDraggingInstance = ref(false)

const EXPANDED_GROUPS_STORAGE_KEY = 'sidebar:expandedGroups'

function readExpandedGroups(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(EXPANDED_GROUPS_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

/**
 * Shared map of expanded sidebar folder ids (group id -> true). A module-level
 * ref, like `isDraggingInstance`, so the folder items and the scroll-to-selected
 * logic read and write the same reactive state: programmatically expanding a
 * folder (e.g. to reveal a newly grouped instance) must reach the rendered
 * folder, which per-component `useLocalStorage` refs cannot do.
 */
export const expandedSidebarGroups = ref<Record<string, boolean>>(readExpandedGroups())

watch(expandedSidebarGroups, (value) => {
  try {
    localStorage.setItem(EXPANDED_GROUPS_STORAGE_KEY, JSON.stringify(value))
  } catch {
  }
}, { deep: true, flush: 'sync' })

export function useSidebarGroupExpansion() {
  const isGroupExpanded = (id: string) => expandedSidebarGroups.value[id] === true

  const setGroupExpanded = (id: string, expanded: boolean) => {
    if (isGroupExpanded(id) === expanded) return
    const next = { ...expandedSidebarGroups.value }
    if (expanded) {
      next[id] = true
    } else {
      delete next[id]
    }
    expandedSidebarGroups.value = next
  }

  const toggleGroupExpanded = (id: string) => {
    setGroupExpanded(id, !isGroupExpanded(id))
  }

  return { isGroupExpanded, setGroupExpanded, toggleGroupExpanded }
}

export function useGroupDragDropState(emit: (event: 'arrange' | 'group' | 'drop-save', data: any) => void, inside?: MaybeRef<boolean | undefined>) {
  const dragging = ref(false)
  const dragover = ref(0)
  const overState = ref(undefined as OverState | undefined)
  const getOverState = (e: DragEvent, half = get(inside)) => {
    // determine if this is drag on top 1/4 or bottom 1/4 of the target
    let state = undefined as OverState | undefined
    const rect = (e.target as HTMLElement).getBoundingClientRect()

    const y = e.clientY - rect.top
    const height = rect.height
    if (half) {
      if (y < height / 2) {
        state = OverState.TopQuad
      } else {
        state = OverState.BottomQuad
      }
    } else {
      if (y < (height / 5 * 2)) {
        state = OverState.TopQuad
      } else if (y > (height / 5 * 4)) {
        state = OverState.BottomQuad
      } else {
        state = OverState.Middle
      }
    }

    return state
  }

  const onDragEnd = (e: DragEvent) => {
    dragging.value = false
    overState.value = undefined
    isDraggingInstance.value = false
  }

  const onDragEnter = (e: DragEvent) => {
    if (e.dataTransfer?.items[0].type === 'instance') {
      dragover.value += 1
    }
  }

  const onDragOver = (e: DragEvent) => {
    const hasGroup = e.dataTransfer?.items[1]?.type === 'group' || e.dataTransfer?.items[0]?.type === 'group'
    overState.value = getOverState(e, !!hasGroup || dragging.value)
  }

  const onDragLeave = () => {
    dragover.value += -1
    if (dragover.value <= 0) {
      dragover.value = 0
      overState.value = undefined
    }
  }

  const onDrop = (e: DragEvent) => {
    let targetPath = e.dataTransfer!.getData('instance')
    const groupPath = e.dataTransfer?.getData('group')
    if (groupPath) {
      targetPath = JSON.parse(groupPath)
    }
    const savePath = e.dataTransfer?.getData('save')
    const topHalf = overState.value
    if (targetPath) {
      if (topHalf === OverState.TopQuad) {
        emit('arrange', { targetPath, previous: true })
      } else if (topHalf === OverState.BottomQuad) {
        emit('arrange', { targetPath, previous: false })
      } else {
        emit('group', targetPath)
      }
    } else if (savePath) {
      // emit('drop-save', props.instance.path, savePath)
    }
    dragging.value = false
    dragover.value = 0
    overState.value = undefined
    isDraggingInstance.value = false
  }
  return {
    onDragEnd,
    onDragEnter,
    onDragOver,
    onDragLeave,
    onDrop,
    dragging,
    dragover,
    overState,
  }
}

export function useInstanceGroupDefaultColor() {
  const { isDark } = injection(kTheme)
  return computed(() => {
    const defaultColor = isDark.value ? '#3e3e3e66' : '#bcbcbc66'
    return defaultColor
  })
}

/**
 * The pure grouping mutation operations. Does not install the reconciliation
 * watcher / migration hooks, so it is safe to call from multiple places (e.g.
 * the sidebar item context menu) without duplicating side effects.
 */
export function useInstanceGroupOps() {
  const { groups: groupsData, persistedGroups, groupsSet } = injection(kInstances)

  const isEqualGroup = (a: InstanceOrGroupData, b: InstanceOrGroupData) => {
    if (typeof a === 'string') {
      return typeof b === 'string' && a === b
    }
    return typeof b !== 'string' && a.id === b.id
  }

  const cloneGroups = (source: InstanceOrGroupData[]) =>
    source.map((item) => (typeof item === 'string' ? item : { ...item, instances: [...item.instances] }))

  const group = (from: string, to: InstanceOrGroupData) => {
    if (isEqualGroup(from, to)) return
    // Mutate persistedGroups so hidden Bedrock memberships are preserved when offline.
    const data = cloneGroups(persistedGroups.value)
    const newOrders = [] as InstanceOrGroupData[]

    for (let i = 0; i < data.length; i++) {
      const current = data[i]
      if (typeof current === 'string') {
        if (isEqualGroup(current, to)) {
          newOrders.push({ id: crypto.getRandomValues(new Uint32Array(2))[0].toString(16), name: '', color: '', instances: [current, from] })
        } else if (!isEqualGroup(current, from)) {
          newOrders.push(current)
        }
      } else {
        const newInstances = [] as string[]
        for (const cur of current.instances) {
          if (!isEqualGroup(cur, from)) {
            newInstances.push(cur)
          }
        }
        current.instances = newInstances

        if (isEqualGroup(current, to)) {
          current.instances.push(from)
        }

        if (current.instances.length > 0) {
          newOrders.push(current)
        }
      }
    }

    groupsSet(newOrders)
  }

  const move = (from: InstanceOrGroupData, to: InstanceOrGroupData, previous?: boolean) => {
    if (isEqualGroup(from, to)) return
    // move a group or a instance around
    const data = cloneGroups(persistedGroups.value)
    const pivot = typeof to === 'string' ? to : to.id
    const newOrders = [] as InstanceOrGroupData[]

    for (let i = 0; i < data.length; i++) {
      const current = data[i]
      if (typeof current === 'string') {
        // move a group or inst to another inst
        if (previous) {
          if (current === pivot) {
            newOrders.push(from)
          }
        }
        if (!isEqualGroup(current, from)) {
          newOrders.push(current)
        }
        if (!previous) {
          if (current === pivot) {
            newOrders.push(from)
          }
        }
      } else {
        if (typeof from === 'string') {
          const newInstances = [] as string[]
          for (let j = 0; j < current.instances.length; j++) {
            const cur = current.instances[j]
            if (cur === pivot) {
              if (previous) {
                newInstances.push(from)
              }
            }
            if (cur !== from) {
              newInstances.push(cur)
            }
            if (!previous) {
              if (cur === pivot) {
                newInstances.push(from)
              }
            }
          }
          current.instances = newInstances
        }

        if (previous) {
          if (current.id === pivot) {
            newOrders.push(from)
          }
        }
        if (!isEqualGroup(current, from) && current.instances.length > 0) {
          newOrders.push(current)
        }
        if (!previous) {
          if (current.id === pivot) {
            newOrders.push(from)
          }
        }
      }
    }

    groupsSet(newOrders)
  }

  const edit = (id: string, changes: Partial<Omit<InstanceGroupData, 'id' | 'instances'>>) => {
    const data = persistedGroups.value
    const newOrders = data.map(item => {
      if (typeof item !== 'string' && item.id === id) {
        return { ...item, ...changes }
      }
      return item
    })
    groupsSet(newOrders)
  }

  const removeFromGroup = (instancePath: string, groupId: string) => {
    const data = persistedGroups.value
    const newOrders = [] as InstanceOrGroupData[]
    for (const item of data) {
      if (typeof item === 'string') {
        newOrders.push(item)
      } else if (item.id === groupId) {
        const remaining = item.instances.filter((p) => p !== instancePath)
        if (remaining.length > 0) {
          newOrders.push({ ...item, instances: remaining })
        }
        newOrders.push(instancePath)
      } else {
        newOrders.push(item)
      }
    }
    groupsSet(newOrders)
  }

  /**
   * Create a brand new group that contains only the given instance. The
   * instance is removed from wherever it currently lives (top-level or another
   * group) and a new named group is placed where it used to be.
   */
  const createGroup = (from: string, name: string, color = '') => {
    const data = persistedGroups.value
    const newGroup: InstanceGroupData = {
      id: crypto.getRandomValues(new Uint32Array(2))[0].toString(16),
      name,
      color,
      instances: [from],
    }
    const newOrders = [] as InstanceOrGroupData[]
    let inserted = false
    for (const current of data) {
      if (typeof current === 'string') {
        if (current === from) {
          newOrders.push(newGroup)
          inserted = true
        } else {
          newOrders.push(current)
        }
      } else {
        const newInstances = current.instances.filter(i => i !== from)
        if (newInstances.length > 0) {
          newOrders.push({ ...current, instances: newInstances })
        }
      }
    }
    if (!inserted) {
      newOrders.push(newGroup)
    }
    groupsSet(newOrders)
  }

  return {
    groups: groupsData,
    persistedGroups,
    groupsSet,
    move,
    group,
    edit,
    createGroup,
    removeFromGroup,
  }
}

export function useInstanceGroup() {
  const { instances, allInstances, ready, persistedGroups, minecraftReleaseTimes, groupsSet } = injection(kInstances)
  const ops = useInstanceGroupOps()

  onMounted(() => {
    try {
      const v: InstanceOrGroupData[] = JSON.parse(localStorage.getItem('instanceGroup')!)
      if (Array.isArray(v)) {
        groupsSet(v)
        localStorage.removeItem('instanceGroup')
      }
    } catch {

    }
  })

  watch([allInstances ?? instances, minecraftReleaseTimes, ready], ([instances, times, isReady], [, previousTimes, wasReady]) => {
    if (!isReady) { return }
    // Reconcile the saved layout, not the sidebar view that can hide Bedrock paths.
    const refreshVersionOrder = !!times && (!wasReady || times !== previousTimes)
    groupsSet(reconcileInstanceGroups(persistedGroups.value, instances, autoGroupConfig.value, times, refreshVersionOrder))
  }, { immediate: true })

  return ops
}

