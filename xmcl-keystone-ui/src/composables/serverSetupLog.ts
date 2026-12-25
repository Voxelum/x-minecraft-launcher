import { ref } from 'vue'
import { LaunchServiceKey } from '@xmcl/runtime-api'
import { useService } from './service'

// Same lifetime rules as runningServers: a module-level singleton so the
// pre-spawn provisioning log survives component remounts (tab/instance
// switches) instead of dying with the page that started it.
const SETUP_LOG_LIMIT = 256 * 1024

const setupOutputByDirectory = ref(new Map<string, string>())
let tracking = false

function startTracking() {
  if (tracking) return
  tracking = true
  const service = useService(LaunchServiceKey)
  service.on('server-setup-output', (event) => {
    bufferServerSetupOutput(event.gameDirectory, event.content)
  })
}

/** Append to the per-directory buffer; newest-only, capped like the pane. */
export function bufferServerSetupOutput(gameDirectory: string, content: string) {
  if (!gameDirectory) return
  const next = new Map(setupOutputByDirectory.value)
  next.set(gameDirectory, ((next.get(gameDirectory) ?? '') + content).slice(-SETUP_LOG_LIMIT))
  setupOutputByDirectory.value = next
}

export function getBufferedServerSetupOutput(gameDirectory: string): string {
  return setupOutputByDirectory.value.get(gameDirectory) ?? ''
}

export function clearBufferedServerSetupOutput(gameDirectory: string) {
  if (!setupOutputByDirectory.value.has(gameDirectory)) return
  const next = new Map(setupOutputByDirectory.value)
  next.delete(gameDirectory)
  setupOutputByDirectory.value = next
}

/** Reactive view of the buffered pre-spawn provisioning log. */
export function useServerSetupLog() {
  startTracking()
  return { get: getBufferedServerSetupOutput, clear: clearBufferedServerSetupOutput }
}