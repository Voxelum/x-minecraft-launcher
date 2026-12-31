<template>
  <div
    ref="headerRef"
    class="modrinth-header select-none px-6 pb-0 pt-6"
    :class="{ 'is-scrolled': scrolled }"
    data-testid="modrinth-header"
    @wheel.stop
  >
    <div class="flex items-center gap-4">
      <div class="modrinth-header__icon flex shrink-0 items-center justify-center overflow-hidden">
        <img
          v-if="favicon"
          :src="favicon"
          alt=""
          class="h-full w-full object-cover"
        >
      </div>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <h1 class="m-0 overflow-hidden text-ellipsis whitespace-nowrap text-2xl font-bold">
          {{ displayName }}
        </h1>
        <div class="flex flex-wrap items-center gap-1">
          <AvatarItemList v-if="!showRouteSlots" :items="items" class="modrinth-header__meta" />
          <div id="modrinth-header-meta-slot" class="flex items-center" />
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-3">
        <div
          v-show="hasContextualPrimaryAction"
          id="modrinth-header-primary-action-slot"
          class="flex items-center justify-end"
        />
        <div
          v-if="showClientLaunchButton"
          class="flex items-center gap-3"
          :class="{ 'pointer-events-none': clientLaunchHandoff }"
        >
          <HomeLaunchButtonStatus :active="active" />
          <HomeLaunchButton
            compact
            @mouseenter="active = true"
            @mouseleave="active = false"
          />
        </div>
      </div>
    </div>

    <nav
      class="modrinth-header__tabs mt-3 flex items-center gap-1"
      role="tablist"
    >
      <router-link
        v-for="tab of tabs"
        :key="tab.to"
        v-slot="{ navigate }"
        :to="tab.to"
        custom
      >
        <button
          role="tab"
          type="button"
          class="modrinth-header__tab flex shrink-0 items-center gap-2 px-4 py-2"
          :class="{ active: isActive(tab.to) }"
          :aria-selected="isActive(tab.to)"
          :data-testid="`modrinth-tab-${tab.id}`"
          @click="navigate"
        >
          <v-icon size="18">
            {{ tab.icon }}
          </v-icon>
          {{ tab.label }}
        </button>
      </router-link>
      <div class="flex-grow" />
      <div class="modrinth-header__right flex items-center gap-2">
        <div id="modrinth-header-search-slot" class="modrinth-header__search flex items-center" />
        <router-view
          v-slot="{ Component }"
          name="actions"
        >
          <component
            :is="Component"
            v-if="showRouteSlots && modrinthVisible"
            class="modrinth-header__actions shrink-0"
          />
        </router-view>
        <!-- Route-gated (not instance-type-gated) so it lingers through the
             type/route handoff instead of blinking out before the server
             actions mount. -->
        <div
          v-if="route.path === '/'"
          class="modrinth-header__actions shrink-0 flex items-center"
        >
          <v-btn
            data-testid="modrinth-header-show-folder"
            v-shared-tooltip="() => t('instance.showInstance')"
            icon
            variant="text"
            :loading="loadingBedrockStorage"
            :aria-label="t('instance.showInstance')"
            @click="showInstanceFolder"
          >
            <v-icon>folder</v-icon>
          </v-btn>
        </div>
      </div>
    </nav>
    <router-view
      v-if="showRouteExtensions && modrinthVisible"
      v-slot="{ Component }"
      name="extensions"
    >
      <component :is="Component" class="modrinth-header__extensions" />
    </router-view>
  </div>
</template>

<script lang="ts" setup>
import AvatarItemList from '@/components/AvatarItemList.vue'
import { useExtensionItemsGamePlay, useExtensionItemsVersion } from '@/composables/extensionItems'
import { kInstance } from '@/composables/instance'
import { useShowInstanceFolder } from '@/composables/instanceFolder'
import { kInstanceVersion } from '@/composables/instanceVersion'
import { useModpackVersionSuffix } from '@/composables/modpackVersionSuffix'
import { useInstanceServerStatus } from '@/composables/serverStatus'
import { useActiveModrinthInstanceLayout } from '@/composables/uiLayout'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { useResizeObserver } from '@vueuse/core'
import { getInstanceIcon } from '@/util/favicon'
import { injection } from '@/util/inject'
import { isBedrockInstance } from '@xmcl/instance'
import HomeLaunchButton from './HomeLaunchButton.vue'
import HomeLaunchButtonStatus from './HomeLaunchButtonStatus.vue'

defineProps<{ scrolled?: boolean }>()

const { instance, name, path, runtime: version } = injection(kInstance)
const { status } = useInstanceServerStatus(instance)
// Same default-icon resolution as the sidebar and every other surface, so a
// freshly created instance without an icon shows its builtin default here
// instead of a placeholder glyph (or a broken raw icon reference).
const favicon = computed(() => getInstanceIcon(instance.value, instance.value.server ? status.value : undefined))
const { versionHeader } = injection(kInstanceVersion)
const isBedrock = computed(() => isBedrockInstance(instance.value))

// "Show game folder" quick action for normal instances (shared composable).
const { showInstanceFolder, loadingBedrockStorage } = useShowInstanceFolder()
const { t } = useI18n()
const route = useRoute()
const isServerInstance = computed(() => instance.value.instanceType === 'serverInstance')
// The recorded modpack version suffix, shared with the sidebar items.
const { versions: modpackVersions } = useModpackVersionSuffix(path, instance)
const modpackVersionSuffix = computed(() => {
  const recorded = modpackVersions.get(path.value)
  return recorded ? ' - ' + recorded : ''
})
const displayName = computed(() => (name.value ? name.value + modpackVersionSuffix.value : 'Minecraft ' + version.value.minecraft))


const active = ref(false)

// HomeLayout keeps this header mounted even when the Modrinth layout is off
// (v-show) so the primary-action teleport target always outlives the pages
// teleporting into it. In the hidden state its named router views must not
// mount, or they would duplicate the ones the plain header renders.
const modrinthVisible = useActiveModrinthInstanceLayout()

const versionItems = useExtensionItemsVersion(instance, versionHeader)
const playDataItems = useExtensionItemsGamePlay(instance)
// Dedicated servers have no client play statistics; keep their meta to version info.
const items = computed(() => isServerInstance.value
  ? [...versionItems.value]
  : [...versionItems.value, ...playDataItems.value])

// The version list exists only for markets that publish dedicated-server
// files through the upstream APIs (Modrinth / CurseForge).
const showUpstreamVersionsTab = computed(() => {
  const up = instance.value.upstream
  return up?.type === 'modrinth-modpack' || up?.type === 'curseforge-modpack'
})

const tabs = computed(() => isServerInstance.value
  ? [
      { id: 'server', to: '/server-instance', icon: 'dns', label: t('server.tabTitle') },
      ...(showUpstreamVersionsTab.value
        ? [{ id: 'upstream', to: '/server-upstream', icon: 'history', label: t('server.versionsTab') }]
        : []),
      { id: 'settings', to: '/base-setting', icon: 'settings', label: t('baseSetting.serverTitle') },
      { id: 'mods', to: '/mods', icon: 'extension', label: t('mod.name', 2) },
    ]
  : [
      { id: 'overview', to: '/', icon: 'dashboard', label: t('setting.modrinthLayoutOverview') },
      { id: 'settings', to: '/base-setting', icon: 'settings', label: t('baseSetting.title', 2) },
      { id: 'mods', to: '/mods', icon: 'extension', label: t('mod.name', 2) },
      { id: 'resourcepacks', to: '/resourcepacks', icon: 'texture', label: t('resourcepack.name', 2) },
      { id: 'shaderpacks', to: '/shaderpacks', icon: 'gradient', label: t('shaderPack.name', 2) },
      { id: 'saves', to: '/save', icon: 'public', label: t('save.name', 2) },
    ])

function isActive(to: string) {
  return to === '/' ? route.path === '/' : route.path.startsWith(to)
}

// Overview and settings pages already show version/launch info in the banner.
const showRouteSlots = computed(() => route.path !== '/' && !route.path.startsWith('/base-setting'))
const isBaseSettingRoute = computed(() => route.path.startsWith('/base-setting'))
const showRouteExtensions = computed(() => showRouteSlots.value || isBaseSettingRoute.value)
const hasContextualPrimaryAction = computed(() => {
  // The dedicated server console teleports its own start/stop control here.
  if (isServerInstance.value) return route.path === '/server-instance'
  if (!isBaseSettingRoute.value) return false
  const target = route.query.target
  return target === 'modpack' || (target === 'server' && !isBedrock.value) || target === 'modrinth-project'
})

// The client launch flow does not apply to dedicated server instances, on
// any of their routes. The route-gated show-game-folder button above bridges
// the instance-type handoff (it lingers through the type/route straddle), so
// the right side never paints empty mid-switch without this leaking the
// client launch button onto dedicated-server routes like /mods.
// During the handoff itself (server type already resolved, route still on the
// client overview) the outgoing client launch button stays on screen as the
// bridge to the teleported server controls, but non-interactive so a click
// cannot launch the wrong thing mid-switch.
const clientLaunchHandoff = computed(() => isServerInstance.value && route.path === '/')
const showClientLaunchButton = computed(() =>
  (!isServerInstance.value || clientLaunchHandoff.value) && !hasContextualPrimaryAction.value)

// The instance-page modpack sidebar sticks right below this bar; publish its
// rendered height so the sticky offset tracks theme, DPI and compact mode.
const headerRef = ref<HTMLElement | null>(null)
useResizeObserver(headerRef, () => {
  const height = headerRef.value?.offsetHeight
  if (height) {
    document.documentElement.style.setProperty('--modrinth-header-h', `${height}px`)
  }
})
onUnmounted(() => {
  document.documentElement.style.removeProperty('--modrinth-header-h')
})
</script>

<style scoped>
.modrinth-header.is-scrolled::before {
  content: '';
  position: absolute;
  inset: 0;
  bottom: -24px;
  z-index: -1;
  pointer-events: none;
  background-image: linear-gradient(var(--app-bar-color, rgb(var(--v-theme-background))), transparent);
  -webkit-backdrop-filter: blur(var(--blur-appbar, 12px));
  backdrop-filter: blur(var(--blur-appbar, 12px));
  -webkit-mask-image: linear-gradient(black 70%, transparent);
  mask-image: linear-gradient(black 70%, transparent);
}

.modrinth-header__meta {
  justify-content: flex-start !important;
}

.modrinth-header__icon {
  width: 72px;
  height: 72px;
  border-radius: 1rem;
  background: rgba(var(--v-theme-on-surface), 0.08);
}

.modrinth-header__extensions {
  display: none !important;
}

.modrinth-header__tabs {
  min-height: 44px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.modrinth-header__right {
  padding-bottom: 4px;
}

.modrinth-header__search :deep(.market-search-field) {
  width: 240px;
  min-width: 220px;
  max-width: 280px;
}

.modrinth-header__search :deep(.v-field) {
  min-height: 34px;
  height: 34px;
}

.modrinth-header__search :deep(.v-field__input) {
  min-height: 34px;
  padding-top: 0;
  padding-bottom: 0;
}

.modrinth-header__actions :deep(.v-btn--icon) {
  width: 34px;
  height: 34px;
}

.modrinth-header__actions :deep(.v-btn--icon .v-icon) {
  font-size: 20px;
}

.modrinth-header__tab {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  opacity: 0.7;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  transition: opacity 0.15s, border-color 0.15s;
}

.modrinth-header__tab:hover {
  opacity: 1;
}

.modrinth-header__tab.active {
  opacity: 1;
  border-bottom-color: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-primary));
}
</style>
