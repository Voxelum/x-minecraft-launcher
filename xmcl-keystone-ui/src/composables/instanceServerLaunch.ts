import { InjectionKey } from 'vue'
import type { RendererActionScope } from '@/rendererAction'

export const kInstanceServerLaunch: InjectionKey<ReturnType<typeof useInstanceServerLaunch>> =
  Symbol('InstanceServerLaunch')

export interface ServerLaunchSecondaryAction {
  label: string
  icon?: string
  disabled?: boolean
  loading?: boolean
}

export interface ServerLaunchTogetherMeta {
  region?: string
  address?: string
  statusText?: string
  statusColor?: string
}

/**
 * Shared state + action bridge for launching the dedicated local server.
 *
 * The heavy configuration UI lives in `BaseSettingServerRun.vue`, which
 * registers its launch/kill handlers and mirrors its readiness state here so
 * the header (`BaseSettingExtension.vue`) can show the primary action button.
 */
export function useInstanceServerLaunch() {
  const loading = ref(false)
  /** Whether the server can be launched (EULA accepted). */
  const canLaunch = ref(false)
  /** Whether a dedicated server process is currently running. */
  const running = ref(false)
  /** Whether the run-server view is mounted (so the header should show its action). */
  const active = ref(false)
  const port = ref(25565)
  const maxPlayers = ref(20)
  /** Current management target shown by the server tab. */
  const target = ref<'local' | 'remote' | 'together'>('local')
  /** Optional custom label for the header primary button (e.g. "Stop & save" in Together mode). */
  const primaryLabel = ref<string>()
  /** Optional secondary pill CTA in the header (e.g. "Play & join" when Together server is online). */
  const secondaryAction = ref<ServerLaunchSecondaryAction>()
  /** Optional metadata pills shown in the header when target === 'together'. */
  const togetherMeta = ref<ServerLaunchTogetherMeta>()

  let onLaunch: (() => Promise<void> | void) | undefined
  let onKill: (() => void) | undefined
  let onSecondary: (() => Promise<void> | void) | undefined
  let onPrepare: ((action?: RendererActionScope) => Promise<string>) | undefined
  let onApplyConfiguration: ((action?: RendererActionScope) => Promise<void>) | undefined

  function setHandlers(handlers: {
    launch?: () => Promise<void> | void
    kill?: () => void
    secondary?: () => Promise<void> | void
  }) {
    onLaunch = handlers.launch
    onKill = handlers.kill
    onSecondary = handlers.secondary
  }

  async function runSecondaryAction() {
    if (!onSecondary) return
    await onSecondary()
  }

  function setPreparationHandlers(handlers: {
    prepare?: (action?: RendererActionScope) => Promise<string>
    applyConfiguration?: (action?: RendererActionScope) => Promise<void>
  }) {
    onPrepare = handlers.prepare
    onApplyConfiguration = handlers.applyConfiguration
  }

  async function prepareServer(action?: RendererActionScope) {
    if (!onPrepare) throw new Error('Server configuration is not ready.')
    return onPrepare(action)
  }

  async function applyServerConfiguration(action?: RendererActionScope) {
    if (!onApplyConfiguration) throw new Error('Server configuration is not ready.')
    await onApplyConfiguration(action)
  }

  async function launchServer() {
    if (loading.value || !onLaunch) return
    try {
      loading.value = true
      await onLaunch()
    } finally {
      loading.value = false
    }
  }

  function killServer() {
    onKill?.()
  }

  return {
    loading,
    canLaunch,
    running,
    active,
    port,
    maxPlayers,
    target,
    primaryLabel,
    secondaryAction,
    togetherMeta,
    setHandlers,
    setPreparationHandlers,
    prepareServer,
    applyServerConfiguration,
    launchServer,
    killServer,
    runSecondaryAction,
  }
}
