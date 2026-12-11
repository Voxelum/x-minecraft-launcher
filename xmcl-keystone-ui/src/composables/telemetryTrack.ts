import { setRendererTelemetryEnabled } from '@/telemetry'
import { uiJourney } from '@/uiJourney'
import type { Settings, SharedState } from '@xmcl/runtime-api'
import type { Ref } from 'vue'

export function useTelemetryTrack(settings: Ref<SharedState<Settings> | undefined>) {
  const router = useRouter()

  watch(
    settings,
    (s, _, onCleanup) => {
      if (!s) return
      setRendererTelemetryEnabled(!s.disableTelemetry)
      const onDisableTelemetrySet = (v: boolean) => {
        setRendererTelemetryEnabled(!v)
      }
      s.subscribe('disableTelemetrySet', onDisableTelemetrySet)
      onCleanup(() => s.unsubscribe('disableTelemetrySet', onDisableTelemetrySet))
    },
    { immediate: true },
  )

  uiJourney.recordRoute(router.currentRoute.value.path)
  const removeAfterEach = router.afterEach((to) => {
    uiJourney.recordRoute(to.path)
  })
  const onBeforeUnload = () => {
    void uiJourney.flush('beforeunload')
  }
  window.addEventListener('beforeunload', onBeforeUnload)
  onUnmounted(() => {
    removeAfterEach()
    window.removeEventListener('beforeunload', onBeforeUnload)
  })
}
