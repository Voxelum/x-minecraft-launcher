import type { LauncherAppPlugin } from '~/app'
import { kFlights } from '~/infra'
import { kXmclSessionAuthorization, XmclAccountService } from '~/xmclAccount'
import { AgentService, kResolvedAgentProvider } from './AgentService'
import {
  createAgentProtocolHandler,
  resolveBuiltinAgentOrigin,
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
      const flights = await app.registry.get(kFlights).catch(() => undefined)
      return resolveBuiltinAgentOrigin(flights as Record<string, unknown> | undefined)
    },
  ))
}
