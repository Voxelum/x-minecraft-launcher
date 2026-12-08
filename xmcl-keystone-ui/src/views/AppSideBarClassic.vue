<template>
  <div
    v-if="!isHorizontal"
    v-context-menu="getSidebarMenuItems"
    data-testid="app-sidebar"
    role="navigation"
    aria-orientation="vertical"
    :aria-label="navigationAriaLabel"
    class="sidebar moveable z-10"
    :class="sidebarClasses"
    :style="sidebarDynamicStyles"
  >
    <div
      v-roving-tabindex
      role="group"
      class="sidebar__section"
      @dragover.prevent
      @drop.prevent="onDropToSection('top')"
    >
      <button
        v-if="showBackButton"
        v-shared-tooltip="() => ({ text: t('shared.back'), direction: tooltipDirection })"
        type="button"
        class="sidebar-back-btn non-moveable"
        :aria-label="backAriaLabel"
        @click="goBack"
      >
        <v-icon :size="18">
          arrow_back
        </v-icon>
      </button>

      <AppSideBarItem
        v-for="item in visibleTopItems"
        :key="item.id"
        :id="item.domId"
        :data-testid="item.testId"
        v-shared-tooltip="() => ({ text: item.label(), direction: tooltipDirection })"
        v-context-menu="item.id === 'myStuff' ? undefined : () => getItemMenuItems(item.id)"
        :to="item.to"
        :clickable="Boolean(item.action)"
        :active="item.active ? item.active() : undefined"
        :drag-over="dragOverId === item.id"
        :draggable="!lockLayout"
        :aria-label="item.label()"
        @click="item.action?.()"
        @contextmenu.prevent.stop="item.id === 'myStuff' ? onAccountContextMenu($event) : undefined"
        @dragstart="onItemDragStart(item.id, $event)"
        @dragover.prevent="onItemDragOver(item.id)"
        @dragleave="onItemDragLeave(item.id)"
        @drop.stop.prevent="onItemDrop(item.id, 'top')"
        @dragend="onItemDragEnd"
      >
        <AppSideBarItemContent
          :item="item"
          icon-class="sidebar-item__icon"
          :avatar-url="gameProfile?.textures?.SKIN?.url"
          :avatar-dimension="avatarDimension"
          :agent-confirmation-pending="agentConfirmationPending"
          :agent-running-in-background="agentRunningInBackground"
          :has-update-badge="hasUpdateBadge"
          :active-task-count="activeTaskCount"
          :is-active-instance-launching="isActiveInstanceLaunching"
          :is-active-instance-running="isActiveInstanceRunning"
        />
      </AppSideBarItem>
    </div>

    <div v-if="showDividers && showInstances && visibleTopItems.length > 0" class="sidebar__divider" />

    <div
      v-if="showInstances"
      ref="instancesScrollEl"
      v-roving-tabindex
      role="group"
      class="sidebar__instances"
    >
      <AppSideBarInstances />
    </div>
    <div v-else class="flex-1" />

    <div v-if="showDividers && showInstances && visibleBottomItems.length > 0" class="sidebar__divider" />

    <div
      v-if="visibleBottomItems.length > 0 || draggingItemId"
      v-roving-tabindex
      role="group"
      class="sidebar__section"
      @dragover.prevent
      @drop.prevent="onDropToSection('bottom')"
    >
      <AppSideBarItem
        v-for="item in visibleBottomItems"
        :key="item.id"
        :id="item.domId"
        :data-testid="item.testId"
        v-shared-tooltip="() => ({ text: item.label(), direction: tooltipDirection })"
        v-context-menu="item.id === 'myStuff' ? undefined : () => getItemMenuItems(item.id)"
        :to="item.to"
        :clickable="Boolean(item.action)"
        :active="item.active ? item.active() : undefined"
        :drag-over="dragOverId === item.id"
        :draggable="!lockLayout"
        :aria-label="item.label()"
        @click="item.action?.()"
        @contextmenu.prevent.stop="item.id === 'myStuff' ? onAccountContextMenu($event) : undefined"
        @dragstart="onItemDragStart(item.id, $event)"
        @dragover.prevent="onItemDragOver(item.id)"
        @dragleave="onItemDragLeave(item.id)"
        @drop.stop.prevent="onItemDrop(item.id, 'bottom')"
        @dragend="onItemDragEnd"
      >
        <AppSideBarItemContent
          :item="item"
          icon-class="sidebar-item__icon"
          :avatar-url="gameProfile?.textures?.SKIN?.url"
          :avatar-dimension="avatarDimension"
          :agent-confirmation-pending="agentConfirmationPending"
          :agent-running-in-background="agentRunningInBackground"
          :has-update-badge="hasUpdateBadge"
          :active-task-count="activeTaskCount"
          :is-active-instance-launching="isActiveInstanceLaunching"
          :is-active-instance-running="isActiveInstanceRunning"
        />
      </AppSideBarItem>
    </div>
  </div>

  <div
    v-else
    v-context-menu="getSidebarMenuItems"
    role="navigation"
    aria-orientation="horizontal"
    :aria-label="navigationAriaLabel"
    class="sidebar-horizontal moveable z-10 rounded-[0.75rem] flex flex-row items-center px-2 h-12 mx-2 my-2 elevation-4"
    :style="{ 'backdrop-filter': `blur(${effectiveBlur}px)`, backgroundColor: effectiveBgColor }"
  >
    <div v-roving-tabindex role="group" class="flex flex-row items-center flex-grow-0">
      <v-btn
        v-if="showBackButton"
        v-shared-tooltip.bottom="t('shared.back')"
        icon
        :aria-label="backAriaLabel"
        class="non-moveable mr-1"
        @click="goBack"
      >
        <v-icon>arrow_back</v-icon>
      </v-btn>

      <v-btn
        v-for="item in visibleTopItems"
        :key="item.id"
        :id="item.domId"
        :data-testid="item.testId"
        v-shared-tooltip.bottom="item.label()"
        v-context-menu="item.id === 'myStuff' ? undefined : () => getItemMenuItems(item.id)"
        icon
        :to="item.to"
        :active="item.active ? item.active() : undefined"
        :aria-label="item.label()"
        class="non-moveable mr-1"
        @click="item.action?.()"
        @contextmenu.prevent.stop="item.id === 'myStuff' ? onAccountContextMenu($event) : undefined"
      >
        <AppSideBarItemContent
          :item="item"
          :icon-size="22"
          :avatar-url="gameProfile?.textures?.SKIN?.url"
          :avatar-dimension="28"
          :agent-confirmation-pending="agentConfirmationPending"
          :agent-running-in-background="agentRunningInBackground"
          :has-update-badge="hasUpdateBadge"
          :active-task-count="activeTaskCount"
          :is-active-instance-launching="isActiveInstanceLaunching"
          :is-active-instance-running="isActiveInstanceRunning"
        />
      </v-btn>

      <v-divider v-if="showDividers" vertical class="mx-2 h-6" />
    </div>

    <div class="flex-grow-1 overflow-hidden h-full flex items-center relative" style="min-width: 0;" v-roving-tabindex role="group">
      <AppSideBarInstances />
    </div>

    <div v-roving-tabindex role="group" class="flex flex-row items-center flex-grow-0">
      <v-divider v-if="showDividers" vertical class="mx-2 h-6" />

      <v-btn
        v-for="item in visibleBottomItems"
        :key="item.id"
        :id="item.domId"
        :data-testid="item.testId"
        v-shared-tooltip.bottom="item.label()"
        v-context-menu="item.id === 'myStuff' ? undefined : () => getItemMenuItems(item.id)"
        icon
        :to="item.to"
        :active="item.active ? item.active() : undefined"
        :aria-label="item.label()"
        class="non-moveable mr-1"
        @click="item.action?.()"
      >
        <AppSideBarItemContent
          :item="item"
          :icon-size="22"
          :avatar-url="gameProfile?.textures?.SKIN?.url"
          :avatar-dimension="28"
          :agent-confirmation-pending="agentConfirmationPending"
          :agent-running-in-background="agentRunningInBackground"
          :has-update-badge="hasUpdateBadge"
          :active-task-count="activeTaskCount"
          :is-active-instance-launching="isActiveInstanceLaunching"
          :is-active-instance-running="isActiveInstanceRunning"
        />
      </v-btn>
    </div>
  </div>

  <AppSideBarAccountMenu
    ref="accountMenu"
    :location="isHorizontal ? 'bottom start' : position === 'right' ? 'start top' : 'end top'"
  />
</template>

<script lang="ts" setup>
import { useDragAutoScroll } from '@/composables/dragAutoScroll'
import {
  useSidebarContextMenu,
  useSidebarItemCatalog,
  useSidebarItemDragDrop,
  type SidebarItemMeta,
} from '@/composables/sidebarItems'
import {
  ICON_SHAPE_RADIUS,
  useInjectSidebarSettings,
} from '@/composables/sidebarSettings'
import { kTheme } from '@/composables/theme'
import { kUserContext } from '@/composables/user'
import { vContextMenu } from '@/directives/contextMenu'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { useEventListener } from '@vueuse/core'
import AppSideBarAccountMenu from './AppSideBarAccountMenu.vue'
import AppSideBarInstances from './AppSideBarInstances.vue'
import AppSideBarItem from './AppSideBarItem.vue'
import AppSideBarItemContent from './AppSideBarItemContent.vue'

const { blurSidebar, sideBarColor } = injection(kTheme)
const { gameProfile } = injection(kUserContext)
const {
  position,
  compact,
  iconShape,
  iconSize,
  itemGap,
  bgOpacity,
  bgBlur,
  lockLayout,
  showBorder,
  showDividers,
  showInstances,
  showBackButton,
  topItems,
  bottomItems,
  isItemVisible,
  reorderItem,
} = useInjectSidebarSettings()

const {
  catalog,
  agentRunningInBackground,
  agentConfirmationPending,
  hasUpdateBadge,
  activeTaskCount,
  isActiveInstanceLaunching,
  isActiveInstanceRunning,
} = useSidebarItemCatalog()

const { getSidebarMenuItems, getItemMenuItems } = useSidebarContextMenu()

const isHorizontal = computed(() => position.value === 'top' || position.value === 'bottom')
const tooltipDirection = computed<'left' | 'right'>(() => (position.value === 'right' ? 'left' : 'right'))
const accountMenu = ref<InstanceType<typeof AppSideBarAccountMenu>>()

const {
  draggingItemId,
  dragOverId,
  onItemDragStart,
  onItemDragOver,
  onItemDragLeave,
  onItemDrop,
  onDropToSection,
  onItemDragEnd,
} = useSidebarItemDragDrop(reorderItem, lockLayout)

function onAccountContextMenu(event: MouseEvent) {
  accountMenu.value?.open(event)
}

const { t } = useI18n()
const { back } = useRouter()

const navigationAriaLabel = 'Sidebar navigation'
const backAriaLabel = computed(() => t('shared.back'))

const visibleTopItems = computed<SidebarItemMeta[]>(() =>
  topItems.value
    .filter(id => isItemVisible(id) && Boolean(catalog[id]))
    .map(id => catalog[id]),
)

const visibleBottomItems = computed<SidebarItemMeta[]>(() =>
  bottomItems.value
    .filter(id => isItemVisible(id) && Boolean(catalog[id]))
    .map(id => catalog[id]),
)

const effectiveItemSize = computed(() => (compact.value ? Math.max(32, iconSize.value - 6) : iconSize.value))
const effectiveGap = computed(() => (compact.value ? Math.max(1, Math.floor(itemGap.value / 2)) : itemGap.value))
const effectiveSidebarWidth = computed(() => Math.max(58, effectiveItemSize.value + 28))
const avatarDimension = computed(() => Math.max(24, effectiveItemSize.value - 14))
const effectiveBlur = computed(() => bgBlur.value ?? blurSidebar.value)
const effectiveBgColor = computed(() =>
  `color-mix(in srgb, ${sideBarColor.value} ${bgOpacity.value}%, transparent)`,
)

const sidebarClasses = computed(() => ({
  'sidebar--compact': compact.value,
  'sidebar--right': position.value === 'right',
  'sidebar--bordered': showBorder.value,
}))

const sidebarDynamicStyles = computed(() => ({
  'backdrop-filter': `blur(${effectiveBlur.value}px)`,
  backgroundColor: effectiveBgColor.value,
  width: `${effectiveSidebarWidth.value}px`,
  minWidth: `${effectiveSidebarWidth.value}px`,
  '--sidebar-item-radius': ICON_SHAPE_RADIUS[iconShape.value],
  '--sidebar-item-size': `${effectiveItemSize.value}px`,
  '--sidebar-item-gap': `${effectiveGap.value}px`,
}))

function goBack() {
  back()
}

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

const instancesScrollEl = ref<HTMLDivElement | null>(null)
useDragAutoScroll(instancesScrollEl)
</script>

<style scoped>
.sidebar {
  max-height: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  border-radius: var(--surface-menu-item-radius);
  padding: 8px 0;
  overflow: hidden;
  transition: width 0.2s cubic-bezier(0.4, 0, 0.2, 1), min-width 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.sidebar--bordered {
  border-right: 1px solid rgba(var(--v-theme-on-surface), 0.1);
}

.sidebar--bordered.sidebar--right {
  border-right: none;
  border-left: 1px solid rgba(var(--v-theme-on-surface), 0.1);
}

.sidebar--compact {
  padding: 6px 0;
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
  padding: 0 4px;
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
  background-color: rgba(var(--v-theme-on-surface), 0.12);
  flex-shrink: 0;
}

.sidebar-back-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 32px;
  margin: 4px auto 8px;
  padding: 0;
  border: none;
  border-radius: 8px;
  background-color: transparent;
  color: inherit;
  cursor: pointer;
  transition:
    background-color 0.15s cubic-bezier(0.4, 0, 0.2, 1),
    color 0.15s cubic-bezier(0.4, 0, 0.2, 1);
}

.sidebar--compact .sidebar-back-btn {
  width: 44px;
  height: 28px;
  margin: 2px auto 6px;
}

.sidebar-back-btn:hover {
  background-color: rgba(var(--v-theme-on-surface), 0.12);
}

.sidebar-back-btn:active {
  background-color: rgba(var(--v-theme-on-surface), 0.2);
}
</style>
