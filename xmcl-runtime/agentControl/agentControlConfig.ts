import { DEFAULT_WRITABLE_ROOTS, asWritableRoot, type WritableRoot } from '@xmcl/runtime-api'

const LOOPBACK = new Set(['127.0.0.1', 'localhost'])
const ROOTS = new Set<string>(DEFAULT_WRITABLE_ROOTS)

export interface AgentControlSettings {
  agentControlEnabled: boolean
  agentControlPort: number
  agentControlAllowNewInstances: boolean
  agentControlWritableRoots: readonly string[]
  agentControlInstanceIds: readonly string[]
}

export interface EffectiveAgentControlConfig {
  enabled: boolean
  enabledSource: 'setting' | 'env'
  host: '127.0.0.1' | 'localhost'
  port: number
  portSource: 'setting' | 'env'
  stdio: boolean
  allowNewInstances: boolean
  writableRoots: WritableRoot[]
  /** Undefined means every instance that exists when a new code is issued. */
  instanceIds?: string[]
}

function flag(value: string | undefined) {
  if (value === undefined || value.trim() === '') return undefined
  const normalized = value.trim().toLowerCase()
  if (normalized === '1' || normalized === 'true') return true
  if (normalized === '0' || normalized === 'false') return false
  return undefined
}

export function normalizeWritableRoots(roots: readonly string[] | undefined): WritableRoot[] {
  const picked = [...new Set((roots ?? []).filter((root) => ROOTS.has(root)))]
  const selected = picked.length > 0 ? picked : [...DEFAULT_WRITABLE_ROOTS]
  return selected.map((root) => asWritableRoot(root))
}

export function resolveAgentControlConfig(
  settings: AgentControlSettings,
  env: Record<string, string | undefined> = process.env,
): EffectiveAgentControlConfig {
  const enabledFlag = flag(env.XMCL_AGENT_CONTROL_ENABLED)
  const requestedHost = env.XMCL_AGENT_CONTROL_HOST?.trim()
  const host = requestedHost && LOOPBACK.has(requestedHost) ? requestedHost as '127.0.0.1' | 'localhost' : '127.0.0.1'
  const envPort = env.XMCL_AGENT_CONTROL_PORT
  let port = settings.agentControlPort
  let portSource: 'setting' | 'env' = 'setting'
  if (envPort !== undefined && envPort.trim() !== '') {
    const parsed = Number(envPort)
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
      port = parsed
      portSource = 'env'
    }
  }
  const instanceIds = settings.agentControlInstanceIds.map((id) => id.trim()).filter((id) => id.length > 0)
  return {
    enabled: enabledFlag ?? settings.agentControlEnabled,
    enabledSource: enabledFlag === undefined ? 'setting' : 'env',
    host,
    port,
    portSource,
    stdio: env.XMCL_AGENT_CONTROL_STDIO === '1',
    allowNewInstances: settings.agentControlAllowNewInstances,
    writableRoots: normalizeWritableRoots(settings.agentControlWritableRoots),
    instanceIds: instanceIds.length > 0 ? instanceIds : undefined,
  }
}

export function ignoredAgentControlHost(env: Record<string, string | undefined> = process.env) {
  const requested = env.XMCL_AGENT_CONTROL_HOST?.trim()
  if (!requested || LOOPBACK.has(requested)) return undefined
  return requested
}
