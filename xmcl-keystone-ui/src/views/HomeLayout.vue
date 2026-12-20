<template>
  <div
    ref="containerRef"
    class="home-page visible-scroll relative flex max-h-full flex-1 flex-col overflow-x-hidden"
    :style="{ scrollbarGutter: 'stable' }"
    @wheel.stop
    @scroll.passive="onScroll"
  >
    <HomeModrinthHeader v-if="modrinthLayout" class="sticky top-0 z-20" :scrolled="!arrivedState.top" />
    <HomeHeader v-else class="sticky top-0 z-20" :scrolled="!arrivedState.top" />

    <!-- This is to fix strange hover color issue... -->
    <router-view v-slot="{ Component }">
      <transition name="fade-transition" mode="out-in" @after-enter="end" @leave="start">
        <component :is="Component" />
      </transition>
    </router-view>

    <HomeDropModpackDialog />
    <HomeLaunchMultiInstanceDialog />
    <HomeLaunchStatusDialog />
    <HomeInstanceInstallDialog />
    <HomeUnresolvedFilesDialog />
    <AppCollectionDialog />
  </div>
</template>

<script lang="ts" setup>
import { kInstance } from '@/composables/instance'
import { usePresence } from '@/composables/presence'
import { kCompact, useCompactScroll } from '@/composables/scrollTop'
import { useBlockSharedTooltip } from '@/composables/sharedTooltip'
import { injection } from '@/util/inject'
import { useScroll } from '@vueuse/core'
import { useInstanceServerStatus } from '../composables/serverStatus'
import HomeHeader from './HomeHeader.vue'
import HomeModrinthHeader from './HomeModrinthHeader.vue'
import { useActiveModrinthInstanceLayout } from '@/composables/uiLayout'
import HomeInstanceInstallDialog from './HomeInstanceInstallDialog.vue'
import HomeLaunchMultiInstanceDialog from './HomeLaunchMultiInstanceDialog.vue'
import HomeUnresolvedFilesDialog from './HomeUnresolvedFilesDialog.vue'
import HomeLaunchStatusDialog from './HomeLaunchStatusDialog.vue'
import AppCollectionDialog from './AppCollectionDialog.vue'
import HomeDropModpackDialog from './HomeDropModpackDialog.vue'
import { useGamepadInnerNav } from '@/composables/gamepad'

const router = useRouter()
const modrinthLayout = useActiveModrinthInstanceLayout()

// Gamepad triggers (L2/R2) cycle through the instance pages.
const HOME_GROUP = ['/', '/mods', '/resourcepacks', '/shaderpacks', '/save']
useGamepadInnerNav({
  handler: (dir) => {
    const cur = router.currentRoute.value.path
    const idx = HOME_GROUP.indexOf(cur)
    if (idx === -1) return
    const next =
      dir === 'next'
        ? (idx + 1) % HOME_GROUP.length
        : (idx - 1 + HOME_GROUP.length) % HOME_GROUP.length
    router.push(HOME_GROUP[next])
  },
  disabled: () => !HOME_GROUP.includes(router.currentRoute.value.path),
})

const removeAfterEach = router.afterEach((r) => {
  document.title = `XMCL - ${r.fullPath}`
  if (containerRef.value) {
    containerRef.value.scrollTop = 0
  }
})

onUnmounted(() => {
  removeAfterEach()
})

const { isServer, instance, path } = injection(kInstance)

// Routes that only exist for client instances; a server instance parked on
// any of them is a transient mismatch until the sync below corrects it.
const CLIENT_ONLY_ROUTES = ['/', '/resourcepacks', '/shaderpacks', '/save']

// Keep the dedicated-server page in sync with the selected instance. Watch
// the stable path/type fields explicitly: the instance list can refresh or
// replace its objects while the selected path itself remains unchanged.
// While the store lookup has not resolved yet (EMPTY fallback), neither
// branch may act: redirecting on the unresolved type used to send server
// instances to the client main page (`/`) mid-refresh. The current route is
// part of the sources so the sync self-heals whenever a redirect is missed
// (e.g. the post-delete auto-selection landing on a client overview route).
watch(
  [() => path.value, () => instance.value.path, () => instance.value.instanceType, () => router.currentRoute.value.path],
  ([selectedPath, resolvedPath, instanceType, route]) => {
    if (!selectedPath || selectedPath !== resolvedPath) return
    // Only redirect on instance changes (and initial selection), not when the
    // user deliberately opens Mods or another page for a server instance.
    if (
      instanceType === 'serverInstance' &&
      route !== '/server-instance' &&
      CLIENT_ONLY_ROUTES.includes(route)
    ) {
      void router.replace('/server-instance')
    } else if (route === '/server-instance' && instanceType !== 'serverInstance') {
      void router.replace('/')
    }
  },
  { immediate: true, flush: 'post' },
)

const { refreshIfStale } = useInstanceServerStatus(instance)
const containerRef = ref(null as null | HTMLDivElement)

onMounted(() => {
  if (isServer.value) {
    refreshIfStale()
  }
})

const { t } = useI18n()
usePresence(
  computed(() =>
    t('presence.instance', {
      instance: instance.value.name,
      minecraft: instance.value.runtime.minecraft || '',
      forge: instance.value.runtime.forge || '',
      fabric: instance.value.runtime.fabricLoader || '',
    }),
  ),
)

const compact = injection(kCompact)
const onScroll = useCompactScroll(compact)

const { start, end } = useBlockSharedTooltip()

const { arrivedState } = useScroll(containerRef)
provide('scroll', arrivedState)

// Scroll
provide('scrollElement', containerRef)
</script>

<style>
.home-page::-webkit-scrollbar-track {
  margin-top: 4px;
  margin-bottom: 12px;
}

.v-dialog__content--active {
  -webkit-app-region: no-drag;
  user-select: auto;
}
.v-dialog {
  -webkit-app-region: no-drag;
  user-select: auto;
}

.pointer * {
  cursor: pointer !important;
}
</style>
