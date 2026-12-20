const LOOPBACK = new Set(['127.0.0.1', 'localhost'])

export interface AgentControlSettings {
  agentControlEnabled: boolean
  agentControlPort: number
}

export interface EffectiveAgentControlConfig {
  enabled: boolean
  enabledSource: 'setting' | 'env'
  host: '127.0.0.1' | 'localhost'
  port: number
  portSource: 'setting' | 'env'
  stdio: boolean
  /**
   * When set, every `/mcp` request must send `Authorization: Bearer <token>`.
   * Comes only from `XMCL_AGENT_CONTROL_TOKEN`. Unset keeps the open loopback behaviour.
   */
  token?: string
}

function flag(value: string | undefined) {
  if (value === undefined || value.trim() === '') return undefined
  const normalized = value.trim().toLowerCase()
  if (normalized === '1' || normalized === 'true') return true
  if (normalized === '0' || normalized === 'false') return false
  return undefined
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
  return {
    enabled: enabledFlag ?? settings.agentControlEnabled,
    enabledSource: enabledFlag === undefined ? 'setting' : 'env',
    host,
    port,
    portSource,
    stdio: env.XMCL_AGENT_CONTROL_STDIO === '1',
    token: env.XMCL_AGENT_CONTROL_TOKEN?.trim() || undefined,
  }
}

export function ignoredAgentControlHost(env: Record<string, string | undefined> = process.env) {
  const requested = env.XMCL_AGENT_CONTROL_HOST?.trim()
  if (!requested || LOOPBACK.has(requested)) return undefined
  return requested
}
