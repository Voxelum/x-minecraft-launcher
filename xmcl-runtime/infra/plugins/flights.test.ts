import { describe, expect, it, vi } from 'vitest'
import {
  XMCL_API_ENVIRONMENT_FLIGHT,
  XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT,
} from '~/app/xmclApiBaseUrl'
import {
  applyRemoteFlights,
  applyRuntimeApiEnvironmentFlight,
  flightsCacheFilename,
} from './flights'

describe('flights environment isolation', () => {
  it('ignores cached and remote custom API origins during QA without editing the source settings', () => {
    vi.stubEnv('XMCL_QA_SECURE_STORAGE_PREFLIGHT', '1')
    try {
      const input = { xmclApiBaseUrl: 'https://example.test', xmclBillingApiBaseUrl: 'https://example.test' }
      const effective = applyRuntimeApiEnvironmentFlight({ ...input }, 'staging', true)
      expect(effective.xmclApiBaseUrl).toBeUndefined()
      expect(applyRemoteFlights(effective, input, 'staging', true)).toMatchObject(input)
      expect(effective.xmclBillingApiBaseUrl).toBeUndefined()
      expect(effective.xmclApiBaseUrl).toBeUndefined()
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('uses distinct cache filenames for production and staging', () => {
    expect(flightsCacheFilename('production')).toBe('flights.json')
    expect(flightsCacheFilename('staging')).toBe('flights-staging.json')
  })

  it('stamps active API environment in memory without persisting it to disk', () => {
    const effective: Record<string, any> = { builtinAgent: true }

    const persisted = applyRemoteFlights(
      effective,
      { xmclApiBaseUrl: 'https://api-staging.xmcl.app' },
      'staging',
      true,
    )

    expect(effective[XMCL_API_ENVIRONMENT_FLIGHT]).toBe('staging')
    expect(effective[XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT]).toBe(true)
    expect(persisted).toEqual({
      builtinAgent: true,
      xmclApiBaseUrl: 'https://api-staging.xmcl.app',
    })
  })

  it('clears override flag when not forced by XMCL_API_ENV', () => {
    const flights = applyRuntimeApiEnvironmentFlight(
      { [XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT]: true },
      'production',
      false,
    )

    expect(flights[XMCL_API_ENVIRONMENT_FLIGHT]).toBe('production')
    expect(XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT in flights).toBe(false)
  })
})
