import { createGlobalState, useLocalStorage } from '@vueuse/core'
import { type InjectionKey, ref, watch } from 'vue'
import { useGamepad } from './gamepad'
import { BaseServiceKey } from '@xmcl/runtime-api'
import { useService } from './service'

export const useBigPicture = createGlobalState(() => {
  const isBigPicture = ref(false)
  const defaultLaunch = useLocalStorage('big_picture_default_launch', false)
  const autoOnGamepad = useLocalStorage('big_picture_auto_gamepad', false)
  const userExitedInSession = ref(false)
  const pendingBigPicture = ref(false)
  let ownedFullscreen = false
  let fullscreenTransitionId = 0

  const gamepad = useGamepad()
  const isConsoleOrDeck = ref(false)

  function isBootstrapSetup() {
    return typeof location !== 'undefined' && location.search.includes('bootstrap')
  }

  // Reconcile our owned-fullscreen flag when the browser/OS leaves fullscreen externally
  if (typeof document !== 'undefined') {
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) {
        ownedFullscreen = false
      }
    })
  }

  // Detect Steam Deck, Gamescope, handheld console, or explicit --big-picture CLI flag
  const { getEnvironment } = useService(BaseServiceKey)
  getEnvironment()
    .then((env) => {
      if (env?.steamDeck || env?.bigPictureRequested) {
        isConsoleOrDeck.value = Boolean(env?.steamDeck)
        if (!userExitedInSession.value && !isBigPicture.value) {
          enterBigPicture()
        }
      }
    })
    .catch(() => {})

  // Auto-enter Big Picture Mode on startup if:
  // 1. Running on Steam Deck / handheld console environment, OR
  // 2. The user explicitly enabled "Launch in Big Picture by default", OR
  // 3. A real physical gamepad is connected AND "Auto-enter on Controller Connected" is enabled.
  if (defaultLaunch.value && !userExitedInSession.value && !isBigPicture.value) {
    enterBigPicture()
  }
  watch(
    [() => gamepad.connected.value, isConsoleOrDeck],
    ([connected, isConsole]) => {
      if (userExitedInSession.value) return

      if (isConsole) {
        if (!isBigPicture.value) {
          enterBigPicture()
        }
      } else if (connected) {
        if (autoOnGamepad.value && !isBigPicture.value) {
          enterBigPicture()
        }
      }
    },
    { immediate: true },
  )

  function enterBigPicture() {
    if (isBootstrapSetup()) {
      pendingBigPicture.value = true
      return
    }
    pendingBigPicture.value = false
    userExitedInSession.value = false
    isBigPicture.value = true
    const reqId = ++fullscreenTransitionId
    try {
      if (
        typeof document !== 'undefined' &&
        document.documentElement &&
        !document.fullscreenElement
      ) {
        document.documentElement
          .requestFullscreen()
          .then(() => {
            if (reqId === fullscreenTransitionId && isBigPicture.value) {
              ownedFullscreen = true
            } else if (document.fullscreenElement) {
              // User exited Big Picture while requestFullscreen was still in flight.
              document.exitFullscreen().catch(() => {})
            }
          })
          .catch(() => {})
      }
    } catch {}
  }

  function exitBigPicture() {
    pendingBigPicture.value = false
    userExitedInSession.value = true
    isBigPicture.value = false
    fullscreenTransitionId++
    try {
      if (ownedFullscreen && typeof document !== 'undefined' && document.fullscreenElement) {
        ownedFullscreen = false
        document.exitFullscreen().catch(() => {})
      }
    } catch {}
  }

  function flushPendingBigPicture() {
    if (pendingBigPicture.value && !isBootstrapSetup() && !userExitedInSession.value) {
      enterBigPicture()
    }
  }

  function toggleBigPicture() {
    if (isBigPicture.value) {
      exitBigPicture()
    } else {
      enterBigPicture()
    }
  }

  function toggleFullscreen() {
    try {
      if (typeof document === 'undefined' || !document.documentElement) return
      if (document.fullscreenElement) {
        ownedFullscreen = false
        document.exitFullscreen().catch(() => {})
      } else {
        document.documentElement
          .requestFullscreen()
          .then(() => {
            ownedFullscreen = true
          })
          .catch(() => {})
      }
    } catch {}
  }

  const virtualKeyboardHandler = ref<((preferSteam?: boolean) => Promise<boolean>) | null>(null)

  function registerVirtualKeyboardHandler(handler: (preferSteam?: boolean) => Promise<boolean>) {
    virtualKeyboardHandler.value = handler
    return () => {
      if (virtualKeyboardHandler.value === handler) {
        virtualKeyboardHandler.value = null
      }
    }
  }

  async function openVirtualKeyboard(preferSteam?: boolean) {
    if (virtualKeyboardHandler.value) {
      return virtualKeyboardHandler.value(preferSteam)
    }
    return false
  }

  return {
    isBigPicture,
    defaultLaunch,
    autoOnGamepad,
    enterBigPicture,
    exitBigPicture,
    flushPendingBigPicture,
    toggleBigPicture,
    toggleFullscreen,
    registerVirtualKeyboardHandler,
    openVirtualKeyboard,
  }
})

export type UseBigPictureReturn = ReturnType<typeof useBigPicture>
export const kBigPicture: InjectionKey<UseBigPictureReturn> = Symbol('BigPicture')
