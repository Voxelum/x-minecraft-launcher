import { useDebounceFn, useEventBus } from '@vueuse/core'
import { InstanceServiceKey } from '@xmcl/runtime-api'
import { computed, onScopeDispose, shallowReactive, watch, type Ref } from 'vue'
import { injection } from '@/util/inject'
import { kSettingsState } from './setting'
import { useService } from './service'

/**
 * Emitted with an instance path after its modpack metadata (including the
 * recorded pack version) is saved, so the version cache refreshes
 * immediately instead of waiting for the next instance mutation.
 */
export const instanceModpackVersionBus = useEventBus<string>('instance-modpack-version')

/** The schema default stands for 'not recorded' and is never displayed. */
const DEFAULT_MODEPACK_VERSION = '0.0.1'

/** Cached displayable versions, keyed by instance path. Shared by all items. */
const modpackVersions = shallowReactive(new Map<string, string>())

/**
 * Pack-version suffix state for one instance (sidebar items and the
 * instance page header). While the global toggle is enabled the recorded
 * version is fetched lazily and cached; the cache refreshes when the toggle
 * turns on, when the instance object is replaced by an edit (a new identity
 * means instance.json changed), and when the settings page saves new
 * metadata. Turning the toggle off clears the cached entry so the suffix
 * disappears immediately.
 */
export function useModpackVersionSuffix(path: Ref<string>, instance: Ref<{ path: string } | undefined>) {
  const { getInstanceModpackMetadata } = useService(InstanceServiceKey)
  const { state: settingsState } = injection(kSettingsState)
  const enabled = computed(() => settingsState.value?.sidebarModpackVersion ?? false)

  async function refresh() {
    const instancePath = path.value
    if (!enabled.value || !instancePath) return
    try {
      const metadata = await getInstanceModpackMetadata(instancePath)
      const version = metadata?.modpackVersion
      if (version && version !== DEFAULT_MODEPACK_VERSION) modpackVersions.set(instancePath, version)
      else modpackVersions.delete(instancePath)
    } catch {
      modpackVersions.delete(instancePath)
    }
  }

  watch(enabled, (on) => {
    if (on) void refresh()
    else modpackVersions.delete(path.value)
  }, { immediate: true })

  const debouncedRefresh = useDebounceFn(() => void refresh(), 500)
  watch(instance, debouncedRefresh)

  const offBus = instanceModpackVersionBus.on((savedPath) => {
    if (savedPath === path.value) void refresh()
  })
  onScopeDispose(offBus)

  return { enabled, versions: modpackVersions, refresh }
}
