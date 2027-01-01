<template>
  <div ref="instanceListEl" class="sidebar-instances">
    <template v-if="isValidating && filteredGroups.length === 0">
      <v-skeleton-loader
        v-for="i in 5"
        :key="i"
        class="!bg-transparent non-moveable my-2 mx-auto sidebar-instances__skeleton"
        type="avatar"
      />
    </template>
    <template
      v-for="i of filteredGroups"
      :key="typeof i === 'string' ? i : i.id"
    >
      <AppSideBarInstanceItem
        v-if="typeof i === 'string'"
        :path="i"
        :pinned="isInstancePinned(i)"
        @arrange="move($event.targetPath, i, $event.previous)"
        @group="group($event, i)"
        @toggle-pin="togglePinInstance(i)"
      />
      <AppSideBarGroupItem
        v-else-if="typeof i === 'object'"
        :group="i"
        :color="i.color || defaultColor"
        @arrange="move($event.targetPath, $event.toPath || i, $event.previous)"
        @group="group($event, i)"
        @setting="edit($event.id, { name: $event.name, color: $event.color, icon: $event.icon })"
      />
    </template>

    <AppSideBarItem
      v-if="showAddInstanceButton"
      id="create-instance-button"
      data-testid="create-instance"
      v-shared-tooltip="() => ({ text: t('instances.add'), direction: tooltipDirection })"
      :aria-label="t('instances.add')"
      icon="add"
      clickable
      class="add-instance-button"
      @click="showAddInstance()"
    />
  </div>
</template>

<script setup lang="ts">
import { useDialog } from '@/composables/dialog'
import { useInstanceGroup, useInstanceGroupDefaultColor, useSidebarGroupExpansion } from '@/composables/instanceGroup'
import { AddInstanceDialogKey } from '@/composables/instanceTemplates'
import { instanceSelectionMoveBus, kInstances } from '@/composables/instances'
import {
  useClassicSidebarTooltipDirection,
  useInjectSidebarSettings,
} from '@/composables/sidebarSettings'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { InstanceGroupData } from '@xmcl/runtime-api'
import AppSideBarGroupItem from './AppSideBarGroupItem.vue'
import AppSideBarInstanceItem from './AppSideBarInstanceItem.vue'
import AppSideBarItem from './AppSideBarItem.vue'

const { t } = useI18n()
const { isValidating, selectedInstance } = injection(kInstances)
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
  if (!el) {
    // The selected row may be hidden inside a collapsed folder, whose items
    // are not rendered. Expand the containing folder; the mutation observer
    // below retries the scroll once the row appears.
    expandGroupOfSelectedInstance()
    return false
  }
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
// re-arming the scroll (or force-expanding a manually collapsed folder)
// would make the sidebar jump for a selection that never changed. The
// store emits the bus synchronously inside its `instanceMove` replay,
// before the watcher below is flushed.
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
// The folder expand runs a 0.2s CSS transition (`.sidebar-folder` in
// AppSideBarGroupItem). The observer retry fires mid-animation against
// settling geometry — the clipped container can even be mistaken for the
// scroll container — and never runs again once the animation ends.
// Re-check the scroll after it has settled so the instance is fully shown.
const POST_EXPAND_SCROLL_DELAY = 260
let postExpandScrollTimer = 0
function schedulePostExpandScroll(groupId: string) {
  clearTimeout(postExpandScrollTimer)
  postExpandScrollTimer = window.setTimeout(() => {
    postExpandScrollTimer = 0
    const current = selectedInstance.value
    if (!current || !instanceListEl.value) return
    // A manual collapse or a membership change in the meantime cancels.
    if (!isGroupExpanded(groupId)) return
    if (findContainingGroup(current)?.id !== groupId) return
    scrollSelectedIntoView()
  }, POST_EXPAND_SCROLL_DELAY)
}
onBeforeUnmount(() => {
  stopSelectionMove()
  listObserver.disconnect()
  cancelAnimationFrame(scrollRaf)
  clearTimeout(postExpandScrollTimer)
})
const { show: showAddInstance } = useDialog(AddInstanceDialogKey)
const { groups, move, group, edit } = useInstanceGroup()
const { isGroupExpanded, setGroupExpanded } = useSidebarGroupExpansion()

function findContainingGroup(path: string): InstanceGroupData | undefined {
  return groups.value.find(
    (item): item is InstanceGroupData => typeof item !== 'string' && item.instances.includes(path),
  )
}

/**
 * Expand the folder holding the selected instance when its row is not
 * rendered, so the pending scroll can reveal it. Returns whether a folder
 * was expanded.
 */
function expandGroupOfSelectedInstance(): boolean {
  const path = selectedInstance.value
  if (!path) return false
  const containing = findContainingGroup(path)
  if (!containing || isGroupExpanded(containing.id)) return false
  setGroupExpanded(containing.id, true)
  schedulePostExpandScroll(containing.id)
  return true
}

// Auto-grouping (or a manual drag) can move the selected instance into a
// collapsed folder right after the selection scroll already succeeded at the
// top level. Opening the folder on membership change — and re-arming the
// scroll — keeps the instance visible. Keyed on membership only, so manual
// folder toggles never re-expand or yank the scroll.
const selectedInstanceGroupId = computed(() => {
  const path = selectedInstance.value
  if (!path) return undefined
  return findContainingGroup(path)?.id
})
watch(selectedInstanceGroupId, (groupId) => {
  if (!groupId || isGroupExpanded(groupId)) return
  setGroupExpanded(groupId, true)
  pendingScroll = true
  schedulePostExpandScroll(groupId)
})
const {
  position,
  showOnlyPinned,
  showAddInstanceButton,
  isInstancePinned,
  togglePinInstance,
} = useInjectSidebarSettings()
const tooltipDirection = useClassicSidebarTooltipDirection(position)

const filteredGroups = computed(() => {
  if (!showOnlyPinned.value) return groups.value
  const current = selectedInstance.value
  return groups.value.filter(item =>
    typeof item === 'string'
      ? isInstancePinned(item) || current === item
      : item.instances.some(inst => isInstancePinned(inst) || current === inst),
  )

})

const defaultColor = useInstanceGroupDefaultColor()
</script>

<style scoped>
.sidebar-instances {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}

.sidebar-instances__skeleton {
  width: 48px;
  height: 48px;
}

.add-instance-button {
  --sidebar-item-color: var(--color-success, #4caf50);
}
</style>

<style>
.sidebar-instances__skeleton .v-skeleton-loader__avatar {
  margin: 0 auto !important;
}
</style>
