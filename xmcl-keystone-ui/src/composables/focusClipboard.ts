import { useDialog } from '@/composables/dialog'
import { kInstances } from '@/composables/instances'
import { AddInstanceDialogKey } from '@/composables/instanceTemplates'
import { parseXmclSharedProfileId } from '@/composables/modpackPaste'
import { injection } from '@/util/inject'
import type { Instance } from '@xmcl/instance'
import { onBeforeUnmount, onMounted, type Ref } from 'vue'

export interface FocusClipboardHandler {
  id: string
  /**
   * Handle the trimmed clipboard text read on window focus.
   * Return `true` when the text was recognized and consumed (stops subsequent handlers).
   */
  handle(text: string): boolean | Promise<boolean>
}

export interface FocusClipboardControllerOptions {
  readClipboard: () => Promise<string>
  isActive?: () => boolean
  handlers: FocusClipboardHandler[]
}

/**
 * Unified clipboard processor triggered when the launcher window regains focus.
 * Reads clipboard text once, deduplicates against the last processed clipboard
 * value so the same link never re-triggers repeatedly, and dispatches in order
 * to registered handlers until one consumes it.
 */
export function createFocusClipboardController(options: FocusClipboardControllerOptions) {
  let lastHandledText: string | undefined
  let inFlight = false

  async function checkClipboard(): Promise<boolean> {
    if (inFlight) return false
    if (options.isActive && !options.isActive()) return false

    inFlight = true
    try {
      const raw = await options.readClipboard().catch(() => '')
      const text = typeof raw === 'string' ? raw.trim() : ''
      if (!text) return false
      if (text === lastHandledText) return false

      for (const handler of options.handlers) {
        const handled = await handler.handle(text)
        if (handled) {
          lastHandledText = text
          return true
        }
      }
      return false
    } finally {
      inFlight = false
    }
  }

  return {
    checkClipboard,
    markHandled(text: string) {
      lastHandledText = text.trim() || undefined
    },
    reset() {
      lastHandledText = undefined
    },
  }
}

/**
 * Checks whether any existing local instance is already bound to the given
 * shared profile ID (either as an `xmcl-profile` upstream or as its owner-side
 * `sharedProfile` binding).
 */
export function hasInstanceForSharedProfile(
  instances: readonly Pick<Instance, 'upstream' | 'sharedProfile'>[],
  profileId: string,
): boolean {
  return instances.some(
    (inst) =>
      (inst.upstream?.type === 'xmcl-profile' && inst.upstream.id === profileId) ||
      inst.sharedProfile?.id === profileId,
  )
}

/**
 * Creates the default shared-profile clipboard handler for window focus.
 * When the clipboard holds an XMCL shared profile short URL (`/p/<id>`) and no
 * existing instance is already linked to that profile, opens AddInstanceDialog
 * pre-populated with that shared profile (with `xmcl-profile` upstream bound).
 */
export function createSharedProfileClipboardHandler(deps: {
  getInstances: () => readonly Pick<Instance, 'upstream' | 'sharedProfile'>[]
  openAddInstance: (url: string) => void
}): FocusClipboardHandler {
  return {
    id: 'xmcl-shared-profile',
    handle(text: string): boolean {
      const profileId = parseXmclSharedProfileId(text)
      if (!profileId) return false
      if (hasInstanceForSharedProfile(deps.getInstances(), profileId)) {
        // Consume silently so we don't keep checking the same link on subsequent focuses
        return true
      }
      deps.openAddInstance(text)
      return true
    },
  }
}

/**
 * Mounts the unified window-focus clipboard handler in the main launcher window.
 */
export function useFocusClipboardHandlers(options: {
  isActive: () => boolean
  extraHandlers?: FocusClipboardHandler[]
}) {
  const { instances } = injection(kInstances)
  const { show: showAddInstance } = useDialog(AddInstanceDialogKey)

  const sharedProfileHandler = createSharedProfileClipboardHandler({
    getInstances: () => instances.value,
    openAddInstance: (url) => showAddInstance({ format: 'xmcl-profile', url }),
  })

  const controller = createFocusClipboardController({
    readClipboard: async () => {
      if (typeof windowController?.readClipboard === 'function') {
        return await windowController.readClipboard()
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        return await navigator.clipboard.readText()
      }
      return ''
    },
    isActive: options.isActive,
    handlers: [sharedProfileHandler, ...(options.extraHandlers ?? [])],
  })

  const onFocus = () => {
    void controller.checkClipboard()
  }

  onMounted(() => {
    window.addEventListener('focus', onFocus)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('focus', onFocus)
  })

  return controller
}
