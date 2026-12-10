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
}

export type ModLoaderTelemetry =
  | 'neoforge'
  | 'forge'
  | 'fabric'
  | 'quilt'
  | 'optifine'
  | 'labymod'
  | 'vanilla'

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

export function classifyLaunchAuthType(user?: { authority?: string; isDemo?: boolean }): string {
  const authority = user?.authority?.trim()
  if (!authority) return 'unknown'
  if (authority === 'offline' || authority.startsWith('x://')) {
    return 'offline'
  }
  const provider = classifyExternalProvider(authority)
  if (provider === 'microsoft' || provider === 'mojang' || authority === 'https://api.minecraftservices.com') {
    return user?.isDemo ? 'microsoft-demo' : 'microsoft'
  }
  if (provider !== 'other') {
    return provider
  }
  return 'custom'
}

export function getMinecraftStartTelemetry(input: MinecraftStartTelemetryInput) {
  const loader: ModLoaderTelemetry = input.neoforge
    ? 'neoforge'
    : input.forge
      ? 'forge'
      : input.fabricLoader
        ? 'fabric'
        : input.quiltLoader
          ? 'quilt'
          : input.optifine
            ? 'optifine'
            : input.labyMod
              ? 'labymod'
              : inferLoaderFromVersionId(input.version)
  return {
    side: input.side ?? 'client',
    minecraft: input.minecraft ?? 'unknown',
    loader,
    authType: classifyLaunchAuthType(input.user),
    hasServerTarget: Boolean(input.server),
    hasPreExecuteCommand: Boolean(input.preExecuteCommand),
  }
}

export function getCountBucket(count: number): '0' | '1' | '2-5' | '6-15' | '16+' {
  if (!Number.isFinite(count) || count <= 0) return '0'
  if (count === 1) return '1'
  if (count <= 5) return '2-5'
  if (count <= 15) return '6-15'
  return '16+'
}

export interface MinecraftExitTelemetryInput {
  code?: number
  signal?: string
  crashReport?: string
}

export function getMinecraftExitTelemetry(input: MinecraftExitTelemetryInput) {
  const hasCrashReport = Boolean(input.crashReport)
  const normalExit = input.code === 0 && !hasCrashReport
  return {
    outcome: normalExit ? 'normal' : hasCrashReport ? 'crash' : 'failed',
    exitCode: input.code ?? -1,
    signal: input.signal ?? 'none',
    hasCrashReport,
  }
}
