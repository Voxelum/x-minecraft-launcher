import type { Logger } from '~/infra'
import {
  DEFAULT_XMCL_AI_API_BASE_URL,
  DEFAULT_XMCL_API_BASE_URL,
  DEFAULT_XMCL_SIGNALING_API_BASE_URL,
  getDefaultXmclApiEndpoints,
  parseXmclApiEnvironment,
  resolveXmclApiEndpoints,
  resolveXmclApiEnvironment,
  STAGING_XMCL_AI_API_BASE_URL,
  STAGING_XMCL_API_BASE_URL,
  STAGING_XMCL_SIGNALING_API_BASE_URL,
  XMCL_API_ENVIRONMENT_FLIGHT,
  XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT,
  type XmclApiEndpoints,
  type XmclApiEnvironment,
} from '@xmcl/runtime-api'

export const XMCL_API_BASE_URL_FLIGHT = 'xmclApiBaseUrl'

export interface ResolvedBootApiEnvironment {
  environment: XmclApiEnvironment
  overriddenByEnv: boolean
}

/**
 * Resolves the boot-time XMCL API environment:
 * 1. `XMCL_API_ENV` env var (`production` | `staging`) takes highest precedence.
 * 2. Otherwise, when `developerMode` is enabled, uses `settings.apiEnvironment`.
 * 3. Otherwise defaults to `'production'`.
 */
export function resolveBootXmclApiEnvironment(
  settings?: { developerMode?: boolean; apiEnvironment?: unknown },
  envValue: string | undefined = process.env.XMCL_API_ENV,
): ResolvedBootApiEnvironment {
  const fromEnv = parseXmclApiEnvironment(envValue)
  if (fromEnv) {
    return { environment: fromEnv, overriddenByEnv: true }
  }
  if (settings?.developerMode) {
    return {
      environment: resolveXmclApiEnvironment(settings.apiEnvironment),
      overriddenByEnv: false,
    }
  }
  return { environment: 'production', overriddenByEnv: false }
}

/**
 * Backwards-compatible common-origin resolver for main-process consumers.
 */
export function resolveXmclApiBaseUrl(
  override: unknown,
  logger?: Pick<Logger, 'warn'>,
  environment: unknown = 'production',
): string {
  return resolveXmclApiEndpoints(
    override,
    () => {
      logger?.warn('Ignoring invalid xmclApiUrl flight; using default XMCL API origins.')
    },
    environment,
  ).common
}

export {
  DEFAULT_XMCL_AI_API_BASE_URL,
  DEFAULT_XMCL_API_BASE_URL,
  DEFAULT_XMCL_SIGNALING_API_BASE_URL,
  STAGING_XMCL_AI_API_BASE_URL,
  STAGING_XMCL_API_BASE_URL,
  STAGING_XMCL_SIGNALING_API_BASE_URL,
  XMCL_API_ENVIRONMENT_FLIGHT,
  XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT,
  getDefaultXmclApiEndpoints,
  parseXmclApiEnvironment,
  resolveXmclApiEndpoints,
  resolveXmclApiEnvironment,
  type XmclApiEndpoints,
  type XmclApiEnvironment,
}
