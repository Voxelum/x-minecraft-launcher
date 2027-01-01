import { uiJourney } from '@/uiJourney'
import { kXmclAccount } from '@/composables/xmclAccount'
import { injection } from '@/util/inject'
import { ref, watch, type InjectionKey, type Ref } from 'vue'
import { useDialog } from './dialog'

export const MultiplayerLoginDialogKey = 'multiplayer-login'

export interface XmclLoginPrompt {
  icon?: string
  title?: string
  description?: string
}

function useXmclAccountState() {
  return injection(kXmclAccount)
}

export interface MultiplayerEntryController {
  account: ReturnType<typeof useXmclAccountState>['account']
  busy: ReturnType<typeof useXmclAccountState>['busy']
  error: ReturnType<typeof useXmclAccountState>['error']
  isShown: Ref<boolean>
  prompt: Ref<XmclLoginPrompt | undefined>
  request: () => void
  requestWith: (onAuthenticated: () => void, prompt?: XmclLoginPrompt) => void
  cancel: () => void
  handoff: (action: () => Promise<void>) => Promise<void>
  authorizeProvider: ReturnType<typeof useXmclAccountState>['authorizeProvider']
}

export const kMultiplayerEntry: InjectionKey<MultiplayerEntryController> =
  Symbol('MultiplayerEntry')

export function createMultiplayerEntryController<T>(
  account: Ref<T | undefined>,
  isShown: Ref<boolean>,
  showDialog: () => void,
  hideDialog: () => void,
  openWindow: () => void,
  blocked: () => boolean = () => false,
) {
  const authenticated = () => blocked() ? undefined : account.value
  let waitingForLogin = false
  let handingOff = false
  let pendingAction: (() => void) | undefined
  const prompt = ref<XmclLoginPrompt | undefined>(undefined)

  const stopShownWatch = watch(isShown, (shown, wasShown) => {
    if (wasShown && !shown && waitingForLogin && !handingOff) {
      waitingForLogin = false
      pendingAction = undefined
      prompt.value = undefined
    }
  })
  const stopAccountWatch = watch(authenticated, (value) => {
    if (!value || !waitingForLogin) return
    const action = pendingAction ?? openWindow
    waitingForLogin = false
    pendingAction = undefined
    prompt.value = undefined
    hideDialog()
    action()
  })

  function requestWith(onAuthenticated: () => void, nextPrompt?: XmclLoginPrompt) {
    if (authenticated()) {
      onAuthenticated()
      return
    }
    pendingAction = onAuthenticated
    prompt.value = nextPrompt
    waitingForLogin = true
    showDialog()
  }

  function request() {
    uiJourney.recordAction('multiplayer.open')
    requestWith(openWindow, undefined)
  }

  function cancel() {
    waitingForLogin = false
    pendingAction = undefined
    prompt.value = undefined
    hideDialog()
  }

  async function handoff(action: () => Promise<void>) {
    handingOff = true
    hideDialog()
    try {
      await action()
    } finally {
      handingOff = false
      if (waitingForLogin && !authenticated()) showDialog()
    }
  }

  return {
    prompt,
    request,
    requestWith,
    cancel,
    handoff,
    dispose() {
      stopShownWatch()
      stopAccountWatch()
    },
  }
}

export function useMultiplayerEntry(): MultiplayerEntryController {
  const xmclAccount = useXmclAccountState()
  const router = useRouter()
  const { isShown, show, hide } = useDialog(MultiplayerLoginDialogKey)
  const controller = createMultiplayerEntryController(
    xmclAccount.account,
    isShown,
    show,
    hide,
    async () => {
      await router.push('/multiplayer')
    },
    () => xmclAccount.loginPending.value || xmclAccount.storageFailed.value,
  )

  return {
    account: xmclAccount.account,
    busy: xmclAccount.busy,
    error: xmclAccount.error,
    isShown,
    prompt: controller.prompt,
    authorizeProvider: xmclAccount.authorizeProvider,
    request: controller.request,
    requestWith: controller.requestWith,
    cancel: controller.cancel,
    handoff: controller.handoff,
  }
}
