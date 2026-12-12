import {
  AgentServiceKey,
  PERSONAL_AGENT_SCOPE,
  type AgentMessage,
  type AgentRunEvent,
  type BuiltinAgentUpstreamProvider,
} from '@xmcl/runtime-api'
import type { InjectionKey, Ref } from 'vue'
import { inject } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDedicatedServerBindings } from '../dedicatedServerBindings'
import { kInstances } from '../instances'
import { kInstanceServerLaunch } from '../instanceServerLaunch'
import { useService } from '../service'
import { kUserContext } from '../user'
import { injection } from '@/util/inject'
import { pushAgentBubble, clearAgentBubbles } from './bubbles'
import { useLocalAgent, type AgentContextUsage, type AgentSendOptions } from './local'
import { useAgentSettings } from './settings'
import { useAgentChatOpen, useAgentChatStatus } from '../agentChat'
import { migrateLegacyLauncherConversations } from './migration'

export * from './bubbles'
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
  send(userInput: string, options?: AbortSignal | AgentSendOptions): Promise<void>
  reset(): Promise<void>
  abort(): void
}

export function useAgent(): AgentSession {
  const { locale } = useI18n()
  const router = useRouter()
  const { selectedInstance } = injection(kInstances)
  const { userProfile, gameProfile } = injection(kUserContext)
  const serverLaunch = inject(kInstanceServerLaunch, undefined)
  const { getBoundServiceId } = useDedicatedServerBindings()
  const service = useService(AgentServiceKey)
  const chatStatus = useAgentChatStatus()

  // Unified Personal Agent scope: shares one continuous conversation across all
  // instances and launcher pages while still passing the active instancePath.
  const local = useLocalAgent({
    agentId: 'launcher',
    getScope: () => PERSONAL_AGENT_SCOPE,
    getInstancePath: () => selectedInstance.value || undefined,
    getLocale: () => locale.value,
    getUserId: () => userProfile.value?.id || undefined,
    getProfileName: () => gameProfile.value?.name || undefined,
    getProfileId: () => gameProfile.value?.id || undefined,
    getDedicatedServiceId: () => {
      const instancePath = selectedInstance.value
      return instancePath ? getBoundServiceId(instancePath) : undefined
    },
    getServerTarget: () => (serverLaunch?.active.value ? serverLaunch.target.value : undefined),
    getPage: () => router.currentRoute.value.fullPath,
    onBubble: (bubble) => {
      // Only pop bottom-right game speech bubbles when the full chat overlay is closed
      if (!chatStatus.shown.value) {
        pushAgentBubble(bubble)
      }
    },
  })

  // Defer legacy conversation migration and initial personal history loading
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

  return {
    ...local,
    loadConversationForCurrentInstance: async () => {
      await ensureActivated()
      await local.load(PERSONAL_AGENT_SCOPE)
    },
    send: async (userInput: string, options?: AbortSignal | AgentSendOptions) => {
      await ensureActivated()
      await local.send(userInput, options)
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

export function useAgentBubblePrompt() {
  const agent = injection(kAgent)
  const settings = useAgentSettings()
  const { open: openAgentChat } = useAgentChatOpen()

  async function send(promptText: string) {
    const text = promptText.trim()
    if (!text) return
    await settings.ready
    if (!agent.available.value) {
      await settings.refreshStatus().catch(() => undefined)
    }
    if (!agent.available.value) {
      openAgentChat({ prompt: text, kind: 'common' })
      return
    }
    if (agent.running.value) {
      // Stop the previous in-flight run? Better: open chat only if user wants to see running turn,
      // or show a brief notice bubble without leaving an unsent prompt in the input box.
      openAgentChat({ kind: 'common' })
      return
    }
    pushAgentBubble({
      text,
      tone: 'user',
      durationMs: 6500,
    })
    try {
      await agent.send(text)
    } catch (err) {
      pushAgentBubble({
        text: err instanceof Error ? err.message : String(err),
        tone: 'warning',
        durationMs: 8000,
      })
    }
  }

  return { send }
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
    pushBubble: pushAgentBubble,
    clearBubbles: clearAgentBubbles,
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
