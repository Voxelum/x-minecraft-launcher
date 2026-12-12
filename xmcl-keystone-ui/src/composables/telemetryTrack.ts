import { setRendererTelemetryEnabled } from '@/telemetry'
import { uiJourney } from '@/uiJourney'
import type { Settings, SharedState } from '@xmcl/runtime-api'
import type { Ref } from 'vue'

export function useTelemetryTrack(settings: Ref<SharedState<Settings> | undefined>) {
  const router = useRouter()

  watch(
    settings,
    (s, _, onCleanup) => {
      if (!s) {
        setRendererTelemetryEnabled(false)
        return
      }
      const syncEnabled = () => {
        setRendererTelemetryEnabled(!s.disableTelemetry)
      }
      syncEnabled()
      s.subscribe('disableTelemetrySet', syncEnabled)
      s.subscribe('config', syncEnabled)
      onCleanup(() => {
        s.unsubscribe('disableTelemetrySet', syncEnabled)
        s.unsubscribe('config', syncEnabled)
      })
    },
    { immediate: true },
  )

  const isSetupBootstrap = () =>
    typeof location !== 'undefined' && location.search.includes('bootstrap')
  const recordCurrentRoute = (path: string) => {
    uiJourney.recordRoute(isSetupBootstrap() && path === '/' ? '/setup' : path)
  }
  recordCurrentRoute(router.currentRoute.value.path)
  const removeAfterEach = router.afterEach((to) => {
    recordCurrentRoute(to.path)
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
