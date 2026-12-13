import type { InstallEvent } from '@xmcl/installer'
import { getServiceFailureCategory } from '~/infra/errors'

export interface InstallStageTelemetryResult {
  operationId?: string
  properties: Record<string, string | number | boolean>
  measurements: Record<string, number>
}

export type InstallManifestStage =
  | 'version-json'
  | 'client-jar'
  | 'libraries'
  | 'assets'
  | 'java'
  | 'loader'
  | 'postprocess'
  | 'server-files'
  | 'repair'
  | 'lock'
  | 'other'

export function classifyInstallManifestStage(task: InstallEvent['task']): InstallManifestStage {
  if (task.type === 'java' && task.metadata?.telemetryKind === 'postprocess') {
    return 'postprocess'
  }
  const id = task.id.toLowerCase()
  if (id === 'version-install-lock') return 'lock'
  // Check repair- before assets/libraries so repair-assets classifies as repair, not assets.
  if (id.startsWith('repair-')) return 'repair'
  if (id === 'minecraft-version-json' || id === 'server-version-json') return 'version-json'
  if (id === 'minecraft-client-jar') return 'client-jar'
  if (id === 'minecraft-libraries' || id === 'final-version-libraries' || id === 'server-loader-libraries') {
    return 'libraries'
  }
  if (id === 'minecraft-assets' || id.includes('asset')) return 'assets'
  if (id.includes('java') || id.includes('jre') || id.includes('runtime')) return 'java'
  if (id.startsWith('server-')) return 'server-files'
  if (
    id.includes('forge') ||
    id.includes('neoforge') ||
    id.includes('fabric') ||
    id.includes('quilt') ||
    id.includes('optifine') ||
    id.includes('labymod')
  ) {
    return 'loader'
  }
  return 'other'
}

interface StageTaskState {
  retries: number
  operationId?: string
}

export function createInstallStageTelemetryTracker(
  emit: (result: InstallStageTelemetryResult) => void,
  getOperationId?: () => string | undefined,
  isEnabled: () => boolean = () => true,
) {
  let states = new WeakMap<InstallEvent['task'], StageTaskState>()

  const getState = (task: InstallEvent['task']) => {
    let state = states.get(task)
    if (!state) {
      state = {
        retries: 0,
        operationId: getOperationId?.(),
      }
      states.set(task, state)
    }
    return state
  }

  const tracker = (event: InstallEvent) => {
    if (!isEnabled()) return
    const stage = classifyInstallManifestStage(event.task)
    // Skip internal lock-file write and dedicated postprocess (tracked by install-postprocess)
    if (stage === 'lock' || stage === 'postprocess') return

    const state = getState(event.task)
    if (event.type === 'task-start') {
      if (!state.operationId) {
        state.operationId = getOperationId?.()
      }
      return
    }
    if (event.type === 'file-retry') {
      state.retries += 1
      return
    }
    if (event.type !== 'task-end') return

    const success = !event.error
    const failureCategory = success ? 'none' : getServiceFailureCategory(event.error)
    const fileCount =
      event.task.type === 'files' ? event.task.files.length : 0

    const operationId = state.operationId ?? getOperationId?.()
    states.delete(event.task)
    emit({
      operationId,
      properties: {
        stage,
        taskType: event.task.type,
        success: String(success),
        failureCategory,
      },
      measurements: {
        durationMs: event.duration,
        retries: state.retries,
        fileCount,
      },
    })
  }

  tracker.reset = () => {
    states = new WeakMap()
  }

  return tracker
}
