import { AgentServiceKey } from '@xmcl/runtime-api'
import { useI18n } from 'vue-i18n'
import { useService } from '../service'
import { kUserContext } from '../user'
import { injection } from '@/util/inject'
import { useLocalAgent, type LocalAgentSession } from './local'
import { migrateLegacyCssConversation } from './migration'

export type CssAgentSession = LocalAgentSession

export function useCssAgent(): CssAgentSession {
  const { locale } = useI18n()
  const { userProfile } = injection(kUserContext)
  const service = useService(AgentServiceKey)
  const local = useLocalAgent({
    agentId: 'css',
    getScope: () => 'global',
    getLocale: () => locale.value,
    getUserId: () => userProfile.value?.id || undefined,
  })
  void migrateLegacyCssConversation(service).then(() => local.load())
  return local
}
