// Keep funnelTelemetry free of heavy Vue/i18n imports so composables that import it
// stay lightweight and testable without mounting a full Vue i18n context.
export type CriticalFunnelName =
  | 'direct_play'
  | 'local_modpack'
  | 'market_modpack'

export type FunnelStepOutcome =
  | 'started'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'blocked'
  | 'skipped'

export interface FunnelContext {
  funnel: CriticalFunnelName
  flowId: string
  source: string
}

export interface FunnelStepPayload {
  funnel: CriticalFunnelName
  step: string
  outcome: FunnelStepOutcome
  flowId?: string
  source?: string
  reason?: string
  loader?: string
  minecraft?: string
  edition?: string
  durationMs?: number
  extra?: Record<string, string | number | boolean>
}

interface InstanceFlowRecord extends FunnelContext {
  createdAt: number
}

const INSTANCE_FLOW_TTL_MS = 60 * 60 * 1_000
const MAX_INSTANCE_FLOWS = 64
const instanceFlows = new Map<string, InstanceFlowRecord>()
// Fail closed until settings initialize and confirm telemetry is enabled.
let funnelTelemetryEnabled = false
const disableCallbacks = new Set<() => void>()

export function onFunnelTelemetryDisabled(callback: () => void): () => void {
  disableCallbacks.add(callback)
  return () => {
    disableCallbacks.delete(callback)
  }
}

const MINECRAFT_VERSION_PATTERN = /^(?:1\.\d+(?:\.\d+)?(?:-(?:pre|rc)\d+)?|\d{2}w\d{2}[a-z]|2\d\.\d+(?:\.\d+)?(?:-snapshot-\d+)?)$/i

const ALLOWED_ERROR_REASONS = new Set([
  'cancelled',
  'disk-full',
  'permission',
  'download',
  'checksum',
  'unresolved-files',
  'modpack-invalid',
  'invalidModpack',
  'requireModpackAFile',
  'modpackNotFound',
  'launchNoVersionInstalled',
  'launchNoProperJava',
  'launchInvalidJavaPath',
  'launchJavaNoPermission',
  'launchSpawnProcessFailed',
  'launchGeneralException',
  'bedrockInstallFailed',
  'bedrockNotInstalled',
  'bedrockUnsupportedPlatform',
  'InstanceUpstreamError',
  'InstallFileDownloadError',
  'DownloadAggregateError',
  'NetworkException',
  'AbortError',
  'ProcessExitError',
  'ChecksumNotMatchError',
  'UnresolvedInstanceFilesError',
  'timeout',
  'http-error',
  'network-error',
  'parse-error',
])

function isCaseInsensitivePlatform(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.platform === 'string') {
    const p = navigator.platform.toLowerCase()
    return p.includes('win') || p.includes('mac')
  }
  return false
}

function normalizeInstancePath(instancePath: string, caseInsensitive = isCaseInsensitivePlatform()): string {
  const cleaned = instancePath.replaceAll('\\', '/').replace(/\/+$/, '')
  return caseInsensitive ? cleaned.toLowerCase() : cleaned
}

function pruneInstanceFlows(now: number) {
  for (const [key, record] of instanceFlows.entries()) {
    if (now - record.createdAt > INSTANCE_FLOW_TTL_MS) {
      instanceFlows.delete(key)
    }
  }
  while (instanceFlows.size > MAX_INSTANCE_FLOWS) {
    const oldestKey = instanceFlows.keys().next().value
    if (oldestKey === undefined) break
    instanceFlows.delete(oldestKey)
  }
}

export function setFunnelTelemetryEnabled(value: boolean) {
  funnelTelemetryEnabled = value
  if (!value) {
    instanceFlows.clear()
    for (const cb of Array.from(disableCallbacks)) {
      try {
        cb()
      } catch {
        // never let a cleanup observer break consent toggles
      }
    }
  }
}

export function isFunnelTelemetryEnabled(): boolean {
  return funnelTelemetryEnabled
}

export function createFunnelFlowId(): string {
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 18)}`.padEnd(32, '0').slice(0, 32)
}

export function createFunnelContext(
  funnel: CriticalFunnelName,
  source: string,
  flowId = createFunnelFlowId(),
): FunnelContext {
  return { funnel, flowId, source }
}

export function bindInstanceFunnelFlow(
  instancePath: string,
  funnel: CriticalFunnelName,
  flowId: string,
  source: string,
  now = Date.now(),
  caseInsensitive?: boolean,
) {
  if (!funnelTelemetryEnabled || !instancePath) return
  pruneInstanceFlows(now)
  const key = normalizeInstancePath(instancePath, caseInsensitive)
  if (!key) return
  instanceFlows.delete(key)
  instanceFlows.set(key, {
    funnel,
    flowId,
    source,
    createdAt: now,
  })
}

export function getInstanceFunnelFlow(
  instancePath: string | undefined,
  now = Date.now(),
  caseInsensitive?: boolean,
): InstanceFlowRecord | undefined {
  if (!funnelTelemetryEnabled || !instancePath) return undefined
  const key = normalizeInstancePath(instancePath, caseInsensitive)
  const record = instanceFlows.get(key)
  if (!record) return undefined
  if (now - record.createdAt > INSTANCE_FLOW_TTL_MS) {
    instanceFlows.delete(key)
    return undefined
  }
  return record
}

/**
 * Clear an instance's bound flow. When `expectedFlowId` is provided, only clears
 * if the stored binding still matches that flow so an older launch cannot wipe
 * a newer modpack import's binding.
 */
export function clearInstanceFunnelFlow(
  instancePath: string | undefined,
  expectedFlowId?: string,
  caseInsensitive?: boolean,
) {
  if (!instancePath) return
  const key = normalizeInstancePath(instancePath, caseInsensitive)
  if (expectedFlowId) {
    const existing = instanceFlows.get(key)
    if (!existing || existing.flowId !== expectedFlowId) return
  }
  instanceFlows.delete(key)
}

export function resetFunnelFlows() {
  instanceFlows.clear()
}

export function sanitizeRendererMinecraftVersion(version?: unknown): string | undefined {
  if (typeof version !== 'string') return undefined
  const trimmed = version.trim()
  if (!trimmed) return undefined
  return trimmed.length <= 32 && MINECRAFT_VERSION_PATTERN.test(trimmed) ? trimmed : 'custom'
}

export function classifyRendererErrorReason(error: unknown, depth = 0): string {
  if (depth > 8 || !error || typeof error !== 'object') return 'unknown'
  const err = error as Record<string, any>
  if (err.name === 'AbortError' || err.code === 'ABORT_ERR') return 'cancelled'
  if (err.code === 'ENOSPC') return 'disk-full'
  if (err.code === 'EPERM' || err.code === 'EACCES') return 'permission'
  if (err.name === 'ChecksumNotMatchError') return 'checksum'
  if (err.name === 'UnresolvedInstanceFilesError') return 'unresolved-files'
  if (err.name === 'InvalidZipFile' || err.name === 'InvalidZipFileError') return 'modpack-invalid'
  const exType = err.exception?.type
  if (typeof exType === 'string') {
    if (exType === 'cancelled' || exType === 'userCancel') return 'cancelled'
    if (ALLOWED_ERROR_REASONS.has(exType)) return exType
    return 'other'
  }
  if (typeof err.name === 'string' && ALLOWED_ERROR_REASONS.has(err.name)) {
    return err.name
  }
  if (err.cause) {
    const causeReason = classifyRendererErrorReason(err.cause, depth + 1)
    if (causeReason !== 'unknown') return causeReason
  }
  if (Array.isArray(err.errors)) {
    for (const item of err.errors) {
      const nested = classifyRendererErrorReason(item, depth + 1)
      if (nested !== 'unknown') return nested
    }
  }
  return 'unknown'
}

export async function trackFunnelStep(payload: FunnelStepPayload) {
  const properties: Record<string, string | number | boolean> = {
    funnel: payload.funnel,
    step: payload.step,
    outcome: payload.outcome,
  }
  if (payload.flowId) properties.flowId = payload.flowId
  if (payload.source) properties.source = payload.source
  if (payload.reason) properties.reason = payload.reason
  if (payload.loader) properties.loader = payload.loader
  const mc = sanitizeRendererMinecraftVersion(payload.minecraft)
  if (mc) properties.minecraft = mc
  if (payload.edition) properties.edition = payload.edition
  if (payload.extra) {
    for (const [k, v] of Object.entries(payload.extra)) {
      properties[k] = v
    }
  }
  const measurements =
    typeof payload.durationMs === 'number' && Number.isFinite(payload.durationMs)
      ? { durationMs: Math.max(0, Math.round(payload.durationMs)) }
      : undefined
  return trackRendererTelemetryEvent('funnel-step', properties, measurements)
}

export async function trackRendererTelemetryEvent(
  name: string,
  properties?: Record<string, string | number | boolean>,
  measurements?: Record<string, number>,
) {
  if (!funnelTelemetryEnabled) return
  if (typeof rendererTelemetry === 'undefined' || !rendererTelemetry.trackEvent) return
  try {
    await rendererTelemetry.trackEvent({
      name,
      properties,
      measurements,
    })
  } catch (error) {
    console.warn(`Failed to send ${name} telemetry`, error)
  }
}
