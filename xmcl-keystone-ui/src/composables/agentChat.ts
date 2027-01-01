import { computed, onMounted, onScopeDispose, onUnmounted, ref, reactive, type Ref } from 'vue'
import { useAiVisible } from '@/composables/aiVisibility'
import { useAgentConfirmation } from './agent/confirm'
import { useAgentSettings } from './agent/settings'
import { useOmniDialog } from './omniDialog'

const runningSessions = reactive(new Set<Ref<boolean>>())
const agentChatRunning = computed(() => {
  for (const r of runningSessions) {
    if (r.value) return true
  }
  return false
})

/**
 * Register a reactive `running` ref from an agent session so global UI
 * indicators (like sidebar spinners) reflect active runs even when
 * `AppAgentChat` is not mounted. Automatically unregisters on scope dispose.
 */
export function registerAgentRunning(runningRef: Ref<boolean>) {
  runningSessions.add(runningRef)
  onScopeDispose(() => {
    runningSessions.delete(runningRef)
  })
}
// Which agent the chat surface should select the next time it transitions
// from hidden to shown; consumed and reset by AppAgentChat's open watcher.
const pendingAgentKind = ref<'common' | 'css'>('common')

export function usePendingAgentKind() {
  return pendingAgentKind
}

export function useAgentChatStatus() {
  const surface = useOmniDialog()
  const confirmation = useAgentConfirmation()
  return {
    shown: computed({
      get: () => surface.shown.value && surface.mode.value === 'agent',
      set: (value) => {
        if (value) surface.open('agent')
        else if (surface.mode.value === 'agent') surface.close()
      },
    }),
    running: agentChatRunning,
    confirmationPending: confirmation.shown,
  }
}

/** Open the agent chat, optionally prefilling the input and/or selecting the CSS assistant. */
export function useAgentChatOpen() {
  const aiVisible = useAiVisible()
  const status = useAgentChatStatus()
  const surface = useOmniDialog()
  function open(options?: { prompt?: string; kind?: 'common' | 'css' }) {
    if (!aiVisible.value) return
    pendingAgentKind.value = options?.kind ?? 'common'
    if (options?.prompt) surface.agentInput.value = options.prompt
    status.shown.value = true
  }
  return { open }
}

export function useAgentChatEntry() {
  const { open: openChat } = useAgentChatOpen()
  const settings = useAgentSettings()

  function open() {
    openChat()
  }

  return {
    configured: settings.configured,
    open,
  }
}

/** Bind Ctrl/Cmd+Shift+A to open the agent chat. */
export function useAgentChatHotkey(enabled: Ref<boolean> = ref(true)) {
  const { open } = useAgentChatEntry()
  function onKeyDown(e: KeyboardEvent) {
    if (!enabled.value) return
    const mod = e.ctrlKey || e.metaKey
    if (!mod || !e.shiftKey) return
    if (e.code === 'KeyA') {
      e.preventDefault()
      void open()
    }
  }
  onMounted(() => window.addEventListener('keydown', onKeyDown))
  onUnmounted(() => window.removeEventListener('keydown', onKeyDown))
}
