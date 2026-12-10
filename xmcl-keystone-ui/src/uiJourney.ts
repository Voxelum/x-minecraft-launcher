import type { RendererEventTelemetry } from '@xmcl/runtime-api'

const MAX_JOURNEY_STEPS = 40
const MAX_PATH_LENGTH = 512
const MAX_ACTIONS_LENGTH = 512

export function normalizeJourneyRoute(path: string): string {
  const clean = (path || '/').split('?')[0].split('#')[0].replace(/\/+$/, '') || '/'
  if (clean === '/') return 'home'
  if (clean === '/save') return 'save'
  if (clean === '/mods') return 'mods'
  if (clean === '/resourcepacks') return 'resourcepacks'
  if (clean === '/shaderpacks') return 'shaderpacks'
  if (clean === '/blueprints') return 'blueprints'
  if (clean === '/base-setting') return 'instance-setting'
  if (clean === '/setting') return 'setting'
  if (clean === '/me') return 'me'
  if (clean === '/multiplayer') return 'multiplayer'
  if (clean === '/store') return 'store'
  if (clean.startsWith('/store/modrinth/')) return 'store:modrinth'
  if (clean.startsWith('/store/curseforge/')) return 'store:curseforge'
  if (clean.startsWith('/store/ftb/')) return 'store:ftb'
  return 'other'
}

export function normalizeJourneyAction(actionName: string): string | undefined {
  const trimmed = actionName.trim()
  if (!trimmed) return undefined
  const stripped = trimmed.startsWith('user_action.') ? trimmed.slice('user_action.'.length) : trimmed
  return /^[a-z0-9_.:-]{1,48}$/i.test(stripped) ? stripped : undefined
}

export interface UiJourneyTracker {
  recordRoute(path: string): void
  recordAction(actionName: string): void
  flush(reason?: 'beforeunload' | 'batch' | 'manual'): Promise<boolean>
  reset(): void
}

export function createUiJourneyTracker(
  sendEvent: (event: RendererEventTelemetry) => Promise<void> | void,
  now: () => number = () => Date.now(),
): UiJourneyTracker {
  let steps: string[] = []
  let actions = new Map<string, number>()
  let lastRoute = ''
  let seq = 0
  let startedAt = now()
  let totalStepsInBatch = 0

  const hasData = () => steps.length > 0 || actions.size > 0

  const serializeActions = () => {
    const parts: string[] = []
    for (const [key, count] of actions.entries()) {
      parts.push(`${key}:${count}`)
    }
    return parts.join(',').slice(0, MAX_ACTIONS_LENGTH)
  }

  const flush = async (reason: 'beforeunload' | 'batch' | 'manual' = 'manual') => {
    if (!hasData()) return false
    seq += 1
    const durationMs = Math.max(0, now() - startedAt)
    const event: RendererEventTelemetry = {
      name: 'ui-journey',
      properties: {
        seq,
        reason,
        path: steps.join('>').slice(0, MAX_PATH_LENGTH),
        actions: serializeActions(),
        lastRoute: lastRoute || 'unknown',
        stepCount: totalStepsInBatch,
        actionCount: Array.from(actions.values()).reduce((sum, n) => sum + n, 0),
      },
      measurements: {
        durationMs,
      },
    }
    steps = []
    actions = new Map()
    totalStepsInBatch = 0
    startedAt = now()
    await sendEvent(event)
    return true
  }

  return {
    recordRoute(path: string) {
      const normalized = normalizeJourneyRoute(path)
      if (normalized === lastRoute && steps.length > 0) {
        return
      }
      lastRoute = normalized
      steps.push(normalized)
      totalStepsInBatch += 1
      if (steps.length >= MAX_JOURNEY_STEPS) {
        void flush('batch')
      }
    },
    recordAction(actionName: string) {
      const normalized = normalizeJourneyAction(actionName)
      if (!normalized) return
      actions.set(normalized, (actions.get(normalized) ?? 0) + 1)
    },
    flush,
    reset() {
      steps = []
      actions = new Map()
      lastRoute = ''
      seq = 0
      totalStepsInBatch = 0
      startedAt = now()
    },
  }
}

let journeyEnabled = true

export const uiJourney = createUiJourneyTracker(async (event) => {
  if (!journeyEnabled) return
  if (typeof rendererTelemetry === 'undefined' || !rendererTelemetry.trackEvent) return
  try {
    await rendererTelemetry.trackEvent(event)
  } catch (error) {
    console.warn('Failed to send ui-journey telemetry', error)
  }
})

export function setUiJourneyEnabled(value: boolean) {
  journeyEnabled = value
}
