import {
  AgentServiceKey,
  LaunchServiceKey,
  type AgentMessage,
  type AgentRunEvent,
  type BuiltinAgentUpstreamProvider,
} from '@xmcl/runtime-api'
import type { InjectionKey, Ref } from 'vue'
import { onScopeDispose, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { kInstances } from '../instances'
import { useService } from '../service'
import { kUserContext } from '../user'
import { injection } from '@/util/inject'
import { useLocalAgent, type AgentContextUsage } from './local'
import { useAgentToolFactory } from './tools'
import { useAgentChatStatus } from '../agentChat'
import { migrateLegacyLauncherConversations } from './migration'
import { drainAgentPassiveEvents, enqueueAgentPassiveEvent } from './passiveEvents'

export * from './local'
export * from './ui'
export * from './cssAgent'

export interface AgentSession {
  readonly available: Readonly<Ref<boolean>>
  readonly running: Ref<boolean>
  readonly runError: Ref<string>
  readonly messages: Ref<AgentMessage[]>
  readonly events: Ref<AgentRunEvent[]>
  readonly contextUsage: Readonly<Ref<AgentContextUsage>>
  readonly providerOverride: Ref<BuiltinAgentUpstreamProvider | undefined>
  loadConversationForCurrentInstance(): Promise<void>
  replaceMessages(messages: AgentMessage[]): Promise<void>
  send(userInput: string): Promise<void>
  reset(): Promise<void>
  abort(): void
}

export function useAgent(): AgentSession {
  const { locale } = useI18n()
  const router = useRouter()
  const { allInstances, selectedInstance } = injection(kInstances)
  const { userProfile } = injection(kUserContext)
  const service = useService(AgentServiceKey)
  const launchService = useService(LaunchServiceKey)
  const tools = useAgentToolFactory()
  const local = useLocalAgent({
    agentId: 'launcher',
    getScope: () => selectedInstance.value,
    getLocale: () => locale.value,
    getUserId: () => userProfile.value?.id || undefined,
    getPassiveContext: context => ({
      userId: context.userId,
      page: router.currentRoute.value.fullPath,
    }),
    drainPassiveEvents: context => drainAgentPassiveEvents(context.scope),
    createTools: tools.createLauncherTools,
    getSessionContext: context => {
      const instance = allInstances.value.find(value => value.path === context.scope)
      return {
        instancePath: context.scope,
        instanceName: instance?.name ?? '(unknown)',
        runtime: instance?.runtime ?? {},
        userId: context.userId,
        page: router.currentRoute.value.fullPath,
      }
    },
  })

  const onGameStart = (event: Parameters<Parameters<typeof launchService.on<'minecraft-start'>>[1]>[0]) => {
    enqueueAgentPassiveEvent(event.gameDirectory, {
      type: 'game-start',
      pid: event.pid,
      launchId: event.launchId,
      launchPath: `launches/${event.launchId}`,
      side: event.side ?? 'client',
      version: event.version,
      minecraft: event.minecraft,
    })
  }
  const onGameExit = (event: Parameters<Parameters<typeof launchService.on<'minecraft-exit'>>[1]>[0]) => {
    enqueueAgentPassiveEvent(event.gameDirectory, {
      type: 'game-exit',
      pid: event.pid,
      launchId: event.launchId,
      launchPath: `launches/${event.launchId}`,
      side: event.side ?? 'client',
      code: event.code,
      signal: event.signal,
      duration: event.duration,
      crashed: !!(event.crashReport || event.crashReportLocation),
    })
  }
  launchService.on('minecraft-start', onGameStart)
  launchService.on('minecraft-exit', onGameExit)
  onScopeDispose(() => {
    launchService.removeListener('minecraft-start', onGameStart)
    launchService.removeListener('minecraft-exit', onGameExit)
  })

  // Defer legacy conversation migration and instance-switch history loading
  // until the agent is first activated (chat opened or send/load called).
  let activated = false
  let migrationReady: Promise<void> | undefined
  function ensureActivated() {
    if (!migrationReady) {
      migrationReady = migrateLegacyLauncherConversations(service)
    }
    if (!activated) {
      activated = true
    }
    return migrationReady
  }

  watch(selectedInstance, (scope) => {
    if (activated && scope) void ensureActivated().then(() => local.load(scope))
  })

  return {
    ...local,
    loadConversationForCurrentInstance: async () => {
      await ensureActivated()
      await local.load(selectedInstance.value)
    },
    send: async (userInput: string) => {
      await ensureActivated()
      await local.send(userInput)
    },
    replaceMessages: async (messages: AgentMessage[]) => {
      await ensureActivated()
      await local.replaceMessages(messages)
    },
    reset: async () => {
      await ensureActivated()
      await local.reset()
    },
  }
}

export const kAgent: InjectionKey<AgentSession> = Symbol('Agent')

export function installAgentDevLauncher(session: AgentSession, enabled: Ref<boolean>) {
  const chatStatus = useAgentChatStatus()
  const surface = {
    send: (input: string) => session.send(input).catch((error) => console.error('[agent]', error)),
    reset: () => session.reset(),
    abort: () => session.abort(),
    show: () => { chatStatus.shown.value = true },
    hide: () => { chatStatus.shown.value = false },
    get running() { return session.running.value },
    get runError() { return session.runError.value },
    get messages() { return session.messages.value },
    get events() { return session.events.value },
    get provider() { return session.providerOverride.value },
    setProvider: (provider?: BuiltinAgentUpstreamProvider) => { session.providerOverride.value = provider },
    setMessages: (messages: AgentMessage[]) => session.replaceMessages(messages),
  }
  // Only expose the debug surface while developer mode is on; the whole agent
  // feature is developer-mode gated, so it is never present on a default install.
  watch(enabled, (on) => {
    if (on) (window as any).__xmcl_agent = surface
    else delete (window as any).__xmcl_agent
  }, { immediate: true })
  watch(session.available, available => {
    console.info(available ? '[agent] ready' : '[agent] disabled (API key missing)')
  }, { immediate: true })
}
