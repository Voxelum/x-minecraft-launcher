import { computed, ref } from 'vue'
import { LaunchServiceKey } from '@xmcl/runtime-api'
import { useService } from './service'

/**
 * Tracks PIDs of running standalone server processes, keyed by game
 * directory. The launch coordinator only tracks client launches — dedicated
 * servers start through `LaunchService.launchServerPack` — so the sidebar
 * needs its own view of running processes. Module-level singleton: the
 * LaunchService subscriptions are established exactly once on first use and
 * intentionally outlive the component that triggered them.
 */
const runningServerPids = ref(new Map<string, number>())
let tracking = false

function startTracking() {
  if (tracking) return
  tracking = true
  const service = useService(LaunchServiceKey)
  void service.getGameProcesses()
    .then((processes) => {
      const next = new Map<string, number>()
      for (const process of processes) {
        if (process.side === 'server' && process.options.gameDirectory) {
          next.set(process.options.gameDirectory, process.pid)
        }
      }
      runningServerPids.value = next
    })
    .catch(() => undefined)
  service.on('minecraft-start', (event) => {
    if (event.side !== 'server' || !event.gameDirectory) return
    runningServerPids.value = new Map(runningServerPids.value).set(event.gameDirectory, event.pid)
  })
  service.on('minecraft-exit', (event) => {
    if (event.side !== 'server' || !event.gameDirectory) return
    const next = new Map(runningServerPids.value)
    if (next.get(event.gameDirectory) === event.pid) next.delete(event.gameDirectory)
    runningServerPids.value = next
  })
}

/** True when a standalone server rooted at `path` currently has a running process. */
export function useRunningServers() {
  startTracking()
  const isServerRunning = (path: string) => runningServerPids.value.has(path)
  const launchingCount = computed(() => launchingServers.value.size)
  return { isServerRunning, launchingCount }
}

/**
 * Game directories whose dedicated-server launch is still in the pre-spawn
 * phase (pack setup, downloads, argument generation). The spawned process is
 * only tracked once it exists, so this fills the gap between clicking launch
 * and the process appearing — e.g. for the quit confirmation dialog.
 */
const launchingServers = ref(new Set<string>())

/** Marks a server launch as in progress; cleared by `unmarkServerLaunching`. */
export function markServerLaunching(path: string) {
  if (launchingServers.value.has(path)) return
  launchingServers.value = new Set(launchingServers.value).add(path)
}

export function unmarkServerLaunching(path: string) {
  if (!launchingServers.value.has(path)) return
  const next = new Set(launchingServers.value)
  next.delete(path)
  launchingServers.value = next
}

/** True when a pre-spawn launch or provisioning is in flight for `path`. */
export function isServerLaunching(path: string): boolean {
  return launchingServers.value.has(path)
}
