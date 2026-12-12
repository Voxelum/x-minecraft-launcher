import { AUTHORITY_DEV, AUTHORITY_MICROSOFT, AUTHORITY_MOJANG, isDemoUserProfile } from '@xmcl/runtime-api'
import { createHash } from 'crypto'
import { classifyExternalProvider } from './telemetry_context'

export interface MinecraftStartTelemetryInput {
  side?: 'client' | 'server'
  minecraft?: string
  version?: string
  forge?: string
  neoforge?: string
  fabricLoader?: string
  quiltLoader?: string
  optifine?: string
  labyMod?: string
  server?: unknown
  preExecuteCommand?: string
  user?: {
    authority?: string
    isDemo?: boolean
  }
  upstreamType?: string
  modCount?: number
  instanceKey?: string
  javaMajorVersion?: number
}

export type ModLoaderTelemetry =
  | 'neoforge'
  | 'forge'
  | 'fabric'
  | 'quilt'
  | 'optifine'
  | 'labymod'
  | 'vanilla'

const MINECRAFT_VERSION_PATTERN = /^(?:1\.\d+(?:\.\d+)?(?:-(?:pre|rc)\d+)?|\d{2}w\d{2}[a-z]|2\d\.\d+(?:\.\d+)?(?:-snapshot-\d+)?)$/i

export function sanitizeMinecraftVersion(version?: unknown): string {
  if (typeof version !== 'string') return 'unknown'
  const trimmed = version.trim()
  if (!trimmed) return 'unknown'
  return trimmed.length <= 32 && MINECRAFT_VERSION_PATTERN.test(trimmed) ? trimmed : 'custom'
}

export function inferLoaderFromVersionId(versionId?: string): ModLoaderTelemetry {
  if (!versionId) return 'vanilla'
  const lower = versionId.toLowerCase()
  if (lower.includes('neoforge')) return 'neoforge'
  if (lower.includes('forge')) return 'forge'
  if (lower.includes('fabric')) return 'fabric'
  if (lower.includes('quilt')) return 'quilt'
  if (lower.includes('optifine')) return 'optifine'
  if (lower.includes('labymod')) return 'labymod'
  return 'vanilla'
}

export function inferLoaderFromRuntime(runtime?: {
  neoForged?: string
  neoforge?: string
  forge?: string
  fabricLoader?: string
  quiltLoader?: string
  optifine?: string
  labyMod?: string
}, versionId?: string): ModLoaderTelemetry {
  if (runtime?.neoForged || runtime?.neoforge) return 'neoforge'
  if (runtime?.forge) return 'forge'
  if (runtime?.fabricLoader) return 'fabric'
  if (runtime?.quiltLoader) return 'quilt'
  if (runtime?.optifine) return 'optifine'
  if (runtime?.labyMod) return 'labymod'
  return inferLoaderFromVersionId(versionId)
}

export function classifyUpstreamType(upstream?: { type?: string }): string {
  const type = upstream?.type
  if (!type || type === 'none') return 'none'
  if (
    type === 'curseforge-modpack' ||
    type === 'modrinth-modpack' ||
    type === 'ftb-modpack' ||
    type === 'peer' ||
    type === 'xmcl-profile'
  ) {
    return type
  }
  return 'other'
}

export function createAnonymousInstanceKey(
  deviceId: string,
  instancePath?: string,
  caseInsensitive = process.platform === 'win32' || process.platform === 'darwin',
): string | undefined {
  if (!instancePath) return undefined
  let normalized = instancePath.replaceAll('\\', '/').replace(/\/+$/, '')
  if (!normalized) return undefined
  if (caseInsensitive) normalized = normalized.toLowerCase()
  return createHash('sha256').update(`${deviceId}:${normalized}`).digest('hex').slice(0, 16)
}

export function classifyAuthService(authority?: string): string {
  const trimmed = authority?.trim()
  if (!trimmed) return 'unknown'
  if (trimmed === AUTHORITY_MICROSOFT || trimmed === 'https://api.minecraftservices.com') {
    return 'microsoft'
  }
  if (trimmed === AUTHORITY_MOJANG) {
    return 'mojang'
  }
  if (trimmed === 'offline' || trimmed === AUTHORITY_DEV || trimmed.startsWith('x://')) {
    return 'offline'
  }
  const provider = classifyExternalProvider(trimmed)
  if (provider === 'microsoft' || provider === 'mojang') {
    return 'microsoft'
  }
  if (provider !== 'other') {
    return provider
  }
  return 'custom'
}

export function classifyLaunchAuthType(user?: {
  authority?: string
  isDemo?: boolean
  id?: string
  username?: string
  selectedProfile?: string
  profiles?: Record<string, any>
}): string {
  const authService = classifyAuthService(user?.authority)
  if (authService === 'microsoft') {
    const demo =
      user?.isDemo !== undefined
        ? user.isDemo
        : user?.profiles !== undefined
          ? isDemoUserProfile({
              id: user.id ?? '',
              username: user.username ?? '',
              authority: AUTHORITY_MICROSOFT,
              selectedProfile: user.selectedProfile ?? '',
              profiles: user.profiles,
            })
          : false
    return demo ? 'microsoft-demo' : 'microsoft'
  }
  return authService
}

export function getMinecraftStartTelemetry(input: MinecraftStartTelemetryInput) {
  const loader: ModLoaderTelemetry = inferLoaderFromRuntime(input, input.version)
  const result: Record<string, string | number | boolean> = {
    side: input.side === 'server' ? 'server' : 'client',
    minecraft: sanitizeMinecraftVersion(input.minecraft),
    loader,
    authType: classifyLaunchAuthType(input.user),
    hasServerTarget: Boolean(input.server),
    hasPreExecuteCommand: Boolean(input.preExecuteCommand),
  }
  if (input.upstreamType !== undefined) {
    result.upstreamType = classifyUpstreamType({ type: input.upstreamType })
  }
  if (input.modCount !== undefined) {
    result.modCountBucket = getFileCountBucket(input.modCount)
  }
  if (input.instanceKey) {
    result.instanceKey = input.instanceKey
  }
  if (typeof input.javaMajorVersion === 'number' && Number.isFinite(input.javaMajorVersion)) {
    result.javaMajorVersion = input.javaMajorVersion
  }
  return result
}

export function getCountBucket(count: number): '0' | '1' | '2-5' | '6-15' | '16+' {
  if (!Number.isFinite(count) || count <= 0) return '0'
  if (count === 1) return '1'
  if (count <= 5) return '2-5'
  if (count <= 15) return '6-15'
  return '16+'
}

export function getFileCountBucket(count: number): '0' | '1' | '2-10' | '11-50' | '51-200' | '201+' {
  if (!Number.isFinite(count) || count <= 0) return '0'
  if (count === 1) return '1'
  if (count <= 10) return '2-10'
  if (count <= 50) return '11-50'
  if (count <= 200) return '51-200'
  return '201+'
}

export interface MinecraftExitTelemetryInput {
  code?: number
  signal?: string
  crashReport?: string
  windowReady?: boolean
  upstreamType?: string
  loader?: ModLoaderTelemetry
  minecraft?: string
  side?: 'client' | 'server'
  instanceKey?: string
}

export function getMinecraftExitTelemetry(input: MinecraftExitTelemetryInput) {
  const hasCrashReport = Boolean(input.crashReport)
  const normalExit = input.code === 0 && !hasCrashReport
  const result: Record<string, string | number | boolean> = {
    outcome: normalExit ? 'normal' : hasCrashReport ? 'crash' : 'failed',
    exitCode: input.code ?? -1,
    signal: input.signal ?? 'none',
    hasCrashReport,
  }
  if (input.windowReady !== undefined) {
    result.windowReady = input.windowReady
  }
  if (input.upstreamType !== undefined) {
    result.upstreamType = classifyUpstreamType({ type: input.upstreamType })
  }
  if (input.loader !== undefined) {
    result.loader = input.loader
  }
  if (input.minecraft !== undefined) {
    result.minecraft = sanitizeMinecraftVersion(input.minecraft)
  }
  if (input.side !== undefined) {
    result.side = input.side === 'server' ? 'server' : 'client'
  }
  if (input.instanceKey) {
    result.instanceKey = input.instanceKey
  }
  return result
}
