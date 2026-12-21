<template>
  <div
    class="relative flex h-full select-none flex-col overflow-auto pb-0 market-base modern"
    style="box-sizing: border-box"
    @wheel.stop
  >
    <SplitPane
      flex-left
      :min-percent="minPercentage ?? 30"
      :default-percent="splitPercent"
      @resize="saveSplitPercent"
      class="flex h-full w-full overflow-auto py-0"
    >
      <template #left>
        <div class="market-left relative flex flex-col h-full overflow-hidden">
          <v-progress-linear
            class="absolute left-0 right-0 top-0 z-20 m-0 p-0"
            :active="loading"
            height="3"
            :indeterminate="true"
          />
          <div v-roving-tabindex role="toolbar">
            <slot name="actions" />
            <v-alert
              v-if="error && !dismissedError"
              v-shared-tooltip="error.message"
              type="error"
              closable
              dense
              class="overflow-hidden text-ellipsis whitespace-nowrap"
              @click:close="dismissedError = true"
            >
              {{ error }}
            </v-alert>
          </div>
          <slot v-if="$slots.options" name="options" />
          <div
            v-else-if="items.length > 0 && !virtual"
            v-roving-tabindex="{ orientation: 'vertical', observe: false }"
            id="left-pane"
            role="listbox"
            :aria-multiselectable="!!selectionMode"
            class="visible-scroll h-full max-h-full w-full overflow-auto pl-1 pr-2 pt-2"
            @scroll="onScroll"
          >
            <template v-for="(item, index) in items" :key="getMarketItemKey(item, index)">
              <slot
                name="item"
                :item="item"
                :index="index"
                :has-update="typeof item !== 'object' || !('id' in item) ? false : !!plans[item.id]"
                :checked="
                  typeof item !== 'object' || !('id' in item) ? false : selections[item.id] || false
                "
                :selection-mode="
                  typeof item !== 'object' || !('id' in item)
                    ? false
                    : selectionMode && item.installed && item.installed.length > 0
                "
                :selected="
                  typeof item !== 'object' || !('id' in item)
                    ? false
                    : (selectedItem && selectedItem.id === item.id) || selections[item.id] || false
                "
                :on="{
                  // @ts-ignore
                  click: (event) => onSelect(event, item),
                }"
              />
            </template>
          </div>
          <v-virtual-scroll
            v-else-if="items.length > 0"
            v-roving-tabindex="{ orientation: 'vertical', observe: false }"
            :key="`market-left-${virtualItemHeight ?? 'auto'}`"
            id="left-pane"
            role="listbox"
            :aria-multiselectable="!!selectionMode"
            :item-height="virtualItemHeight"
            :item-key="getMarketItemKey"
            class="visible-scroll h-full max-h-full w-full overflow-auto pl-1 pr-2 pt-2"
            :items="items"
            @scroll="onScroll"
          >
            <template #default="{ item, index }">
              <slot
                name="item"
                :item="item"
                :index="index"
                :has-update="typeof item !== 'object' || !('id' in item) ? false : !!plans[item.id]"
                :checked="
                  typeof item !== 'object' || !('id' in item) ? false : selections[item.id] || false
                "
                :selection-mode="
                  typeof item !== 'object' || !('id' in item)
                    ? false
                    : selectionMode && item.installed && item.installed.length > 0
                "
                :selected="
                  typeof item !== 'object' || !('id' in item)
                    ? false
                    : (selectedItem && selectedItem.id === item.id) || selections[item.id] || false
                "
                :on="{
                  // @ts-ignore
                  click: (event) => onSelect(event, item),
                }"
              />
            </template>
          </v-virtual-scroll>
          <div v-else class="flex-1 min-h-0 h-full">
            <slot name="placeholder" />
          </div>
          <slot name="list-footer" />
        </div>
      </template>
      <template #right>
        <div
          key="market-right"
          id="right-pane"
          class="relative flex flex-col h-full flex-grow-0 overflow-y-auto overflow-x-hidden market-right"
        >
          <Transition name="market-pane-fade">
            <div
              v-show="!hasSelectedContent && $slots.filter"
              class="market-filter-cache absolute inset-0"
            >
              <slot name="filter" />
            </div>
          </Transition>
          <Transition name="market-pane-fade" mode="out-in">
            <slot
              v-if="hasSelectedContent || !$slots.filter"
              name="content"
              :key="selectedId || 'market-content'"
              :selected-item="selectedItem"
              :selected-id="selectedId"
              :selected-modrinth-id="selectedModrinthId"
              :selected-curseforge-id="selectedCurseforgeId"
              :updating="plans[selectedItem?.id ?? '']?.updating"
            />
          </Transition>
        </div>
      </template>
    </SplitPane>
    <slot />
  </div>
</template>

<script lang="ts" setup>
import SplitPane from '@/components/SplitPane.vue'
import { kDialogModel } from '@/composables/dialog'
import { ProjectGroup } from '@/composables/modGroup'
import { UpgradePlan } from '@/composables/modUpgrade'
import { useQuery } from '@/composables/query'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { getMarketItemKey } from '@/util/marketItemKey'
import {
  hasMarketSelectionContent,
  isMarketMultiSelectionClick,
  updateMarketSelection,
} from '@/util/marketSelection'
import { ProjectEntry } from '@/util/search'
import { useLocalStorage } from '@vueuse/core'

const savedSplitPercent = useLocalStorage('marketSplitPercent', 30, {
  writeDefaults: false,
  flush: 'sync',
})
function saveSplitPercent(percent: number) {
  savedSplitPercent.value = percent
}
const splitPercent = computed(() => {
  const min = props.minPercentage ?? 30
  const percent = savedSplitPercent.value
  return Number.isFinite(percent) && percent >= min && percent <= 100 - min ? percent : 30
})

const props = withDefaults(defineProps<{
  plans: Record<string, UpgradePlan>
  items: (ProjectEntry | ProjectGroup | string)[]
  itemHeight: number
  virtualItemHeight?: number
  selectionMode?: boolean
  autoSelectionMode?: boolean
  loading?: boolean
  error?: any
  minPercentage?: number
  /**
   * Virtualize the left list (uniform item heights, windowed rendering).
   * Disable for short lists with group header rows: virtualization forces
   * every row (including group labels) to reserve a full item height, which
   * reads as a big empty band above the first entry.
   */
  virtual?: boolean
}>(), {
  virtual: true,
})
const emit = defineEmits<{
  (event: 'load'): void
  (event: 'drop', e: DragEvent): void
  (event: 'update:selectionMode', v: boolean): void
}>()

const selectedId = useQuery('id')
const selectedItem = computed(() => {
  if (!selectedId.value) return undefined
  return props.items.find(
    (i) => typeof i === 'object' && 'id' in i && i.id === selectedId.value,
  ) as ProjectEntry | undefined
})
const hasSelectedContent = computed(() =>
  hasMarketSelectionContent(selectedId.value, selectedItem.value),
)

const selectedModrinthId = computed(() => {
  const id = selectedId.value
  if (id && id?.startsWith('modrinth:')) {
    return id.substring('modrinth:'.length)
  }
  const item = selectedItem.value
  return item?.modrinthProjectId || item?.modrinth?.project_id || ''
})
const selectedCurseforgeId = computed(() => {
  const id = selectedId.value
  if (id && id?.startsWith('curseforge:')) {
    return Number(id.substring('curseforge:'.length))
  }
  return selectedItem.value?.curseforgeProjectId || selectedItem.value?.curseforge?.id || undefined
})

// Anchor item for shift-click range selection. Unlike `selectedId` (which only
// reflects the item selected outside of selection mode), this is updated on
// every click while in selection mode so range-selecting a new chunk doesn't
// require leaving and re-entering selection mode.
const anchorId = ref<string | undefined>()

watch(
  () => props.selectionMode,
  (v) => {
    anchorId.value = v ? selectedId.value || undefined : undefined
  },
)

const onSelect = (event: MouseEvent, i: any) => {
  const modifiers = {
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
  }
  if (
    i.installed &&
    i.installed.length > 0 &&
    isMarketMultiSelectionClick(!!props.selectionMode, !!props.autoSelectionMode, modifiers)
  ) {
    if (!props.selectionMode) emit('update:selectionMode', true)
    const next = updateMarketSelection(
      props.items,
      i.id,
      selectedId.value || undefined,
      anchorId.value,
      selections.value,
      modifiers,
    )
    selections.value = next.selections
    anchorId.value = next.anchorId
  } else {
    selectedId.value = selectedId.value === i.id ? '' : i.id
    selections.value = {}
    anchorId.value = selectedId.value || undefined
  }
}

const dismissedError = ref(false)
watch(
  () => props.error,
  () => {
    dismissedError.value = false
  },
)

const onScroll = (e: Event) => {
  const target = e.target as HTMLElement
  if (!target) return
  if (target.scrollTop + target.clientHeight >= target.scrollHeight - 200) {
    emit('load')
  }
}

const selections = inject('selections', () => ref({} as Record<string, boolean>), true)
const { current } = injection(kDialogModel)
const onKeyPress = (e: KeyboardEvent) => {
  if (current.value.dialog) return
  // ctrl+a
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyA') {
    e.preventDefault()
    e.stopPropagation()
    emit('update:selectionMode', true)

    const _selections: Record<string, boolean> = {}
    for (const item of props.items) {
      if (typeof item === 'string' || !('id' in item)) continue
      if (
        'installed' in item &&
        Array.isArray((item as any).installed) &&
        (item as any).installed.length > 0
      ) {
        _selections[item.id] = true
      }
    }
    selections.value = _selections
  }
  // esc
  if (e.key === 'Escape') {
    emit('update:selectionMode', false)
    selections.value = {}
  }
}
onMounted(() => {
  document.addEventListener('keydown', onKeyPress)
})
onUnmounted(() => {
  document.removeEventListener('keydown', onKeyPress)
})
</script>

<style scoped>
.responsive-container {
  container-type: size;
  width: 100%;
}

.market-base {
  padding: 12px;
}

.market-base :deep(.splitter-pane.splitter-paneL.vertical) {
  padding-right: 6px;
}

.market-base :deep(.splitter-pane.splitter-paneR.vertical) {
  padding-left: 6px;
}

.market-base :deep(#left-pane .v-virtual-scroll__item) {
  display: flow-root;
}

.market-base :deep(.market-left),
.market-base :deep(.market-right) {
  background: var(--surface-bg);
  -webkit-backdrop-filter: blur(var(--surface-blur));
  backdrop-filter: blur(var(--surface-blur));
  border: 1px solid var(--color-border, rgba(var(--v-border-color), var(--v-border-opacity)));
  border-radius: var(--card-radius);
}

.market-base :deep(.market-left),
.market-base :deep(.market-right) {
  padding-right: 8px;
  padding-bottom: 12px;
}

.market-base :deep(.market-right) {
  padding-top: 12px;
}

.market-base :deep(.splitter-pane-resizer.vertical) {
  background-color: transparent;
  border-color: transparent;
}

.market-base :deep(#left-pane::-webkit-scrollbar),
.market-base :deep(.market-right::-webkit-scrollbar),
.market-base :deep(.market-filter-cache::-webkit-scrollbar),
.market-base :deep(.market-filter-card > .overflow-y-auto::-webkit-scrollbar),
.market-base :deep(.market-filter-card .tab::-webkit-scrollbar),
.market-base :deep(.mod-detail::-webkit-scrollbar) {
  width: 24px;
}

.market-base :deep(#left-pane::-webkit-scrollbar-thumb:vertical),
.market-base :deep(.market-right::-webkit-scrollbar-thumb:vertical),
.market-base :deep(.market-filter-cache::-webkit-scrollbar-thumb:vertical),
.market-base :deep(.market-filter-card > .overflow-y-auto::-webkit-scrollbar-thumb:vertical),
.market-base :deep(.market-filter-card .tab::-webkit-scrollbar-thumb:vertical),
.market-base :deep(.mod-detail::-webkit-scrollbar-thumb:vertical) {
  border-left: 8px solid transparent;
  border-right: 8px solid transparent;
  border-radius: 12px / 4px;
  background-clip: padding-box;
}

.market-base :deep(#left-pane::-webkit-scrollbar-track:vertical),
.market-base :deep(.market-right::-webkit-scrollbar-track:vertical),
.market-base :deep(.market-filter-cache::-webkit-scrollbar-track:vertical),
.market-base :deep(.market-filter-card > .overflow-y-auto::-webkit-scrollbar-track:vertical),
.market-base :deep(.market-filter-card .tab::-webkit-scrollbar-track:vertical),
.market-base :deep(.mod-detail::-webkit-scrollbar-track:vertical) {
  margin-top: 12px;
  margin-bottom: 12px;
}

.market-base :deep(.market-filter-card .tab > .v-card),
.market-base :deep(.market-filter-card .filter-category-column) {
  padding: 4px;
  background: transparent;
  border: 0;
  box-shadow: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

.market-base :deep(.mod-detail .header-container) {
  padding: 0 0 8px;
  background: transparent;
  border: 0;
  box-shadow: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

.market-base :deep(.market-filter-card .market-tabs) {
  margin: 6px 12px 10px 12px;
  border-radius: 12px;
  padding: 3px;
  border: 1px solid transparent;
  background: transparent;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

.market-base :deep(.market-filter-card .market-tabs .v-btn__overlay),
.market-base :deep(.market-filter-card .market-tabs .v-btn__underlay),
.market-base :deep(.market-filter-card .market-tabs .v-tab__slider) {
  display: none;
}

.market-base :deep(.market-filter-card .market-tabs .v-slide-group__content) {
  gap: 10px;
}

.market-base :deep(.market-filter-card .market-tab) {
  border-radius: 9px;
  font-weight: 500;
  font-size: 0.85rem;
  text-transform: none;
  letter-spacing: normal;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  min-height: 32px;
  height: 32px;
  opacity: 0.65;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.market-base :deep(.market-filter-card .market-tab:hover) {
  opacity: 1;
  background: rgba(var(--v-theme-on-surface), 0.08);
  color: rgb(var(--v-theme-on-surface));
}

.market-base :deep(.market-filter-card .market-tab.v-tab--selected),
.market-base :deep(.market-filter-card .market-tab--active) {
  background: rgba(var(--v-theme-on-surface), 0.12);
  color: rgb(var(--v-theme-on-surface));
  opacity: 1;
  font-weight: 600;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
}

.market-base :deep(.mod-detail .v-expansion-panel) {
  background: rgba(var(--v-theme-on-surface), 0.03);
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

.market-base :deep(.mod-detail .market-neutral-surface) {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.05));
}

.market-base :deep(.mod-detail .header-container > .flex-col) {
  min-width: 0;
}

.market-base :deep(.mod-detail .header-container [role='toolbar']),
.market-base :deep(.mod-detail .header-container .ml-1.flex) {
  flex-wrap: wrap;
}

.market-base :deep(.mod-detail .market-detail-stat) {
  background: rgba(var(--v-theme-on-surface), 0.05);
  white-space: nowrap;
}

.market-pane-fade-enter-active,
.market-pane-fade-leave-active {
  transition: opacity 100ms ease;
}

.market-pane-fade-enter-from,
.market-pane-fade-leave-to {
  opacity: 0;
}

.market-filter-cache {
  overflow-x: hidden;
  overflow-y: auto;
  /* Respect the .market-right padding (8px right / 12px bottom) the way the
     left pane's scroller is inset, so the scrollbar keeps the same gutter as
     the list pane instead of sitting flush against the card border. */
  inset: 0 8px 12px 0;
  /* Same content-to-scrollbar gutter as the left pane's scroller (pr-2), and
     a left gutter matching the right-side stack (cache pr + .market-right pr)
     so the filter card's margins to the pane edges balance out. */
  padding-right: 8px;
  padding-left: 16px;
}

.market-base :deep(.v-sheet.v-alert) {
  margin: 4px;
}

.market-base :deep(#left-pane) {
  overflow-anchor: none;
}

.market-base :deep(.v-virtual-scroll__item) {
  left: 6px;
}
</style>
