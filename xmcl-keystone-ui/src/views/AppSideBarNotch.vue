<template>
  <div
    ref="wrapper"
    data-testid="app-sidebar"
    class="sidebar-notch-wrapper"
    :class="wrapperClasses"
    :style="freeWrapperStyles"
    @mouseenter="onMouseEnter"
    @mouseleave="onMouseLeave"
  >
    <div
      v-if="autoHide && !isFreeFloating"
      class="sidebar-trigger"
      :class="[triggerClasses, { 'sidebar-trigger--silent': !notchShowTrigger }]"
    />

    <div
      class="sidebar-notch"
      :class="sidebarClasses"
      :style="wrapperStyles"
    >
      <div
        ref="container"
        v-context-menu="getSidebarMenuItems"
        class="sidebar-notch__container theme-sidebar"
        :class="containerClasses"
        :style="containerStyles"
        @dragover.prevent
      >
        <div
          v-if="!lockLayout"
          v-shared-tooltip="() => ({ text: t('setting.sidebarDragNotchHint'), direction: tooltipDirection })"
          class="sidebar-notch__grip non-moveable"
          @pointerdown="onGripPointerDown"
        >
          <v-icon :size="15">drag_indicator</v-icon>
        </div>

        <div
          class="sidebar-notch__section"
          @dragover.prevent
          @drop.prevent="onDropToSection('top')"
        >
          <AppSideBarNotchItem
            v-for="item in visibleTopItems"
            :key="item.id"
            :id="item.domId"
            :data-testid="item.testId"
            :icon-size="resolvedIconSize"
            :tooltip="() => ({ text: item.label(), direction: tooltipDirection })"
            :context-menu="item.id === 'myStuff' ? undefined : () => getItemMenuItems(item.id)"
            :to="item.to"
            :clickable="Boolean(item.action)"
            :active="item.active ? item.active() : undefined"
            :drag-over="dragOverId === item.id"
            :draggable="!lockLayout"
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
              icon-class="sidebar-notch-item__icon"
              :icon-size="resolvedIconSize"
              :avatar-url="gameProfile?.textures?.SKIN?.url"
              :avatar-dimension="avatarDimension"
              :agent-confirmation-pending="agentConfirmationPending"
              :agent-running-in-background="agentRunningInBackground"
              :has-update-badge="hasUpdateBadge"
              :active-task-count="activeTaskCount"
              :is-active-instance-launching="isActiveInstanceLaunching"
              :is-active-instance-running="isActiveInstanceRunning"
            />
          </AppSideBarNotchItem>
        </div>

        <div v-if="showDividers && showInstances && visibleTopItems.length > 0" class="sidebar-notch__divider moveable" />

        <div v-if="showInstances" ref="instanceListEl" class="sidebar-notch__instances">
          <template v-for="i of instanceItems" :key="typeof i === 'string' ? i : i.id">
            <AppSideBarNotchItemInstance
              v-if="typeof i === 'string'"
              clickable
              :path="i"
              :direction="tooltipDirection"
            />
            <AppSideBarNotchItemGroup
              v-else
              :group="i"
              :color="i.color || defaultColor"
              :direction="tooltipDirection"
              @group="group($event, i)"
              @setting="edit($event.id, { name: $event.name, color: $event.color, icon: $event.icon })"
            />
          </template>
        </div>

        <AppSideBarNotchItem
          v-if="showInstances && showAddInstanceButton"
          data-testid="nav-add-instance"
          icon="add"
          :icon-size="resolvedIconSize"
          :tooltip="() => ({ text: t('instances.add'), direction: tooltipDirection })"
          clickable
          @click="showAddInstance()"
        />

        <div class="sidebar-notch__spacer" />

        <div
          v-if="showDividers && visibleMiddleItems.length > 0"
          class="sidebar-notch__divider moveable"
        />

        <div
          v-if="visibleMiddleItems.length > 0"
          class="sidebar-notch__section"
          @dragover.prevent
          @drop.prevent="onDropToSection('middle')"
        >
          <AppSideBarNotchItem
            v-for="item in visibleMiddleItems"
            :key="item.id"
            :id="item.domId"
            :data-testid="item.testId"
            :icon-size="resolvedIconSize"
            :tooltip="() => ({ text: item.label(), direction: tooltipDirection })"
            :context-menu="item.id === 'myStuff' ? undefined : () => getItemMenuItems(item.id)"
            :to="item.to"
            :clickable="Boolean(item.action)"
            :active="item.active ? item.active() : undefined"
            :drag-over="dragOverId === item.id"
            :draggable="!lockLayout"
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
              icon-class="sidebar-notch-item__icon"
              :icon-size="resolvedIconSize"
              :avatar-url="gameProfile?.textures?.SKIN?.url"
              :avatar-dimension="avatarDimension"
              :agent-confirmation-pending="agentConfirmationPending"
              :agent-running-in-background="agentRunningInBackground"
              :has-update-badge="hasUpdateBadge"
              :active-task-count="activeTaskCount"
              :is-active-instance-launching="isActiveInstanceLaunching"
              :is-active-instance-running="isActiveInstanceRunning"
            />
          </AppSideBarNotchItem>
        </div>

        <div v-if="showDividers && visibleBottomItems.length > 0" class="sidebar-notch__divider moveable" />

        <div
          class="sidebar-notch__section"
          @dragover.prevent
          @drop.prevent="onDropToSection('bottom')"
        >
          <AppSideBarNotchItem
            v-for="item in visibleBottomItems"
            :key="item.id"
            :id="item.domId"
            :data-testid="item.testId"
            :icon-size="resolvedIconSize"
            :tooltip="() => ({ text: item.label(), direction: tooltipDirection })"
            :context-menu="item.id === 'myStuff' ? undefined : () => getItemMenuItems(item.id)"
            :to="item.to"
            :clickable="Boolean(item.action)"
            :active="item.active ? item.active() : undefined"
            :drag-over="dragOverId === item.id"
            :draggable="!lockLayout"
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
              icon-class="sidebar-notch-item__icon"
              :icon-size="resolvedIconSize"
              :avatar-url="gameProfile?.textures?.SKIN?.url"
              :avatar-dimension="avatarDimension"
              :agent-confirmation-pending="agentConfirmationPending"
              :agent-running-in-background="agentRunningInBackground"
              :has-update-badge="hasUpdateBadge"
              :active-task-count="activeTaskCount"
              :is-active-instance-launching="isActiveInstanceLaunching"
              :is-active-instance-running="isActiveInstanceRunning"
            />
          </AppSideBarNotchItem>
        </div>
      </div>
    </div>

    <AppSideBarAccountMenu
      ref="accountMenu"
      :location="tooltipDirection === 'bottom' ? 'bottom start' : tooltipDirection === 'left' ? 'start top' : 'end top'"
    />
  </div>
</template>

<script lang="ts" setup>
import { useDialog } from '@/composables/dialog'
import { useInstanceGroup, useInstanceGroupDefaultColor } from '@/composables/instanceGroup'
import { AddInstanceDialogKey } from '@/composables/instanceTemplates'
import { instanceSelectionMoveBus, kInstances } from '@/composables/instances'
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
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { useEventListener, useWindowSize } from '@vueuse/core'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import AppSideBarAccountMenu from './AppSideBarAccountMenu.vue'
import AppSideBarItemContent from './AppSideBarItemContent.vue'
import AppSideBarNotchItem from './AppSideBarNotchItem.vue'
import AppSideBarNotchItemGroup from './AppSideBarNotchItemGroup.vue'
import AppSideBarNotchItemInstance from './AppSideBarNotchItemInstance.vue'

const ALIGN_TO_JUSTIFY: Record<string, string> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
}

const ORIGIN_V_MAP: Record<string, string> = {
  start: 'top',
  center: 'center',
  end: 'bottom',
}

const ORIGIN_H_MAP: Record<string, string> = {
  start: 'left',
  center: 'center',
  end: 'right',
}

const TOOLTIP_DIRECTION_MAP: Record<string, 'left' | 'right' | 'top' | 'bottom'> = {
  left: 'right',
  right: 'left',
  top: 'bottom',
  bottom: 'top',
}

const EDGE_SNAP_THRESHOLD = 44

const accountMenu = ref<InstanceType<typeof AppSideBarAccountMenu>>()
const container = ref<HTMLDivElement | null>(null)
const { width: windowWidth, height: windowHeight } = useWindowSize()

function onItemContextMenu(item: SidebarItemMeta, event: MouseEvent) {
  if (item.id !== 'myStuff') return
  event.preventDefault()
  event.stopPropagation()
  accountMenu.value?.open(event)
}

const { borderRadiusEnabled } = injection(kTheme)
const { instances, selectedInstance } = injection(kInstances)
const instanceListEl = ref<HTMLElement | null>(null)
// Scroll the selected instance into view only when the selection actually
// changed (or when the selected row has not been rendered yet, e.g. inside a
// collapsed group). Plain list mutations — drag reordering, folder expand or
// collapse — must never yank the scroll back to the selected instance; that
// fought the browser's native drag auto-scroll and made folders jump.
let pendingScroll = false
function scrollSelectedIntoView(): boolean {
  if (!selectedInstance.value || !instanceListEl.value) return false
  const selector = selectedInstance.value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  const el = instanceListEl.value.querySelector<HTMLElement>(`[data-instance-path="${selector}"]`)
  if (!el) return false
  let scroller: HTMLElement | null = el.parentElement
  while (scroller && scroller !== document.body) {
    const oy = getComputedStyle(scroller).overflowY
    if ((oy === 'auto' || oy === 'scroll' || oy === 'hidden') && scroller.scrollHeight > scroller.clientHeight) break
    scroller = scroller.parentElement
  }
  if (!scroller) return true
  const sr = scroller.getBoundingClientRect()
  const er = el.getBoundingClientRect()
  if (er.top < sr.top || er.bottom > sr.bottom) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  return true
}
function tryScrollSelected(): boolean {
  if (!pendingScroll) return false
  if (scrollSelectedIntoView()) {
    pendingScroll = false
    return true
  }
  return false
}
// A rename remap keeps the same instance selected and its row in place —
// re-arming the scroll would make the sidebar jump for a selection that
// never changed. The store emits the bus synchronously inside its
// `instanceMove` replay, before the watcher below is flushed.
let skipMoveScroll = false
const stopSelectionMove = instanceSelectionMoveBus.on(() => {
  skipMoveScroll = true
})
watch(selectedInstance, async () => {
  await nextTick()
  if (skipMoveScroll) {
    skipMoveScroll = false
    return
  }
  pendingScroll = true
  tryScrollSelected()
}, { immediate: true })
// The selected item may not be rendered yet when the watch fires (async list
// updates, collapsed groups), so re-check whenever the list mutates.
let scrollRaf = 0
const listObserver = new MutationObserver(() => {
  cancelAnimationFrame(scrollRaf)
  scrollRaf = requestAnimationFrame(() => tryScrollSelected())
})
watch(instanceListEl, (el) => {
  listObserver.disconnect()
  if (el) {
    listObserver.observe(el, { childList: true, subtree: true })
    tryScrollSelected()
  }
}, { immediate: true })
onBeforeUnmount(() => {
  stopSelectionMove()
  listObserver.disconnect()
  cancelAnimationFrame(scrollRaf)
})
const { gameProfile } = injection(kUserContext)
const {
  position,
  align,
  scale,
  autoHide,
  pinnedInstancesSet,
  showOnlyPinned,
  compact,
  iconShape,
  iconSize,
  itemGap,
  cornerRadius,
  lockLayout,
  showBorder,
  showDividers,
  showInstances,
  showAddInstanceButton,
  notchMaxInstances,
  notchShowTrigger,
  notchStyle,
  notchHideDelay,
  notchFreePos,
  notchFreeOrientation,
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
const { show: showAddInstance } = useDialog(AddInstanceDialogKey)
const { t } = useI18n()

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

const isHovered = ref(false)
const isDraggingPanel = ref(false)
const dragPreviewPos = ref<{ x: number; y: number } | null>(null)
let hideTimeout: ReturnType<typeof setTimeout> | null = null
let activeDragCleanup: (() => void) | null = null

const {
  dragOverId,
  onItemDragStart,
  onItemDragOver,
  onItemDragLeave,
  onItemDrop,
  onDropToSection,
  onItemDragEnd,
} = useSidebarItemDragDrop(reorderItem, lockLayout)

const isFreeFloating = computed(() => Boolean(notchFreePos.value) || isDraggingPanel.value)
const isHorizontal = computed(() =>
  isFreeFloating.value
    ? notchFreeOrientation.value === 'horizontal'
    : (position.value === 'top' || position.value === 'bottom'),
)
const isVertical = computed(() => !isHorizontal.value)

const effectiveItemSize = computed(() => (compact.value ? Math.max(30, iconSize.value - 8) : Math.max(32, iconSize.value - 4)))
const resolvedIconSize = computed(() => Math.max(16, Math.round(effectiveItemSize.value * 0.54)))
const avatarDimension = computed(() => Math.max(22, effectiveItemSize.value - 12))
const effectiveGap = computed(() => (compact.value ? Math.max(1, Math.floor(itemGap.value / 2)) : itemGap.value))

const shouldHide = computed(() => !isFreeFloating.value && autoHide.value && !isHovered.value)

const wrapperClasses = computed(() => ({
  'wrapper--left': !isFreeFloating.value && position.value === 'left',
  'wrapper--right': !isFreeFloating.value && position.value === 'right',
  'wrapper--top': !isFreeFloating.value && position.value === 'top',
  'wrapper--bottom': !isFreeFloating.value && position.value === 'bottom',
  'wrapper--auto-hide': !isFreeFloating.value && autoHide.value,
  'wrapper--free': isFreeFloating.value,
  'wrapper--hovered': isHovered.value,
}))

const freeWrapperStyles = computed(() => {
  const pos = dragPreviewPos.value ?? notchFreePos.value
  if (!pos) return undefined
  const maxX = Math.max(8, windowWidth.value - 64)
  const maxY = Math.max(32, windowHeight.value - 64)
  const clampedX = Math.min(maxX, Math.max(8, pos.x))
  const clampedY = Math.min(maxY, Math.max(32, pos.y))
  return {
    left: `${clampedX}px`,
    top: `${clampedY}px`,
  }
})

const triggerClasses = computed(() => ({
  'trigger--left': position.value === 'left',
  'trigger--right': position.value === 'right',
  'trigger--top': position.value === 'top',
  'trigger--bottom': position.value === 'bottom',
}))

const sidebarClasses = computed(() => ({
  'sidebar-notch--horizontal': isHorizontal.value,
  'sidebar-notch--vertical': isVertical.value,
  'sidebar-notch--top': !isFreeFloating.value && position.value === 'top',
  'sidebar-notch--bottom': !isFreeFloating.value && position.value === 'bottom',
  'sidebar-notch--left': !isFreeFloating.value && position.value === 'left',
  'sidebar-notch--right': !isFreeFloating.value && position.value === 'right',
  'sidebar-notch--attached': !isFreeFloating.value && notchStyle.value === 'attached',
  'sidebar-notch--hidden': shouldHide.value,
  'sidebar-notch--dragging': isDraggingPanel.value,
}))

const containerClasses = computed(() => ({
  'sidebar-notch__container--compact': compact.value,
  'sidebar-notch__container--attached': !isFreeFloating.value && notchStyle.value === 'attached',
  'sidebar-notch__container--borderless': !showBorder.value,
}))

const containerStyles = computed(() => {
  const originX = isFreeFloating.value
    ? 'top left'
    : `${isVertical.value ? position.value : (ORIGIN_H_MAP[align.value] || 'center')} ${isVertical.value ? (ORIGIN_V_MAP[align.value] || 'center') : position.value}`
  const radiiEnabled = borderRadiusEnabled.value

  return {
    transform: `scale(${scale.value / 100})`,
    transformOrigin: originX,
    gap: `${effectiveGap.value}px`,
    borderRadius: radiiEnabled ? `${cornerRadius.value}px` : '0px',
    '--notch-item-radius': radiiEnabled ? ICON_SHAPE_RADIUS[iconShape.value] : '0px',
    '--notch-item-size': `${effectiveItemSize.value}px`,
  }
})

const wrapperStyles = computed(() => ({
  justifyContent: isFreeFloating.value ? 'flex-start' : (ALIGN_TO_JUSTIFY[align.value] || 'center'),
}))

const tooltipDirection = computed(() => {
  if (isFreeFloating.value) {
    const pos = dragPreviewPos.value ?? notchFreePos.value
    if (isHorizontal.value) {
      return pos && pos.y > windowHeight.value / 2 ? 'top' : 'bottom'
    }
    return pos && pos.x > windowWidth.value / 2 ? 'left' : 'right'
  }
  return TOOLTIP_DIRECTION_MAP[position.value] || 'right'
})

function onGripPointerDown(event: PointerEvent) {
  if (lockLayout.value || event.button !== 0 || !container.value) return
  event.preventDefault()
  clearHideTimer()
  activeDragCleanup?.()
  const rect = container.value.getBoundingClientRect()
  const offsetX = event.clientX - rect.left
  const offsetY = event.clientY - rect.top
  isDraggingPanel.value = true
  dragPreviewPos.value = { x: rect.left, y: rect.top }

  const onMove = (e: PointerEvent) => {
    const maxX = Math.max(8, window.innerWidth - rect.width - 8)
    const maxY = Math.max(32, window.innerHeight - rect.height - 8)
    const x = Math.min(maxX, Math.max(8, e.clientX - offsetX))
    const y = Math.min(maxY, Math.max(32, e.clientY - offsetY))
    dragPreviewPos.value = { x: Math.round(x), y: Math.round(y) }
  }

  const cleanup = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    activeDragCleanup = null
  }

  const onCancel = () => {
    cleanup()
    isDraggingPanel.value = false
    dragPreviewPos.value = null
  }

  const onUp = (e: PointerEvent) => {
    cleanup()
    const finalPos = dragPreviewPos.value
    isDraggingPanel.value = false
    dragPreviewPos.value = null
    if (!finalPos) return

    if (e.clientX <= EDGE_SNAP_THRESHOLD) {
      position.value = 'left'
      notchFreePos.value = null
    } else if (e.clientX >= window.innerWidth - EDGE_SNAP_THRESHOLD) {
      position.value = 'right'
      notchFreePos.value = null
    } else if (e.clientY <= EDGE_SNAP_THRESHOLD + 20) {
      position.value = 'top'
      notchFreePos.value = null
    } else if (e.clientY >= window.innerHeight - EDGE_SNAP_THRESHOLD) {
      position.value = 'bottom'
      notchFreePos.value = null
    } else {
      notchFreePos.value = finalPos
    }
  }

  activeDragCleanup = cleanup
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
}

function clearHideTimer() {
  if (hideTimeout) {
    clearTimeout(hideTimeout)
    hideTimeout = null
  }
}

function scheduleHide(delay?: number) {
  clearHideTimer()
  hideTimeout = setTimeout(() => {
    isHovered.value = false
    hideTimeout = null
  }, delay ?? Math.max(300, notchHideDelay.value))
}

function onMouseEnter() {
  clearHideTimer()
  isHovered.value = true
}

function onMouseLeave() {
  if (!autoHide.value || isFreeFloating.value) return
  scheduleHide()
}

useEventListener(window, 'keydown', (e: KeyboardEvent) => {
  if (!autoHide.value || isFreeFloating.value || !e.altKey || e.key.toLowerCase() !== 's') return
  if (e.ctrlKey || e.metaKey || e.shiftKey) return
  const target = e.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
  e.preventDefault()
  clearHideTimer()
  isHovered.value = !isHovered.value
})

watch([autoHide, align, position, scale], ([newAutoHide]) => {
  if (newAutoHide && !isFreeFloating.value) {
    isHovered.value = true
    scheduleHide(2200)
  } else {
    clearHideTimer()
  }
})

onBeforeUnmount(() => {
  clearHideTimer()
  activeDragCleanup?.()
})

const { groups, group, edit } = useInstanceGroup()
const defaultColor = useInstanceGroupDefaultColor()

const instanceByPath = computed(() => new Map(instances.value.map(inst => [inst.path, inst])))

const instanceItems = computed(() => {
  const instanceMap = instanceByPath.value
  const pinnedSet = pinnedInstancesSet.value

  const isPinned = (item: typeof groups.value[0]): boolean =>
    typeof item === 'string'
      ? pinnedSet.has(item)
      : item.instances.some(path => pinnedSet.has(path))

  const getAccessTime = (item: typeof groups.value[0]): number =>
    typeof item === 'string'
      ? (instanceMap.get(item)?.lastAccessDate ?? 0)
      : Math.max(...item.instances.map(path => instanceMap.get(path)?.lastAccessDate ?? 0))

  const base = showOnlyPinned.value ? groups.value.filter(isPinned) : [...groups.value]

  return base
    .sort((a, b) => {
      const diff = Number(isPinned(b)) - Number(isPinned(a))
      return diff !== 0 ? diff : getAccessTime(b) - getAccessTime(a)
    })
    .slice(0, Math.max(1, notchMaxInstances.value))
})
</script>

<style scoped>
.sidebar-notch-wrapper {
  position: relative;
  display: flex;
  z-index: 10;
  pointer-events: none;
}

.sidebar-notch-wrapper.wrapper--auto-hide {
  position: fixed;
  z-index: 100;
}

.sidebar-notch-wrapper.wrapper--free {
  position: fixed;
  z-index: 105;
}

.sidebar-notch-wrapper.wrapper--auto-hide.wrapper--left {
  left: 0;
  top: 28px;
  bottom: 0;
}

.sidebar-notch-wrapper.wrapper--auto-hide.wrapper--right {
  right: 0;
  top: 28px;
  bottom: 0;
}

.sidebar-notch-wrapper.wrapper--auto-hide.wrapper--top {
  top: 30px;
  left: 0;
  right: 0;
  z-index: 102;
}

.sidebar-notch-wrapper.wrapper--auto-hide.wrapper--bottom {
  bottom: 0;
  left: 0;
  right: 0;
}

.sidebar-trigger {
  position: absolute;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
}

.sidebar-trigger::after {
  content: '';
  position: absolute;
  background: rgba(var(--v-theme-on-surface), 0.25);
  box-shadow: 0 0 8px rgba(0, 0, 0, 0.2);
  transition: width 0.25s cubic-bezier(0.4, 0, 0.2, 1), height 0.25s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.25s ease, background 0.25s ease;
}

.sidebar-trigger--silent::after {
  opacity: 0;
}

.wrapper--hovered .sidebar-trigger::after {
  background: rgb(var(--v-theme-primary));
  opacity: 0.7;
}

.wrapper--hovered .trigger--left::after,
.wrapper--hovered .trigger--right::after {
  width: 6px;
  height: 56px;
}

.wrapper--hovered .trigger--top::after,
.wrapper--hovered .trigger--bottom::after {
  width: 56px;
  height: 6px;
}

.trigger--left {
  left: 0;
  top: 58px;
  bottom: 0;
  width: 22px;
}

.trigger--left::after {
  left: 0;
  top: 50%;
  width: 4px;
  height: 40px;
  border-radius: 0 6px 6px 0;
  transform: translateY(-50%);
}

.trigger--right {
  right: 0;
  top: 58px;
  bottom: 0;
  width: 22px;
}

.trigger--right::after {
  right: 0;
  top: 50%;
  width: 4px;
  height: 40px;
  border-radius: 6px 0 0 6px;
  transform: translateY(-50%);
}

.trigger--top {
  top: 0;
  left: 256px;
  right: 256px;
  height: 52px;
}

.trigger--top::after {
  top: 0;
  left: 50%;
  width: 40px;
  height: 4px;
  border-radius: 0 0 6px 6px;
  transform: translateX(-50%);
}

.trigger--bottom {
  bottom: 0;
  left: 0;
  right: 0;
  height: 22px;
}

.trigger--bottom::after {
  bottom: 0;
  left: 50%;
  width: 40px;
  height: 4px;
  border-radius: 6px 6px 0 0;
  transform: translateX(-50%);
}

.sidebar-notch {
  position: relative;
  display: flex;
  align-items: center;
  padding: 8px;
  will-change: transform, opacity;
  transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease;
}

.wrapper--free .sidebar-notch {
  padding: 0;
}

.sidebar-notch--dragging {
  transition: none;
  opacity: 0.92;
}

.sidebar-notch--hidden.sidebar-notch--left {
  transform: translateX(-110%);
  opacity: 0;
}

.sidebar-notch--hidden.sidebar-notch--right {
  transform: translateX(110%);
  opacity: 0;
}

.sidebar-notch--hidden.sidebar-notch--top {
  transform: translateY(-110%);
  opacity: 0;
}

.sidebar-notch--hidden.sidebar-notch--bottom {
  transform: translateY(110%);
  opacity: 0;
}

.sidebar-notch--vertical {
  flex-direction: column;
  min-height: 100%;
  padding: 8px;
}

.sidebar-notch--horizontal {
  flex-direction: row;
  width: 100%;
  padding: 8px 22px;
}

.sidebar-notch--right {
  justify-content: flex-end;
}

.sidebar-notch--bottom {
  align-items: flex-end;
}

.sidebar-notch__container {
  display: flex;
  align-items: center;
  padding: 8px 6px;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.14));
  box-shadow: 0 10px 34px rgba(0, 0, 0, 0.36);
  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1), border-radius 0.25s ease, padding 0.25s ease, background-color 0.25s ease;
  pointer-events: auto;
}

.sidebar-notch__container--borderless {
  border-color: transparent !important;
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.22);
}

.sidebar-notch__container--compact {
  padding: 6px 4px;
}

.sidebar-notch__grip {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 18px;
  border-radius: 6px;
  opacity: 0.45;
  cursor: grab;
  transition: opacity 0.15s ease, background-color 0.15s ease;
  flex-shrink: 0;
}

.sidebar-notch__grip:hover {
  opacity: 0.95;
  background: rgba(var(--v-theme-on-surface), 0.12);
}

.sidebar-notch__grip:active {
  cursor: grabbing;
}

.sidebar-notch__section {
  display: flex;
  align-items: center;
  gap: inherit;
}

.sidebar-notch--vertical .sidebar-notch__section {
  flex-direction: column;
}

.sidebar-notch--horizontal .sidebar-notch__section {
  flex-direction: row;
}

.sidebar-notch--attached.sidebar-notch--left {
  padding-left: 0;
}

.sidebar-notch--attached.sidebar-notch--right {
  padding-right: 0;
}

.sidebar-notch--attached.sidebar-notch--top {
  padding-top: 0;
}

.sidebar-notch--attached.sidebar-notch--bottom {
  padding-bottom: 0;
}

.sidebar-notch--attached.sidebar-notch--left .sidebar-notch__container--attached {
  border-top-left-radius: 0 !important;
  border-bottom-left-radius: 0 !important;
  border-left: none;
}

.sidebar-notch--attached.sidebar-notch--right .sidebar-notch__container--attached {
  border-top-right-radius: 0 !important;
  border-bottom-right-radius: 0 !important;
  border-right: none;
}

.sidebar-notch--attached.sidebar-notch--top .sidebar-notch__container--attached {
  border-top-left-radius: 0 !important;
  border-top-right-radius: 0 !important;
  border-top: none;
}

.sidebar-notch--attached.sidebar-notch--bottom .sidebar-notch__container--attached {
  border-bottom-left-radius: 0 !important;
  border-bottom-right-radius: 0 !important;
  border-bottom: none;
}

.sidebar-notch--vertical .sidebar-notch__container {
  flex-direction: column;
}

.sidebar-notch--horizontal .sidebar-notch__container {
  flex-direction: row;
}

.sidebar-notch__divider {
  background: var(--color-border, rgba(var(--v-theme-on-surface), 0.12));
  border-radius: 1px;
  flex-shrink: 0;
}

.sidebar-notch--vertical .sidebar-notch__divider {
  width: 26px;
  height: 2px;
  margin: 2px 0;
}

.sidebar-notch--horizontal .sidebar-notch__divider {
  width: 2px;
  height: 26px;
  margin: 0 2px;
}

.sidebar-notch__spacer {
  flex: 1;
  min-width: 4px;
  min-height: 4px;
}

.sidebar-notch__instances {
  display: flex;
  align-items: center;
  max-width: 100%;
  gap: 3px;
  flex-shrink: 1;
  overflow: hidden;
  background: transparent !important;
  /* Reserve room for hover scale/lift shadows (blur 14px + y offset 5px), glow
     indicator (blur 16px), and pin badges so the scroll viewport never
     hard-clips them into a rectangular box. */
  padding: 16px 14px;
  margin: -16px -14px;
}

.sidebar-notch__container > .sidebar-notch__section,
.sidebar-notch__container > .sidebar-notch-item,
.sidebar-notch__container > .sidebar-notch__divider {
  position: relative;
  z-index: 1;
}

.sidebar-notch--vertical .sidebar-notch__instances {
  flex-direction: column;
  max-height: 348px;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 14px 16px;
  margin: -14px -16px;
}

.sidebar-notch--horizontal .sidebar-notch__instances {
  flex-direction: row;
  max-width: 448px;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 16px 14px;
  margin: -16px -14px;
}

.sidebar-notch__instances::-webkit-scrollbar {
  width: 0;
  height: 0;
}
</style>
