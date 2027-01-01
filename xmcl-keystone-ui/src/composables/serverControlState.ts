import { computed, onScopeDispose, ref, watch } from 'vue'
import type { Ref } from 'vue'

/**
 * Transient server-control UI state that must outlive unmounts of the
 * dedicated-server page. A graceful stop (plus its force-stop escape hatch)
 * and an in-page server-files install keep running while the user visits
 * another tab, where the component is unmounted; component-local refs reset
 * there and the controls silently lose their in-flight state. Module-level
 * singleton keyed by game directory, following the runningServers registry
 * pattern.
 */
export interface ServerControlEntry {
  /** A stop is in flight (button loading, launch gated). */
  stopping: boolean
  /** The graceful-stop grace period elapsed; offer the process kill. */
  forceStopVisible: boolean
  /** Server files provisioning is running in this page's flow. */
  installing: boolean
}

const DEFAULT_ENTRY: ServerControlEntry = {
  stopping: false,
  forceStopVisible: false,
  installing: false,
}

const FORCE_STOP_GRACE_MS = 5_000

const serverControlState = ref(new Map<string, ServerControlEntry>())
const forceStopTimers = new Map<string, ReturnType<typeof setTimeout>>()

function entryFor(path: string): ServerControlEntry {
  return serverControlState.value.get(path) ?? DEFAULT_ENTRY
}

function patch(path: string, changes: Partial<ServerControlEntry>) {
  const next = new Map(serverControlState.value)
  next.set(path, { ...entryFor(path), ...changes })
  serverControlState.value = next
}

/**
 * Per-instance control state for the mounted server page. The returned
 * writable computeds keep the existing `x.value = ...` call sites working
 * while storing into the module-level map, so state survives remounts.
 */
export function useServerControlState(path: Ref<string>, instance: Ref<{ instanceType?: string; creationDate: number }>) {
  let generation = 0
  const invalidate = () => { generation++ }
  watch(path, invalidate, { flush: 'sync' })
  onScopeDispose(invalidate)
  // Even switching away and back must not resume an automatic launch.
  function captureServer() {
    const current = generation
    const created = instance.value.creationDate
    return () => current === generation && instance.value.instanceType === 'serverInstance' && instance.value.creationDate === created
  }
  const entry = computed(() => serverControlState.value.get(path.value) ?? DEFAULT_ENTRY)
  const serverStopping = computed({
    get: () => entry.value.stopping,
    set: (value: boolean) => patch(path.value, { stopping: value }),
  })
  const forceStopVisible = computed({
    get: () => entry.value.forceStopVisible,
    set: (value: boolean) => patch(path.value, { forceStopVisible: value }),
  })
  const serverInstalling = computed(() => entry.value.installing)
  function beginInstall() {
    const target = path.value
    patch(target, { installing: true })
    return () => {
      if (entryFor(target).installing) patch(target, { installing: false })
    }
  }

  /** Offer the force stop after the grace period, even across unmounts. */
  function scheduleForceStop() {
    const target = path.value
    const existing = forceStopTimers.get(target)
    if (existing) clearTimeout(existing)
    forceStopTimers.set(target, setTimeout(() => {
      forceStopTimers.delete(target)
      patch(target, { forceStopVisible: true })
    }, FORCE_STOP_GRACE_MS))
  }

  /** Drop the pending grace period and the escape hatch. */
  function cancelForceStop() {
    const target = path.value
    const existing = forceStopTimers.get(target)
    if (existing) clearTimeout(existing)
    forceStopTimers.delete(target)
    patch(target, { forceStopVisible: false })
  }

  return { serverStopping, forceStopVisible, serverInstalling, beginInstall, captureServer, scheduleForceStop, cancelForceStop }
}

/** Forget entries (and pending timers) of instances that no longer exist. */
export function pruneServerControlState(knownPaths: string[]) {
  const next = new Map(serverControlState.value)
  const stale = [...next.keys()].filter((key) => !knownPaths.includes(key))
  for (const key of stale) {
    const existing = forceStopTimers.get(key)
    if (existing) clearTimeout(existing)
    forceStopTimers.delete(key)
    next.delete(key)
  }
  serverControlState.value = next
}