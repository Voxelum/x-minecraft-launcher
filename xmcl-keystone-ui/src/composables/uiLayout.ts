import { injection } from '@/util/inject'
import { basename } from '@/util/basename'
import { kInstance } from '@/composables/instance'
import { useLocalStorage } from '@vueuse/core'
import { computed, InjectionKey, Ref } from 'vue'

export function useInstanceLayoutPreferences() {
  const defaultExpanded = useLocalStorage('defaultInstanceExpanded', false, { writeDefaults: false })
  const modes = useLocalStorage('instanceEnabledDashboard', {} as Record<string, boolean>)

  function initializeInstance(path: string) {
    modes.value = { ...modes.value, [basename(path)]: defaultExpanded.value }
  }

  return { defaultExpanded, modes, initializeInstance }
}

export function useInstanceFocusMode(path: Ref<string>, isSmall: Ref<boolean>) {
  const { modes } = useInstanceLayoutPreferences()
  return computed({
    get() {
      const isDashboard = modes.value[basename(path.value)]
      if (isDashboard === undefined) return true
      if (isSmall.value) return false
      return !isDashboard
    },
    set(inFocus) {
      modes.value = { ...modes.value, [basename(path.value)]: !inFocus }
    },
  })
}

export function useInFocusMode() {
  return injection(kInFocusMode)
}
/**
 * Represent whether the UI is in focus mode
 */
export const kInFocusMode: InjectionKey<Ref<boolean>> = Symbol('InFocusMode')

/**
 * Whether instance pages mirror the Modrinth App layout (banner header + tab bar).
 */
export function useModrinthInstanceLayout() {
  return useLocalStorage('instanceModrinthLayout', false, { writeDefaults: false })
}

/**
 * Whether instance pages mirror the Modrinth App layout (banner header + tab bar).
 * Dedicated server pages always use it; client instances follow the preference.
 */
export function useActiveModrinthInstanceLayout() {
  const preference = useModrinthInstanceLayout()
  try {
    const { instance } = injection(kInstance)
    return computed(() => (instance.value.instanceType === 'serverInstance' ? true : preference.value))
  } catch {
    // Outside an instance context (e.g. unit tests) there is no instance to
    // special-case; fall back to the plain preference.
    return preference
  }
}
