import { Settings, SharedState } from '@xmcl/runtime-api'
import { InjectionKey, Ref } from 'vue'

export const kCriticalStatus: InjectionKey<ReturnType<typeof useCriticalStatus>> = Symbol('CriticalStatus')

export function useCriticalStatus(settings: Ref<SharedState<Settings> | undefined>) {
  // Only an explicit failure is "not opened". Missing settings or a still-pending
  // open must not flash the startup warning from issue #1962.
  const databaseFailed = computed(() => settings.value?.databaseReady === false)
  const isNoEmptySpace = computed(() => settings.value?.diskFullError ?? false)
  const invalidGameDataPath = computed(() => settings.value?.invalidGameDataPath ?? false)
  const corruptedResourceCount = computed(() => settings.value?.corruptedResourceCount ?? 0)
  return {
    databaseFailed,
    isNoEmptySpace,
    invalidGameDataPath,
    corruptedResourceCount,
  }
}
