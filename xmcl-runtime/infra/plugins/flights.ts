import { readFile, writeFile } from 'fs-extra'
import { join } from 'path'
import { setTimeout } from 'timers/promises'
import { LauncherAppPlugin } from '~/app'
import {
  getDefaultXmclApiEndpoints,
  resolveBootXmclApiEnvironment,
  XMCL_API_ENVIRONMENT_FLIGHT,
  XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT,
  type XmclApiEnvironment,
} from '~/app/xmclApiBaseUrl'
import { kSettings } from '~/settings'
import { kClientToken } from '../client_token'
import { kFlights } from '../flights'

const BUILTIN_FLIGHTS = {
}

export const DEVELOPMENT_XMCL_BILLING_API_BASE_URL = 'https://api-staging.xmcl.app'

export function flightsCacheFilename(environment: XmclApiEnvironment = 'production'): string {
  return environment === 'staging' ? 'flights-staging.json' : 'flights.json'
}

export function applyRuntimeApiEnvironmentFlight(
  flights: Record<string, any>,
  environment: XmclApiEnvironment,
  overriddenByEnv = false,
) {
  // The macOS staging runner must not inherit a custom production origin from
  // the QA profile or remote flights. Keep the persisted settings unchanged.
  if (environment === 'staging' && process.env.XMCL_QA_SECURE_STORAGE_PREFLIGHT === '1') {
    delete flights.xmclApiBaseUrl
    delete flights.xmclBillingApiBaseUrl
  }
  flights[XMCL_API_ENVIRONMENT_FLIGHT] = environment
  if (overriddenByEnv) {
    flights[XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT] = true
  } else {
    delete flights[XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT]
  }
  return flights
}

/**
 * Applies remote flights and returns a sanitized copy for disk persistence
 * without runtime-only environment metadata.
 */
export function applyRemoteFlights(
  flights: Record<string, any>,
  remote: Record<string, any>,
  environment: XmclApiEnvironment = 'production',
  overriddenByEnv = false,
) {
  Object.assign(flights, remote)
  const persisted = { ...flights }
  delete persisted[XMCL_API_ENVIRONMENT_FLIGHT]
  delete persisted[XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT]
  applyRuntimeApiEnvironmentFlight(flights, environment, overriddenByEnv)
  return persisted
}

export const pluginFlights: LauncherAppPlugin = async (app) => {
  const logger = app.getLogger('Flights')
  const settings = await app.registry.get(kSettings).catch(() => undefined)
  const { environment: apiEnvironment, overriddenByEnv } = resolveBootXmclApiEnvironment(settings)
  const defaultEndpoints = getDefaultXmclApiEndpoints(apiEnvironment)
  if (apiEnvironment === 'staging') {
    logger.log(
      `Using XMCL staging API endpoints (${defaultEndpoints.common}, ${defaultEndpoints.ai}, ${defaultEndpoints.signaling})${overriddenByEnv ? ' [XMCL_API_ENV]' : ''}`,
    )
  }

  const fetchFlights = async (output: Record<string, any>, cachedPath: string) => {
    try {
      const clientSession = await app.registry.get(kClientToken)
      const build = app.build
      const queryString = `version=${app.version}&build=${build}&locale=${app.host.getLocale()}&clientToken=${clientSession}`
      const primary = await app
        .fetch(`${defaultEndpoints.common}/flights?${queryString}`)
        .catch(() => undefined)
      // Regional edges can return a 404 instead of failing the connection.
      // Only fall back to the production Azure mirror when running on production.
      const resp =
        primary?.ok || apiEnvironment !== 'production'
          ? primary
          : await app.fetch(
              `https://xmcl-core-api.azurewebsites.net/api/flights?${queryString}`,
            )
      if (!resp || resp.status !== 200) {
        logger.error(new Error(`Failed to fetch flights: ${resp?.status ?? 'network_error'}`))
        return
      }
      const result = await resp.json()
      const persisted = applyRemoteFlights(output, result, apiEnvironment, overriddenByEnv)
      logger.log('Fetched flights', JSON.stringify(output))
      // Write to cache
      await writeFile(cachedPath, JSON.stringify(persisted))
    } catch (e) {
      const err = e as any
      if (err.code === 'ENOTFOUND' && err.syscall === 'getaddrinfo' && err.message === 'net::ERR_INTERNET_DISCONNECTED') {
        logger.warn('Failed to fetch flights: Network error. Please check your network connection.')
      } else {
        logger.error(e as Error)
      }
    }
  }
  const readCachedFlights = async (output: Record<string, any>, cachedPath: string) => {
    try {
      const cached = JSON.parse(await readFile(cachedPath, 'utf-8'))
      for (const [k, v] of Object.entries(cached)) {
        if (
          k === XMCL_API_ENVIRONMENT_FLIGHT ||
          k === XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT
        ) {
          continue
        }
        output[k] = v
      }
      applyRuntimeApiEnvironmentFlight(output, apiEnvironment, overriddenByEnv)
      return false
    } catch {
      return true
    }
  }
  const readFlights = async (output: Record<string, any>, cachedPath: string) => {
    if (await readCachedFlights(output, cachedPath)) {
      await Promise.race([fetchFlights(output, cachedPath), setTimeout(2000)])
    } else {
      fetchFlights(output, cachedPath).catch(() => { })
    }
  }
  try {
    const filtered = applyRuntimeApiEnvironmentFlight(
      { ...BUILTIN_FLIGHTS },
      apiEnvironment,
      overriddenByEnv,
    ) as Record<string, any>
    const cachedPath = join(app.appDataPath, flightsCacheFilename(apiEnvironment))
    const promise = readFlights(filtered, cachedPath).then(() => {
      logger.log('Flights loaded', JSON.stringify(filtered))
    })

    app.protocol.registerHandler('http', async ({ request, response }) => {
      if (request.url.host === 'launcher' && request.url.pathname === '/flights') {
        await promise
        response.status = 200
        const jsContent = `window.flights = ${JSON.stringify(filtered)}`
        response.headers = {
          'content-type': 'application/javascript',
        }
        response.body = jsContent
      }
    })

    app.registry.register(kFlights, filtered)
  } catch {
    app.registry.register(
      kFlights,
      applyRuntimeApiEnvironmentFlight({ ...BUILTIN_FLIGHTS }, apiEnvironment, overriddenByEnv),
    )
  }
}
