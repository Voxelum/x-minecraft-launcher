import type { RendererEventTelemetry } from '@xmcl/runtime-api'
import { sanitizeMinecraftVersion } from '../launchTelemetry'

// Require actual generated correlation ID formats:
// - 32-char hex (createFunnelFlowId / W3C trace ID)
// - standard UUID v1-v5 (randomUUID used for operationId / planId)
const HEX_32_ID_PATTERN = /^[0-9a-f]{32}$/i
const UUID_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REASON_ALLOWED_PATTERN = /^[a-z0-9_:-]{1,48}$/i

const ALLOWED_FUNNELS = new Set(['direct_play', 'local_modpack', 'market_modpack'])
const ALLOWED_FUNNEL_STEPS = new Set([
  'drop_confirm',
  'open_archive',
  'download_archive',
  'existing_instance_prompt',
  'import_modpack',
  'install_version',
  'launch_preflight',
  'launch_start',
  'window_ready',
])
const ALLOWED_FUNNEL_OUTCOMES = new Set(['started', 'succeeded', 'failed', 'cancelled', 'blocked', 'skipped'])
const ALLOWED_SOURCES = new Set([
  'direct',
  'home-button',
  'drop',
  'file-picker',
  'local',
  'url',
  'modrinth',
  'curseforge',
  'ftb',
  'modrinth-modpack',
  'curseforge-modpack',
  'ftb-modpack',
  'xmcl-profile',
  'peer',
  'other',
  'unknown',
])
const ALLOWED_EDITIONS = new Set(['java', 'bedrock', 'unknown'])
const ALLOWED_MARKETS = new Set(['modrinth', 'curseforge', 'ftb', 'unknown'])
const ALLOWED_DOMAINS = new Set(['modpack', 'mods', 'resourcepacks', 'shaderpacks', 'saves', 'unknown'])
const ALLOWED_LOADERS = new Set(['vanilla', 'forge', 'neoforge', 'fabric', 'quilt', 'optifine', 'labymod', 'unknown'])
const ALLOWED_CHOICES = new Set([
  'shown',
  'play-anyway',
  'login',
  'cancel',
  'select-local-java',
  'launch-anyway',
  'update',
  'create-new',
])
const ALLOWED_STAGES = new Set([
  'launching',
  'preparing-authlib',
  'assigning-memory',
  'checking-java-update',
  'confirming-java-update',
  'confirming-sandbox-fallback',
  'updating-java',
  'refreshing-user',
  'checking-permission',
  'spawning-process',
  'unknown',
])
const ALLOWED_REASON_TOKENS = new Set([
  'unknown',
  'other',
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
  'user-cancel',
  'duplicate-instance',
  'unauthenticated',
  'unauthenticated-play-anyway',
  'unauthenticated-login',
  'unauthenticated-cancel',
  'java-missing',
  'java-invalid',
  'java-incompatible',
  'java-missing-select-local-java',
  'java-missing-launch-anyway',
  'java-missing-cancel',
  'java-invalid-select-local-java',
  'java-invalid-launch-anyway',
  'java-invalid-cancel',
  'java-incompatible-select-local-java',
  'java-incompatible-launch-anyway',
  'java-incompatible-cancel',
  'install-issues',
  'install-failed',
  'not-ready',
  'needs-user-input',
  'early-crash',
  'early-exit',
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

const ALLOWED_SETUP_STEPS = new Set(['welcome', 'source', 'intent', 'layout', 'account', '1', '2', '3', '4', '5'])
const ALLOWED_SETUP_ACTIONS = new Set(['next', 'back', 'skip'])
// Must match setupPresets.ts UserSourceLauncher, UserIntent, and RecommendedLayoutId
const ALLOWED_SOURCE_LAUNCHERS = new Set([
  'new_player',
  'none',
  'vanilla',
  'prism_mmc',
  'curseforge',
  'modrinth',
  'pcl2',
  'pcl',
  'hmcl',
  'other',
])
const ALLOWED_LAYOUT_IDS = new Set([
  'lightweight',
  'multi_instance',
  'modrinth_pro',
  'other',
])
const ALLOWED_INTENTS = new Set([
  'vanilla_play',
  'pvp',
  'modded_play',
  'builder',
  'redstone_tech',
  'modpack_author',
  'server_host',
])
const ALLOWED_EXTENSIONS = new Set(['zip', 'mrpack', 'other', 'unknown'])
const ALLOWED_ISSUE_TOKENS = new Set([
  'none',
  'missing-version',
  'missing-java',
  'bad-profile',
  'corrupted-jar',
  'corrupted-libraries',
  'missing-libraries',
  'corrupted-assets',
  'corrupted-assets-index',
  'bad-forge',
  'bad-optifine',
  'unzip-file-not-found',
  'pending-files',
  'unresolved-files',
])
const ALLOWED_JOURNEY_ROUTES = new Set([
  'home',
  'setup',
  'save',
  'mods',
  'resourcepacks',
  'shaderpacks',
  'blueprints',
  'instance-setting',
  'setting',
  'me',
  'multiplayer',
  'store',
  'store:modrinth',
  'store:curseforge',
  'store:ftb',
  'other',
  'unknown',
])
const ALLOWED_JOURNEY_ACTIONS = new Set([
  'minecraft.launch',
  'instance.install',
  'instance.repair',
  'instance.create',
  'instance.duplicate',
  'instance.delete',
  'instance.export',
  'instance.import',
  'modpack.install',
  'modpack.export',
  'modpack.publish',
  'remote_server.deploy',
  'remote_server.configure',
  'remote_server.control',
  'remote_server.reconcile',
  'data_root.migrate',
  'launcher.update',
  'launcher.update_apply',
  'save.delete',
  'save.clone',
  'save.share',
  'save.import',
  'save.remove_datapack',
  'save.export',
  'account.login',
  'account.logout',
  'peer.share_instance',
  'peer.join_group',
  'peer.create_group',
  'resource.install',
  'resource.remove',
  'resource.enable',
  'resource.disable',
])

const ALLOWED_MEASUREMENTS_BY_EVENT: Record<string, ReadonlySet<string>> = {
  'funnel-step': new Set(['durationMs']),
  'launch-attempt': new Set(['durationMs']),
  'launch-blocked': new Set(['durationMs']),
  'launch-cancelled': new Set(['durationMs']),
  'launch-stage-failed': new Set(['durationMs']),
  'market-search-failed': new Set(['durationMs']),
  'ui-journey': new Set(['durationMs']),
  'setup-wizard-start': new Set([]),
  'setup-wizard-step': new Set(['durationMs']),
  'setup-wizard-source-select': new Set([]),
  'setup-wizard-intent-select': new Set([]),
  'setup-wizard-layout-select': new Set([]),
  'setup-wizard-complete': new Set(['totalDurationMs']),
  'setup-wizard-abandon': new Set(['totalDurationMs', 'stepDurationMs']),
  'setup-wizard-import-result': new Set(['durationMs']),
}

function sanitizeEnum(value: unknown, allowed: ReadonlySet<string>, fallback = 'unknown'): string {
  return typeof value === 'string' && allowed.has(value) ? value : fallback
}

export function sanitizeCorrelationId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return HEX_32_ID_PATTERN.test(value) || UUID_ID_PATTERN.test(value) ? value : undefined
}

export function sanitizeBoundedReason(value: unknown): string {
  if (typeof value !== 'string') return 'unknown'
  const trimmed = value.trim()
  if (!trimmed || !REASON_ALLOWED_PATTERN.test(trimmed)) return 'other'
  if (ALLOWED_REASON_TOKENS.has(trimmed)) return trimmed
  if (/^early-exit--?\d{1,5}$/.test(trimmed)) return trimmed
  const colonIdx = trimmed.indexOf(':')
  if (colonIdx > 0) {
    const left = trimmed.slice(0, colonIdx)
    const right = trimmed.slice(colonIdx + 1)
    if (ALLOWED_STAGES.has(left) && ALLOWED_REASON_TOKENS.has(right)) {
      return `${left}:${right}`
    }
  }
  return 'other'
}

function sanitizeIssueList(value: unknown): string {
  if (typeof value !== 'string' || !value) return 'none'
  const valid = value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => ALLOWED_ISSUE_TOKENS.has(s))
  return valid.length > 0 ? valid.join(',') : 'none'
}

function sanitizeLocale(value: unknown): string {
  if (typeof value !== 'string') return 'unknown'
  return /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/.test(value) ? value : 'unknown'
}

function sanitizeIntents(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => ALLOWED_INTENTS.has(s))
    .slice(0, 10)
    .join(',')
}

function sanitizeJourneyPath(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  const tokens = value
    .split('>')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 40)
    .map((t) => (ALLOWED_JOURNEY_ROUTES.has(t) ? t : 'other'))
  return tokens.join('>').slice(0, 512)
}

function sanitizeJourneyActions(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  const entries: string[] = []
  for (const part of value.split(',')) {
    const idx = part.lastIndexOf(':')
    if (idx <= 0) continue
    const action = part.slice(0, idx).trim()
    const countRaw = part.slice(idx + 1).trim()
    if (!ALLOWED_JOURNEY_ACTIONS.has(action)) continue
    if (!/^\d{1,5}$/.test(countRaw)) continue
    entries.push(`${action}:${countRaw}`)
    if (entries.length >= 40) break
  }
  return entries.join(',').slice(0, 512)
}

function sanitizeMeasurements(
  eventName: string,
  measurements?: Record<string, number>,
): Record<string, number> | undefined {
  if (!measurements || typeof measurements !== 'object') return undefined
  const allowed = ALLOWED_MEASUREMENTS_BY_EVENT[eventName]
  if (!allowed || allowed.size === 0) return undefined
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(measurements)) {
    if (allowed.has(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      out[k] = v
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export interface SanitizedRendererEvent {
  name: string
  properties: Record<string, string | number | boolean>
  measurements?: Record<string, number>
  operationId?: string
}

/**
 * Enforces strict per-event allowlists and low-cardinality / privacy-safe values
 * at the runtime export boundary for all renderer-originated custom events.
 */
export function sanitizeRendererEvent(payload: RendererEventTelemetry): SanitizedRendererEvent | undefined {
  if (!payload || typeof payload.name !== 'string' || !/^[a-z0-9_.-]{1,64}$/i.test(payload.name)) {
    return undefined
  }
  const src = (payload.properties && typeof payload.properties === 'object'
    ? payload.properties
    : {}) as Record<string, unknown>
  const props: Record<string, string | number | boolean> = {}
  let operationId: string | undefined

  switch (payload.name) {
    case 'funnel-step': {
      props.funnel = sanitizeEnum(src.funnel, ALLOWED_FUNNELS, 'direct_play')
      props.step = sanitizeEnum(src.step, ALLOWED_FUNNEL_STEPS, 'launch_start')
      props.outcome = sanitizeEnum(src.outcome, ALLOWED_FUNNEL_OUTCOMES, 'failed')
      const flowId = sanitizeCorrelationId(src.flowId)
      if (flowId) {
        props.flowId = flowId
        operationId = flowId
      }
      if (src.source !== undefined) props.source = sanitizeEnum(src.source, ALLOWED_SOURCES)
      if (src.reason !== undefined) props.reason = sanitizeBoundedReason(src.reason)
      if (src.loader !== undefined) props.loader = sanitizeEnum(src.loader, ALLOWED_LOADERS)
      if (src.minecraft !== undefined) props.minecraft = sanitizeMinecraftVersion(src.minecraft)
      if (src.edition !== undefined) props.edition = sanitizeEnum(src.edition, ALLOWED_EDITIONS)
      if (typeof src.isUpdate === 'boolean') props.isUpdate = src.isUpdate
      if (typeof src.retainedInstance === 'boolean') props.retainedInstance = src.retainedInstance
      if (typeof src.hasExistingInstance === 'boolean') props.hasExistingInstance = src.hasExistingInstance
      if (src.extension !== undefined) props.extension = sanitizeEnum(src.extension, ALLOWED_EXTENSIONS)
      if (src.choice !== undefined) props.choice = sanitizeEnum(src.choice, ALLOWED_CHOICES, 'cancel')
      if (src.issues !== undefined) props.issues = sanitizeIssueList(src.issues)
      break
    }
    case 'launch-attempt': {
      props.side = src.side === 'server' ? 'server' : 'client'
      props.edition = sanitizeEnum(src.edition, ALLOWED_EDITIONS)
      if (src.funnel !== undefined) props.funnel = sanitizeEnum(src.funnel, ALLOWED_FUNNELS, 'direct_play')
      const flowId = sanitizeCorrelationId(src.flowId)
      const opId = sanitizeCorrelationId(src.operationId)
      if (flowId) props.flowId = flowId
      if (opId) props.operationId = opId
      operationId = opId ?? flowId
      break
    }
    case 'launch-blocked': {
      props.reason = sanitizeBoundedReason(src.reason)
      if (src.choice !== undefined) props.choice = sanitizeEnum(src.choice, ALLOWED_CHOICES, 'cancel')
      if (src.issues !== undefined) props.issues = sanitizeIssueList(src.issues)
      if (src.funnel !== undefined) props.funnel = sanitizeEnum(src.funnel, ALLOWED_FUNNELS, 'direct_play')
      const flowId = sanitizeCorrelationId(src.flowId)
      if (flowId) {
        props.flowId = flowId
        operationId = flowId
      }
      break
    }
    case 'launch-cancelled': {
      props.stage = sanitizeEnum(src.stage, ALLOWED_STAGES)
      props.edition = sanitizeEnum(src.edition, ALLOWED_EDITIONS)
      if (src.funnel !== undefined) props.funnel = sanitizeEnum(src.funnel, ALLOWED_FUNNELS, 'direct_play')
      const flowId = sanitizeCorrelationId(src.flowId)
      const opId = sanitizeCorrelationId(src.operationId)
      if (flowId) props.flowId = flowId
      if (opId) props.operationId = opId
      operationId = opId ?? flowId
      break
    }
    case 'launch-stage-failed': {
      props.stage = sanitizeEnum(src.stage, ALLOWED_STAGES)
      props.reason = sanitizeBoundedReason(src.reason)
      props.edition = sanitizeEnum(src.edition, ALLOWED_EDITIONS)
      if (typeof src.nonFatal === 'boolean') props.nonFatal = src.nonFatal
      if (src.funnel !== undefined) props.funnel = sanitizeEnum(src.funnel, ALLOWED_FUNNELS, 'direct_play')
      const flowId = sanitizeCorrelationId(src.flowId)
      const opId = sanitizeCorrelationId(src.operationId)
      if (flowId) props.flowId = flowId
      if (opId) props.operationId = opId
      operationId = opId ?? flowId
      break
    }
    case 'market-search-failed': {
      props.market = sanitizeEnum(src.market, ALLOWED_MARKETS)
      props.domain = sanitizeEnum(src.domain, ALLOWED_DOMAINS)
      props.hasQuery = Boolean(src.hasQuery)
      props.reason = sanitizeBoundedReason(src.reason)
      break
    }
    case 'ui-journey': {
      if (typeof src.seq === 'number' && Number.isFinite(src.seq)) props.seq = src.seq
      if (src.reason === 'beforeunload' || src.reason === 'batch' || src.reason === 'manual') {
        props.reason = src.reason
      }
      if (typeof src.path === 'string') {
        props.path = sanitizeJourneyPath(src.path)
      }
      if (typeof src.actions === 'string') {
        props.actions = sanitizeJourneyActions(src.actions)
      }
      if (typeof src.lastRoute === 'string') {
        props.lastRoute = sanitizeEnum(src.lastRoute, ALLOWED_JOURNEY_ROUTES, 'other')
      }
      if (typeof src.stepCount === 'number' && Number.isFinite(src.stepCount)) props.stepCount = src.stepCount
      if (typeof src.actionCount === 'number' && Number.isFinite(src.actionCount)) props.actionCount = src.actionCount
      break
    }
    case 'setup-wizard-start': {
      props.locale = sanitizeLocale(src.locale)
      break
    }
    case 'setup-wizard-step': {
      props.step = sanitizeEnum(src.step, ALLOWED_SETUP_STEPS, 'other')
      props.action = sanitizeEnum(src.action, ALLOWED_SETUP_ACTIONS, 'next')
      break
    }
    case 'setup-wizard-source-select': {
      props.sourceLauncher = sanitizeEnum(src.sourceLauncher, ALLOWED_SOURCE_LAUNCHERS, 'other')
      props.hasSourceFolder = Boolean(src.hasSourceFolder)
      break
    }
    case 'setup-wizard-intent-select': {
      props.intents = sanitizeIntents(src.intents)
      if (typeof src.intentCount === 'number' && Number.isFinite(src.intentCount)) {
        props.intentCount = src.intentCount
      }
      break
    }
    case 'setup-wizard-layout-select': {
      props.layoutId = sanitizeEnum(src.layoutId, ALLOWED_LAYOUT_IDS, 'other')
      props.recommendedLayout = sanitizeEnum(src.recommendedLayout, ALLOWED_LAYOUT_IDS, 'other')
      props.followedRecommendation = Boolean(src.followedRecommendation)
      break
    }
    case 'setup-wizard-complete': {
      props.sourceLauncher = sanitizeEnum(src.sourceLauncher, ALLOWED_SOURCE_LAUNCHERS, 'other')
      props.hasSourceFolder = Boolean(src.hasSourceFolder)
      props.intents = sanitizeIntents(src.intents)
      if (typeof src.intentCount === 'number' && Number.isFinite(src.intentCount)) {
        props.intentCount = src.intentCount
      }
      props.layoutId = sanitizeEnum(src.layoutId, ALLOWED_LAYOUT_IDS, 'other')
      props.recommendedLayout = sanitizeEnum(src.recommendedLayout, ALLOWED_LAYOUT_IDS, 'other')
      props.skippedAccount = Boolean(src.skippedAccount)
      props.hasAccount = Boolean(src.hasAccount)
      break
    }
    case 'setup-wizard-abandon': {
      props.step = sanitizeEnum(src.step, ALLOWED_SETUP_STEPS, 'other')
      props.sourceLauncher = sanitizeEnum(src.sourceLauncher, ALLOWED_SOURCE_LAUNCHERS, 'other')
      props.hasAccount = Boolean(src.hasAccount)
      break
    }
    case 'setup-wizard-import-result': {
      props.sourceLauncher = sanitizeEnum(src.sourceLauncher, ALLOWED_SOURCE_LAUNCHERS, 'other')
      props.outcome = src.outcome === 'success' ? 'success' : 'failed'
      if (src.reason !== undefined) props.reason = sanitizeBoundedReason(src.reason)
      break
    }
    default: {
      // Reject unknown renderer event names so arbitrary properties cannot bypass sanitization.
      return undefined
    }
  }

  return {
    name: payload.name,
    properties: props,
    measurements: sanitizeMeasurements(payload.name, payload.measurements),
    operationId,
  }
}
