<template>
  <div v-if="!isHorizontal" class="sidebar-container" :class="{ 'sidebar-container--framed': showBorder }">
    <div
      v-context-menu="getSidebarMenuItems"
      data-testid="app-sidebar"
      role="navigation"
      aria-orientation="vertical"
      :aria-label="navigationAriaLabel"
      class="sidebar theme-sidebar non-moveable z-10"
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
          @contextmenu="onItemContextMenu(item, $event)"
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

      <div
        v-if="showDividers && (visibleMiddleItems.length > 0 || draggingItemId) && (showInstances || visibleTopItems.length > 0)"
        class="sidebar__divider"
      />

      <div
        v-if="visibleMiddleItems.length > 0 || draggingItemId"
        v-roving-tabindex
        role="group"
        class="sidebar__section sidebar__section--quick-actions"
        @dragover.prevent
        @drop.prevent="onDropToSection('middle')"
      >
        <AppSideBarItem
          v-for="item in visibleMiddleItems"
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
          @contextmenu="onItemContextMenu(item, $event)"
          @dragstart="onItemDragStart(item.id, $event)"
          @dragover.prevent="onItemDragOver(item.id)"
          @dragleave="onItemDragLeave(item.id)"
          @drop.stop.prevent="onItemDrop(item.id, 'middle')"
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

      <div
        v-if="showDividers && visibleBottomItems.length > 0 && (showInstances || visibleMiddleItems.length > 0 || visibleTopItems.length > 0)"
        class="sidebar__divider"
      />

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
          @contextmenu="onItemContextMenu(item, $event)"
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

      <UserPluginSidebarItems
        variant="classic"
        :tooltip-direction="tooltipDirection"
      />
      <UserPluginSlot name="app.sidebar.bottom" />
    </div>
  </div>

  <div
    v-else
    v-context-menu="getSidebarMenuItems"
    role="navigation"
    aria-orientation="horizontal"
    :aria-label="navigationAriaLabel"
    class="sidebar-horizontal theme-sidebar moveable z-10 rounded-[0.75rem] flex flex-row items-center px-2 h-12 mx-2 my-2 elevation-4"
    :class="{ 'sidebar-horizontal--borderless': !showBorder }"
  >
    <div v-roving-tabindex role="group" class="flex flex-row items-center flex-grow-0">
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
        @contextmenu="onItemContextMenu(item, $event)"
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

      <v-divider v-if="showDividers && showInstances && visibleTopItems.length > 0" vertical class="mx-2 h-6" />
    </div>

    <div
      v-if="showInstances"
      class="flex-grow-1 overflow-hidden h-full flex items-center relative"
      style="min-width: 0;"
      v-roving-tabindex
      role="group"
    >
      <AppSideBarInstances />
    </div>
    <div v-else class="flex-grow-1" />

    <div
      v-if="visibleMiddleItems.length > 0"
      v-roving-tabindex
      role="group"
      class="flex flex-row items-center flex-grow-0"
    >
      <v-divider v-if="showDividers && (showInstances || visibleTopItems.length > 0)" vertical class="mx-2 h-6" />

      <v-btn
        v-for="item in visibleMiddleItems"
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
        @contextmenu="onItemContextMenu(item, $event)"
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

    <div v-roving-tabindex role="group" class="flex flex-row items-center flex-grow-0">
      <v-divider
        v-if="showDividers && visibleBottomItems.length > 0 && (showInstances || visibleMiddleItems.length > 0 || visibleTopItems.length > 0)"
        vertical
        class="mx-2 h-6"
      />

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
        @contextmenu="onItemContextMenu(item, $event)"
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
      <UserPluginSidebarItems
        variant="classic"
        horizontal
        :tooltip-direction="tooltipDirection"
      />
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
  getClassicSidebarWidth,
  ICON_SHAPE_RADIUS,
  useClassicSidebarTooltipDirection,
  useInjectSidebarSettings,
} from '@/composables/sidebarSettings'
import { kTheme } from '@/composables/theme'
import { kUserContext } from '@/composables/user'
import { vContextMenu } from '@/directives/contextMenu'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { useEventListener } from '@vueuse/core'
import { UserPluginSidebarItems, UserPluginSlot } from '@/plugins'
import AppSideBarAccountMenu from './AppSideBarAccountMenu.vue'
import AppSideBarInstances from './AppSideBarInstances.vue'
import AppSideBarItem from './AppSideBarItem.vue'
import AppSideBarItemContent from './AppSideBarItemContent.vue'

const { borderRadiusEnabled } = injection(kTheme)
const { gameProfile } = injection(kUserContext)
const {
  position,
  compact,
  iconShape,
  iconSize,
  itemGap,
  lockLayout,
  showBorder,
  showDividers,
  showInstances,
  topItems,
  middleItems,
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
const tooltipDirection = useClassicSidebarTooltipDirection(position)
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

function onItemContextMenu(item: SidebarItemMeta, event: MouseEvent) {
  if (item.id !== 'myStuff') return
  event.preventDefault()
  event.stopPropagation()
  accountMenu.value?.open(event)
}

const { back } = useRouter()

const navigationAriaLabel = 'Sidebar navigation'

const visibleTopItems = computed<SidebarItemMeta[]>(() =>
  topItems.value
    .filter(id => isItemVisible(id) && Boolean(catalog[id]))
    .map(id => catalog[id]),
)

const visibleMiddleItems = computed<SidebarItemMeta[]>(() =>
  middleItems.value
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
const effectiveSidebarWidth = computed(() => getClassicSidebarWidth(iconSize.value, compact.value))
const avatarDimension = computed(() => Math.max(24, effectiveItemSize.value - 14))

const sidebarClasses = computed(() => ({
  'sidebar--compact': compact.value,
  'sidebar--right': position.value === 'right',
  'sidebar--framed': showBorder.value,
}))

const sidebarDynamicStyles = computed(() => {
  const radiiEnabled = borderRadiusEnabled.value
  const itemRadius = radiiEnabled ? ICON_SHAPE_RADIUS[iconShape.value] : '0px'
  const activeRadius = !radiiEnabled
    ? '0px'
    : iconShape.value === 'square'
      ? '8px'
      : '16px'
  return {
    width: `${effectiveSidebarWidth.value}px`,
    minWidth: `${effectiveSidebarWidth.value}px`,
    '--sidebar-item-radius': itemRadius,
    '--sidebar-item-active-radius': activeRadius,
    '--sidebar-group-radius': radiiEnabled ? '20px' : '0px',
    '--sidebar-item-size': `${effectiveItemSize.value}px`,
    '--sidebar-item-gap': `${effectiveGap.value}px`,
  }
})

// Keyboard shortcut: Alt+Left navigates back (matches Windows/Linux browser & Electron convention).
// Ignored when focus is inside a text input / textarea / contenteditable.
useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (!e.altKey || e.key !== 'ArrowLeft') return
  if (e.ctrlKey || e.metaKey || e.shiftKey) return
  const target = e.target as HTMLElement | null
  if (target) {
    const tag = target.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable) return
  }
  e.preventDefault()
  back()
})

const instancesScrollEl = ref<HTMLDivElement | null>(null)
useDragAutoScroll(instancesScrollEl)
</script>

<style scoped>
.sidebar-container {
  padding: 0;
}

.sidebar-container--framed {
  padding: 4px;
}

.sidebar {
  max-height: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  border: 0;
  border-radius: 0;
  padding: 8px 0;
  overflow: hidden;
  transition: width 0.2s cubic-bezier(0.4, 0, 0.2, 1), min-width 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.sidebar--framed {
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.12));
  border-radius: var(--surface-menu-item-radius);
}

.sidebar--compact {
  padding: 6px 0;
}

.sidebar-horizontal {
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.12));
}

.sidebar-horizontal--borderless {
  border-color: transparent;
}

.sidebar__section {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
  padding: 0 4px;
}

.sidebar__section--quick-actions {
  max-height: 36%;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: none;
}

.sidebar__section--quick-actions::-webkit-scrollbar {
  width: 0;
  height: 0;
  display: none;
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
  background-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.12));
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
