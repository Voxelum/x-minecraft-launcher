<template>
  <div v-if="!isHorizontal" class="sidebar-container">
    <div
      data-testid="app-sidebar"
      role="navigation"
      aria-orientation="vertical"
      :aria-label="navigationAriaLabel"
      class="sidebar theme-sidebar non-moveable z-10"
      :class="{ 'sidebar--right': position === 'right' }"
    >
      <div v-roving-tabindex role="group" class="sidebar__section">
        <AppSideBarItem
          id="my-stuff-button"
          data-testid="nav-accounts"
          v-shared-tooltip="() => ({ text: t('myStuff'), direction: tooltipDirection })"
          to="/me"
          :aria-label="myStuffAriaLabel"
          @contextmenu.prevent="onAccountContextMenu"
        >
          <PlayerAvatar
            class="overflow-hidden rounded-full"
            :src="gameProfile?.textures?.SKIN?.url"
            :dimension="32"
          />
        </AppSideBarItem>

        <AppSideBarItem
          data-testid="nav-store"
          v-shared-tooltip="() => ({ text: t('store.name', 2), direction: tooltipDirection })"
          to="/store"
          :aria-label="storeAriaLabel"
        >
          <v-icon class="sidebar-item__icon" :size="28">store</v-icon>
        </AppSideBarItem>

        <AppSideBarItem
          data-testid="nav-agent"
          v-shared-tooltip="() => ({ text: agentTooltip(), direction: tooltipDirection })"
          clickable
          :aria-label="agentAriaLabel"
          @click="openAgent"
        >
          <v-badge
            v-if="agentConfirmationPending"
            data-testid="nav-agent-confirmation"
            color="warning"
            dot
            location="top end"
          >
            <v-icon class="sidebar-item__icon" color="warning" :size="23">priority_high</v-icon>
          </v-badge>
          <v-progress-circular
            v-else-if="agentRunningInBackground"
            data-testid="nav-agent-running"
            class="sidebar-item__icon"
            color="primary"
            indeterminate
            :size="22"
            :width="2"
          />
          <v-icon v-else class="sidebar-item__icon" :size="23">smart_toy</v-icon>
        </AppSideBarItem>
      </div>

      <div class="sidebar__divider" />

      <div ref="instancesScrollEl" v-roving-tabindex role="group" class="sidebar__instances">
        <AppSideBarInstances />
      </div>

      <div class="sidebar__divider" />

      <div v-roving-tabindex role="group" class="sidebar__section">
        <AppSideBarItem
          data-testid="nav-multiplayer"
          v-shared-tooltip="
            () => ({ text: t('multiplayer.togetherName'), direction: tooltipDirection })
          "
          clickable
          :active="isMultiplayerActive"
          :aria-label="multiplayerAriaLabel"
          @click="goMultiplayer"
        >
          <v-icon class="sidebar-item__icon" :size="23">hub</v-icon>
        </AppSideBarItem>

        <AppSideBarItem
          data-testid="nav-settings"
          v-shared-tooltip="() => ({ text: t('setting.name', 2), direction: tooltipDirection })"
          to="/setting"
          :aria-label="settingsAriaLabel"
        >
          <v-badge right overlap :model-value="state?.updateStatus !== 'none'">
            <template #badge>
              <span aria-hidden="true">{{ 1 }}</span>
            </template>
            <v-icon class="sidebar-item__icon">settings</v-icon>
          </v-badge>
        </AppSideBarItem>
      </div>
    </div>
  </div>

  <div
    v-else
    role="navigation"
    aria-orientation="horizontal"
    :aria-label="navigationAriaLabel"
    class="sidebar-horizontal theme-sidebar moveable z-10 rounded-[0.75rem] flex flex-row items-center px-2 h-12 mx-2 my-2 elevation-4"
  >
    <div v-roving-tabindex role="group" class="flex flex-row items-center flex-grow-0">
      <v-btn
        id="my-stuff-button"
        data-testid="nav-accounts"
        v-shared-tooltip.bottom="t('myStuff')"
        icon
        to="/me"
        :aria-label="myStuffAriaLabel"
        class="non-moveable mr-1"
        @contextmenu.prevent="onAccountContextMenu"
      >
        <PlayerAvatar
          class="overflow-hidden rounded-full"
          :src="gameProfile?.textures?.SKIN?.url"
          :dimension="28"
        />
      </v-btn>

      <v-btn
        data-testid="nav-store"
        v-shared-tooltip.bottom="t('store.name', 2)"
        icon
        to="/store"
        :aria-label="storeAriaLabel"
        class="non-moveable mr-1"
      >
        <v-icon :size="28">store</v-icon>
      </v-btn>

      <v-divider vertical class="mx-2 h-6" />
    </div>

    <div
      class="flex-grow-1 overflow-hidden h-full flex items-center relative"
      style="min-width: 0"
      v-roving-tabindex
      role="group"
    >
      <AppSideBarInstances />
    </div>

    <div v-roving-tabindex role="group" class="flex flex-row items-center flex-grow-0">
      <v-divider vertical class="mx-2 h-6" />

      <v-btn
        data-testid="nav-agent"
        v-shared-tooltip.bottom="agentTooltip"
        icon
        :aria-label="agentAriaLabel"
        class="non-moveable mr-1"
        @click="openAgent"
      >
        <v-badge
          v-if="agentConfirmationPending"
          data-testid="nav-agent-confirmation"
          color="warning"
          dot
          location="top end"
        >
          <v-icon color="warning" :size="23">priority_high</v-icon>
        </v-badge>
        <v-progress-circular
          v-else-if="agentRunningInBackground"
          data-testid="nav-agent-running"
          color="primary"
          indeterminate
          :size="22"
          :width="2"
        />
        <v-icon v-else :size="23">smart_toy</v-icon>
      </v-btn>

      <v-btn
        data-testid="nav-multiplayer"
        v-shared-tooltip.bottom="t('multiplayer.togetherName')"
        icon
        :active="isMultiplayerActive"
        :aria-label="multiplayerAriaLabel"
        class="non-moveable mr-1"
        @click="goMultiplayer"
      >
        <v-icon :size="23">hub</v-icon>
      </v-btn>

      <v-btn
        data-testid="nav-settings"
        v-shared-tooltip.bottom="t('setting.name', 2)"
        icon
        to="/setting"
        :aria-label="settingsAriaLabel"
        class="non-moveable"
      >
        <v-badge right overlap :model-value="state?.updateStatus !== 'none'">
          <template #badge>
            <span aria-hidden="true">{{ 1 }}</span>
          </template>
          <v-icon>settings</v-icon>
        </v-badge>
      </v-btn>
    </div>
  </div>

  <AppSideBarAccountMenu ref="accountMenu" :location="isHorizontal ? 'bottom start' : 'end top'" />
</template>

<script lang="ts" setup>
import PlayerAvatar from '@/components/PlayerAvatar.vue'
import { useAgentChatEntry, useAgentChatStatus } from '@/composables/agentChat'
import { useDragAutoScroll } from '@/composables/dragAutoScroll'
import { kMultiplayerEntry } from '@/composables/multiplayerEntry'
import { kSettingsState } from '@/composables/setting'
import {
  useClassicSidebarTooltipDirection,
  useInjectSidebarSettings,
} from '@/composables/sidebarSettings'
import { kUserContext } from '@/composables/user'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { useEventListener } from '@vueuse/core'
import AppSideBarAccountMenu from './AppSideBarAccountMenu.vue'
import AppSideBarInstances from './AppSideBarInstances.vue'
import AppSideBarItem from './AppSideBarItem.vue'

const { state } = injection(kSettingsState)
const { gameProfile } = injection(kUserContext)
const { request: openMultiplayer } = injection(kMultiplayerEntry)
const { position } = useInjectSidebarSettings()
const tooltipDirection = useClassicSidebarTooltipDirection(position)

const isHorizontal = computed(() => position.value === 'top' || position.value === 'bottom')
const accountMenu = ref<InstanceType<typeof AppSideBarAccountMenu>>()

function onAccountContextMenu(event: MouseEvent) {
  accountMenu.value?.open(event)
}
const { open: openAgent } = useAgentChatEntry()
const agentChatStatus = useAgentChatStatus()
const agentRunningInBackground = computed(
  () => agentChatStatus.running.value && !agentChatStatus.shown.value,
)
const agentConfirmationPending = agentChatStatus.confirmationPending

const { t } = useI18n()
const { back } = useRouter()
const route = useRoute()

const navigationAriaLabel = 'Sidebar navigation'
const myStuffAriaLabel = computed(() => t('myStuff'))
const storeAriaLabel = computed(() => t('store.name', 2))
const agentAriaLabel = computed(() =>
  agentConfirmationPending.value
    ? `${t('agent.title')}: ${t('agent.confirmPending')}`
    : t('agent.title'),
)
const agentTooltip = () => agentAriaLabel.value
const multiplayerAriaLabel = computed(() => t('multiplayer.togetherName'))
const isMultiplayerActive = computed(() => route.path === '/multiplayer')
const settingsAriaLabel = computed(() => t('setting.name', 2))

function goBack() {
  back()
}

function goMultiplayer() {
  openMultiplayer()
}

// Global hotkey: Alt+Left arrow goes back, mirroring the back button.
// Ignored when focus is inside a text input / textarea / contenteditable
// so users editing text aren't surprised by an unwanted navigation.
useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (!e.altKey || e.key !== 'ArrowLeft') return
  if (e.ctrlKey || e.metaKey || e.shiftKey) return
  const target = e.target as HTMLElement | null
  if (target) {
    const tag = target.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable) return
  }
  e.preventDefault()
  goBack()
})

// gh #1396 — Auto-scroll the instances container while an instance is being
// dragged near its top/bottom edge. (Mouse-wheel scrolling during a native
// HTML5 drag isn't possible — Chromium suppresses wheel events for the
// duration of the drag.)
const instancesScrollEl = ref<HTMLDivElement | null>(null)
useDragAutoScroll(instancesScrollEl)
</script>

<style scoped>
.sidebar-container {
  padding: 4px;
}

.sidebar {
  min-width: 80px;
  width: 80px;
  max-height: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  border: 1px solid var(--color-border);
  border-radius: var(--surface-menu-item-radius);
  padding: 8px 0;
  overflow: hidden;
}

.sidebar__section {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
  padding: 0 4px;
}

.sidebar__instances {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 0.25rem 4px 0;
  scrollbar-width: none;
}

.sidebar__instances::-webkit-scrollbar {
  width: 0;
  height: 0;
  display: none;
}

.sidebar__divider {
  margin: 6px 16px;
  height: 2px;
  border-radius: 1px;
  background-color: var(--color-border, rgba(255, 255, 255, 0.12));
  flex-shrink: 0;
}

.sidebar--right :deep(.sidebar-item__indicator),
.sidebar--right :deep(.sidebar-instance__indicator),
.sidebar--right :deep(.sidebar-group__indicator) {
  left: auto;
  right: -14px;
  border-radius: 4px 0 0 4px;
}

.sidebar--right :deep(.sidebar-group-wrapper--expanded .sidebar-group__indicator) {
  right: -10px;
}
</style>
