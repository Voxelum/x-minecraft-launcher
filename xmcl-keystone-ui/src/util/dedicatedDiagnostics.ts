import type {
  DedicatedRentalConsoleSnapshot,
  DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'

export type DedicatedQuickDiagnosticKind = 'start_failed' | 'crash' | 'lag_connection'

export interface DedicatedDiagnosticSnapshotInput {
  kind: DedicatedQuickDiagnosticKind
  service: DedicatedRentalServiceRecord
  console?: DedicatedRentalConsoleSnapshot | null
  serverSettings?: {
    viewDistance?: number
    maxPlayers?: number
    difficulty?: string
    onlineMode?: boolean
  }
  onlinePlayers?: string[]
  localRuntime?: {
    minecraft?: string
    forge?: string
    neoForged?: string
    fabricLoader?: string
    quiltLoader?: string
  }
  maxConsoleLines?: number
}

export function createAiEscalationId(): string {
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replaceAll('-', '').slice(0, 16)
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  return `esc_${rand}`
}

const KIND_HEADING: Record<DedicatedQuickDiagnosticKind, string> = {
  start_failed: 'My XMCL Together Dedicated Server failed to start / will not start. Please diagnose the root cause and tell me the exact fix.',
  crash: 'My XMCL Together Dedicated Server crashed. Please analyze the crash/console logs, identify the root cause, and tell me how to fix it.',
  lag_connection: 'My XMCL Together Dedicated Server has lag or players cannot connect. Please diagnose the cause and suggest concrete fixes.',
}

export function formatDedicatedDiagnosticPrompt(input: DedicatedDiagnosticSnapshotInput): string {
  const { service, kind } = input
  const alloc = service.activeAllocation
  const maxLines = Math.max(10, Math.min(120, input.maxConsoleLines ?? 60))

  const lines: string[] = [
    KIND_HEADING[kind],
    '',
    '### Dedicated Server Snapshot',
    `- Service ID: ${service.serviceId}`,
    `- Name: ${service.name}`,
    `- Status: ${service.status}`,
    `- Plan: ${service.offer.displayName} (${service.offer.vcpu} vCPU, ${service.offer.memoryGiB} GiB RAM, ${service.offer.maxStorageGiB} GiB storage)`,
    `- Region: ${service.offer.regionName || service.offer.regionCode} (${service.offer.regionCode})`,
    `- Address: ${service.hostname || alloc?.ip || '(pending)'}${alloc?.mcPort && alloc.mcPort !== 25565 ? `:${alloc.mcPort}` : ''}`,
    `- Stage: ${alloc?.stage ?? 'idle'}`,
  ]

  if (alloc?.lastError) {
    lines.push(`- Last Error: ${alloc.lastError}`)
  }

  if (input.onlinePlayers) {
    lines.push(
      `- Online Players (${input.onlinePlayers.length}): ${input.onlinePlayers.length ? input.onlinePlayers.join(', ') : '(none)'}`,
    )
  }

  if (service.modpack) {
    const mp = service.modpack as unknown as {
      minecraftVersion?: string
      loader?: { kind?: string; version?: string }
      loaderKind?: string
      loaderVersion?: string
      remoteMods?: unknown[]
      mods?: unknown[]
    }
    const loaderKind = mp.loader?.kind ?? mp.loaderKind
    const loaderVersion = mp.loader?.version ?? mp.loaderVersion
    const loader = loaderKind
      ? `${loaderKind}${loaderVersion ? ` ${loaderVersion}` : ''}`
      : 'vanilla'
    const modsCount = mp.remoteMods?.length ?? mp.mods?.length ?? 0
    lines.push(`- Server Runtime: Minecraft ${mp.minecraftVersion ?? 'unknown'} (${loader}), ${modsCount} remote mods`)
  }

  if (input.localRuntime?.minecraft) {
    const loaders = [
      input.localRuntime.fabricLoader ? `fabric ${input.localRuntime.fabricLoader}` : '',
      input.localRuntime.forge ? `forge ${input.localRuntime.forge}` : '',
      input.localRuntime.neoForged ? `neoforge ${input.localRuntime.neoForged}` : '',
      input.localRuntime.quiltLoader ? `quilt ${input.localRuntime.quiltLoader}` : '',
    ].filter(Boolean)
    lines.push(
      `- Local Instance Runtime: Minecraft ${input.localRuntime.minecraft}${loaders.length ? ` (${loaders.join(', ')})` : ' (vanilla)'}`,
    )
  }

  if (input.serverSettings) {
    const parts: string[] = []
    if (input.serverSettings.viewDistance !== undefined) parts.push(`viewDistance=${input.serverSettings.viewDistance}`)
    if (input.serverSettings.maxPlayers !== undefined) parts.push(`maxPlayers=${input.serverSettings.maxPlayers}`)
    if (input.serverSettings.difficulty !== undefined) parts.push(`difficulty=${input.serverSettings.difficulty}`)
    if (input.serverSettings.onlineMode !== undefined) parts.push(`onlineMode=${input.serverSettings.onlineMode}`)
    if (parts.length) {
      lines.push(`- Server Properties: ${parts.join(', ')}`)
    }
  }

  const rawConsoleLines: string[] = input.console?.lines?.length
    ? input.console.lines
    : Array.isArray(alloc?.consoleTail)
      ? alloc.consoleTail
      : typeof alloc?.consoleTail === 'string'
        ? (alloc.consoleTail as string).split(/\r?\n/)
        : []

  const trimmedConsole = rawConsoleLines
    .map((l: string) => l.trimEnd())
    .filter((l: string) => l.length > 0)
    .slice(-maxLines)

  if (trimmedConsole.length > 0) {
    lines.push('', `### Recent Server Console (last ${trimmedConsole.length} lines)`, '```', ...trimmedConsole, '```')
  } else {
    lines.push('', '### Recent Server Console', '(No console output available yet — you may inspect further using dedicated_server_* tools.)')
  }

  return lines.join('\n')
}
