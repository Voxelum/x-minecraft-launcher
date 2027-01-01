<template>
  <div
    ref="containerRef"
    class="home-page visible-scroll relative flex max-h-full flex-1 flex-col overflow-x-hidden"
    :style="{ scrollbarGutter: 'stable' }"
    @wheel.stop
    @scroll.passive="onScroll"
  >
    <!-- The Modrinth header owns the #modrinth-header-primary-action-slot
         teleport target that the dedicated-server page and the base-setting
         extension teleport their primary actions into. It must stay mounted
         (v-show) so the target outlives those teleport sources: unmounting the
         header first leaves Vue tearing down teleport content that is already
         detached (null parentNode), which corrupted instance switches and
         swallowed the server launch controls. -->
    <HomeModrinthHeader v-show="modrinthLayout" class="sticky top-0 z-20" :scrolled="!arrivedState.top" />
    <HomeHeader v-if="!modrinthLayout" class="sticky top-0 z-20" :scrolled="!arrivedState.top" />

    <!-- This is to fix strange hover color issue... -->
    <!-- The leaving page is taken out of flow (see .view-fade-leave-active)
         so the crossfade cannot stack both pages in the column. <Transition
         mode="out-in"> is not an option: when its placeholder render unmounts
         the leaving child without running the leave hook, afterLeave never
         fires, isLeaving stays true, and every later render returns the
         placeholder — a permanently blank page body. -->
    <div class="relative flex min-h-0 flex-1 flex-col">
      <router-view v-slot="{ Component }">
        <transition name="view-fade" @after-enter="end" @leave="start">
          <component :is="Component" v-if="pageVisible" :key="viewKey" />
        </transition>
      </router-view>
    </div>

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
import { instanceSelectionMoveBus } from '@/composables/instances'
import { usePresence } from '@/composables/presence'
import { kCompact, useCompactScroll } from '@/composables/scrollTop'
import { useBlockSharedTooltip } from '@/composables/sharedTooltip'
import { injection } from '@/util/inject'
import { useScroll } from '@vueuse/core'
import { useInstanceServerStatus } from '../composables/serverStatus'
import { useService } from '@/composables/service'
import { LaunchServiceKey } from '@xmcl/runtime-api'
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
  // Reset the header to its expanded state on every navigation so it never
  // stays collapsed when entering a new page or instance.
  compact.value = false
})

onUnmounted(() => {
  removeAfterEach()
})

const { isServer, instance, path } = injection(kInstance)

// The mounted page is keyed on the selection path so switching instances
// remounts it (with the view fade). A folder move — e.g. a rename — remaps
// the path to the very same instance; hold the key steady so the page is
// neither remounted nor faded for it.
const viewKey = ref(path.value)
let pendingSelectionMove: { from: string; to: string } | null = null
const stopSelectionMove = instanceSelectionMoveBus.on((e) => {
  pendingSelectionMove = e
})
onUnmounted(() => {
  stopSelectionMove()
})
watch(path, (newPath, oldPath) => {
  if (pendingSelectionMove && pendingSelectionMove.from === oldPath && pendingSelectionMove.to === newPath) {
    pendingSelectionMove = null
    return
  }
  pendingSelectionMove = null
  viewKey.value = newPath
})

// Routes that only exist for client instances; a server instance parked on
// any of them is a transient mismatch until the sync below corrects it.
const CLIENT_ONLY_ROUTES = ['/', '/resourcepacks', '/shaderpacks', '/save']
// Routes that only exist for dedicated servers (the console and its upstream
// version list); a client instance parked on any of them gets the correction
// in the opposite direction.
const SERVER_ONLY_ROUTES = ['/server-instance', '/server-upstream']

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
    } else if (SERVER_ONLY_ROUTES.includes(route) && instanceType !== 'serverInstance') {
      void router.replace('/')
    }
  },
  { immediate: true, flush: 'post' },
)

// The page content stays hidden while the instance store has not resolved,
// and (until the first consistent state) while the route contradicts the
// selected instance type; otherwise boot paints the client page for a few
// frames before the sync watcher redirects server instances. After boot the
// gate releases, so switching instances keeps the pre-gate behavior (the old
// page stays mounted until the new route's component resolves).
const bootSettled = ref(false)
watch(
  [() => path.value, () => instance.value.path, () => router.currentRoute.value.path, () => instance.value.instanceType],
  ([selected, resolved, route, instanceType]) => {
    if (!selected || selected !== resolved) return
    const mismatch = instanceType === 'serverInstance'
      ? CLIENT_ONLY_ROUTES.includes(route)
      : SERVER_ONLY_ROUTES.includes(route)
    if (!mismatch) bootSettled.value = true
  },
  { immediate: true },
)
const pageVisible = computed(() => {
  const selected = path.value
  if (!selected || instance.value.path !== selected) return false
  if (bootSettled.value) return true
  const route = router.currentRoute.value.path
  if (instance.value.instanceType === 'serverInstance') return !CLIENT_ONLY_ROUTES.includes(route)
  return !SERVER_ONLY_ROUTES.includes(route)
})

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
const service = useService(LaunchServiceKey)

onMounted(async () => {
  if (!isServer.value) return
  // Never ping a server that already has a process attached: while it is
  // still booting, every status handshake is answered with a "Server is
  // still starting!" disconnect and floods its console. The server page's
  // ready-probe and status polling own the pings once a process is up;
  // this mount ping only keeps the cache fresh for a stopped server.
  const current = path.value
  const processes = await service.getGameProcesses().catch(() => [])
  if (!current || path.value !== current) return
  const running = processes.some((p) => p.side === 'server' && p.options.gameDirectory === current)
  if (running) return
  refreshIfStale()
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
/* Instance/page switches get their own transition name so their duration can
   match the perceived weight of the root-level settings fade: that one moves
   the whole view and remounts the layout, stretching its 300ms phases, while
   this fade only moves the page body. Same easing as Vuetify's
   fade-transition, longer phases so both feel alike. */
.view-fade-enter-active,
.view-fade-leave-active {
  transition: opacity 0.4s cubic-bezier(0.4, 0, 0.2, 1);
}

.view-fade-enter-from,
.view-fade-leave-to {
  opacity: 0;
}

/* Default (non out-in) mode overlaps leave and enter; keeping the leaving
   page out of flow stops the two pages from stacking in the column while
   the crossfade runs. */
.view-fade-leave-active {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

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
