import type { LauncherAppPlugin } from '~/app'
import {
  resolveXmclApiEndpoints,
  XMCL_API_ENVIRONMENT_FLIGHT,
} from '~/app/xmclApiBaseUrl'
import { kFlights } from '~/infra'
import { kXmclSessionAuthorization, XmclAccountService } from '~/xmclAccount'
import { AgentService, kResolvedAgentProvider } from './AgentService'
import {
  createAgentProtocolHandler,
  type AgentXmclAuthorizationRequest,
} from './providerProtocol'

export const pluginAgentProtocol: LauncherAppPlugin = (app) => {
  app.protocol.registerHandler('https', createAgentProtocolHandler(
    async () => {
      const service = await app.registry.getOrCreate(AgentService)
      return service[kResolvedAgentProvider]()
    },
    async (request?: AgentXmclAuthorizationRequest) => {
      const service = await app.registry.getOrCreate(XmclAccountService)
      return service[kXmclSessionAuthorization](request)
    },
    async () => {
      const flights = await app.registry.get(kFlights).catch((): Record<string, any> => ({}))
      const aiOrigin = resolveXmclApiEndpoints(
        flights.xmclApiBaseUrl,
        undefined,
        flights[XMCL_API_ENVIRONMENT_FLIGHT],
      ).ai
      return `${aiOrigin}/v1/chat/completions`
    },
  ))
}
