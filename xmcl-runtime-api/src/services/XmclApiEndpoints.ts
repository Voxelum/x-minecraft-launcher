export type XmclApiEnvironment = 'production' | 'staging'

export const DEFAULT_XMCL_API_BASE_URL = 'https://api.xmcl.app'
export const DEFAULT_XMCL_AI_API_BASE_URL = 'https://ai.xmcl.app'
export const DEFAULT_XMCL_SIGNALING_API_BASE_URL = 'https://signaling.xmcl.app'

export const STAGING_XMCL_API_BASE_URL = 'https://api-staging.xmcl.app'
export const STAGING_XMCL_AI_API_BASE_URL = 'https://ai-staging.xmcl.app'
export const STAGING_XMCL_SIGNALING_API_BASE_URL = 'https://signaling-staging.xmcl.app'

export const XMCL_API_ENVIRONMENT_FLIGHT = 'xmclApiEnvironment'
export const XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT = 'xmclApiEnvironmentOverridden'

export interface XmclApiEndpoints {
  common: string
  ai: string
  signaling: string
}

export function parseXmclApiEnvironment(value: unknown): XmclApiEnvironment | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()
  if (normalized === 'production' || normalized === 'staging') return normalized
  return undefined
}

export function resolveXmclApiEnvironment(value: unknown): XmclApiEnvironment {
  return parseXmclApiEnvironment(value) ?? 'production'
}

export function getDefaultXmclApiEndpoints(
  environment: XmclApiEnvironment = 'production',
): XmclApiEndpoints {
  if (environment === 'staging') {
    return {
      common: STAGING_XMCL_API_BASE_URL,
      ai: STAGING_XMCL_AI_API_BASE_URL,
      signaling: STAGING_XMCL_SIGNALING_API_BASE_URL,
    }
  }
  return {
    common: DEFAULT_XMCL_API_BASE_URL,
    ai: DEFAULT_XMCL_AI_API_BASE_URL,
    signaling: DEFAULT_XMCL_SIGNALING_API_BASE_URL,
  }
}

export function resolveXmclApiEndpoints(
  override: unknown,
  onInvalid?: () => void,
  environment: unknown = 'production',
): XmclApiEndpoints {
  const custom = validOrigin(override)
  if (custom) {
    return {
      common: custom,
      ai: custom,
      signaling: custom,
    }
  }
  if (typeof override === 'string' && override.trim()) onInvalid?.()
  return getDefaultXmclApiEndpoints(resolveXmclApiEnvironment(environment))
}

function validOrigin(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const url = new URL(value.trim())
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname.replace(/\/+$/, '') !== ''
    ) return undefined
    return url.origin
  } catch {
    return undefined
  }
}
