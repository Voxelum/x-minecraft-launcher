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
import { useModrinthInstanceLayout } from '@/composables/uiLayout'
import HomeInstanceInstallDialog from './HomeInstanceInstallDialog.vue'
import HomeLaunchMultiInstanceDialog from './HomeLaunchMultiInstanceDialog.vue'
import HomeUnresolvedFilesDialog from './HomeUnresolvedFilesDialog.vue'
import HomeLaunchStatusDialog from './HomeLaunchStatusDialog.vue'
import AppCollectionDialog from './AppCollectionDialog.vue'
import HomeDropModpackDialog from './HomeDropModpackDialog.vue'
import { useGamepadInnerNav } from '@/composables/gamepad'

const router = useRouter()
const modrinthLayout = useModrinthInstanceLayout()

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
  // Reset the header to its expanded state on every navigation so it never
  // stays collapsed when entering a new page or instance.
  compact.value = false
})

onUnmounted(() => {
  removeAfterEach()
})

const { isServer, instance } = injection(kInstance)

// Reset the header and scroll position when the active instance changes, so the
// header never stays collapsed from the previous instance.
watch(instance, () => {
  if (containerRef.value) {
    containerRef.value.scrollTop = 0
  }
  compact.value = false
  transitioning.value = false
})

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
// Start expanded before the first render so the header does not animate into
// place when entering an instance.
compact.value = false
const transitioning = ref(false)
provide('transitioning', transitioning)
const onScroll = useCompactScroll(compact, transitioning)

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
