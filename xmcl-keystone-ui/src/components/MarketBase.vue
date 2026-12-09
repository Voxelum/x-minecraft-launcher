<template>
  <div
    class="relative flex h-full select-none flex-col overflow-auto pb-0 market-base modern"
    style="box-sizing: border-box"
    @wheel.stop
  >
    <v-progress-linear
      class="absolute left-0 top-0 z-20 m-0 p-0"
      :active="loading"
      height="3"
      :indeterminate="true"
    />
    <SplitPane
      flex-left
      :min-percent="minPercentage ?? 30"
      :default-percent="splitPercent"
      @resize="saveSplitPercent"
      class="flex h-full w-full overflow-auto py-0"
    >
      <template #left>
        <div class="market-left flex flex-col h-full overflow-hidden">
          <div v-roving-tabindex role="toolbar">
            <slot
              name="actions"
            />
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
          <v-virtual-scroll
            v-else-if="items.length > 0"
            v-roving-tabindex
            :key="`market-left-${virtualItemHeight ?? 'auto'}`"
            id="left-pane"
            role="listbox"
            :aria-multiselectable="!!selectionMode"
            :bench="16"
            :item-height="virtualItemHeight"
            class="visible-scroll h-full max-h-full w-full overflow-auto pl-1 pt-2"
            :items="items"
            @scroll="onScroll"
          >
            <template #default="{ item, index }">
              <slot
                name="item"
                :item="item"
                :index="index"
                :has-update="typeof item !== 'object' || !('id' in item) ? false : !!plans[item.id]"
                :checked="typeof item !== 'object' || !('id' in item) ? false : (selections[item.id] || false)"
                :selection-mode="typeof item !== 'object' || !('id' in item) ? false : (selectionMode && item.installed && item.installed.length > 0)"
                :selected="typeof item !== 'object' || !('id' in item) ? false : ((selectedItem && (selectedItem.id === item.id) || selections[item.id]) || false)"
                :on="{
                  // @ts-ignore
                  click: (event) => onSelect(event, item)
                }"
              />
            </template>
          </v-virtual-scroll>
          <div v-else class="flex-1 min-h-0 h-full">
            <slot
              name="placeholder"
            />
          </div>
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

<script lang=ts setup>
import SplitPane from '@/components/SplitPane.vue'
import { kDialogModel } from '@/composables/dialog'
import { ProjectGroup } from '@/composables/modGroup'
import { UpgradePlan } from '@/composables/modUpgrade'
import { useQuery } from '@/composables/query'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { injection } from '@/util/inject'
import { hasMarketSelectionContent, isMarketMultiSelectionClick, updateMarketSelection } from '@/util/marketSelection'
import { ProjectEntry } from '@/util/search'
import { useLocalStorage } from '@vueuse/core'

const savedSplitPercent = useLocalStorage('marketSplitPercent', 30, { writeDefaults: false, flush: 'sync' })
function saveSplitPercent(percent: number) {
  savedSplitPercent.value = percent
}
const splitPercent = computed(() => {
  const min = props.minPercentage ?? 30
  const percent = savedSplitPercent.value
  return Number.isFinite(percent) && percent >= min && percent <= 100 - min ? percent : 30
})

const props = defineProps<{
  plans: Record<string, UpgradePlan>
  items: (ProjectEntry | ProjectGroup | string)[]
  itemHeight: number
  virtualItemHeight?: number
  selectionMode?: boolean
  autoSelectionMode?: boolean
  loading?: boolean
  error?: any
  minPercentage?: number
}>()
const emit = defineEmits<{
  (event: 'load'): void
  (event: 'drop', e: DragEvent): void
  (event: 'update:selectionMode', v: boolean): void
}>()

const selectedId = useQuery('id')
const selectedItem = computed(() => {
  if (!selectedId.value) return undefined
  return props.items.find((i) => typeof i === 'object' && 'id' in i && i.id === selectedId.value) as ProjectEntry | undefined
})
const hasSelectedContent = computed(() => hasMarketSelectionContent(selectedId.value, selectedItem.value))

const selectedModrinthId = computed(() => {
  const id = selectedId.value
  if (id && id?.startsWith('modrinth:')) {
    return id.substring('modrinth:'.length)
  }
  const item = selectedItem.value
  return item?.modrinthProjectId ||
    item?.modrinth?.project_id ||
    ''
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

watch(() => props.selectionMode, (v) => {
  anchorId.value = v ? (selectedId.value || undefined) : undefined
})

const onSelect = (event: MouseEvent, i: any) => {
  const modifiers = {
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
  }
  if (i.installed && i.installed.length > 0 && isMarketMultiSelectionClick(!!props.selectionMode, !!props.autoSelectionMode, modifiers)) {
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
watch(() => props.error, () => {
  dismissedError.value = false
})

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
      if ('installed' in item && Array.isArray((item as any).installed) && (item as any).installed.length > 0) {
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
</style>

<style>
.market-base {
  padding: 12px !important;
}

.v-application .market-base .splitter-pane.splitter-paneL.vertical {
  padding-right: 6px;
}

.v-application .market-base .splitter-pane.splitter-paneR.vertical {
  padding-left: 6px;
}

.market-base #left-pane .v-virtual-scroll__item {
  display: flow-root;
}

.v-application .market-base .market-left,
.v-application .market-base .market-right {
  background: var(--color-card-bg, var(--surface-bg));
  -webkit-backdrop-filter: blur(var(--blur-card, var(--surface-blur)));
  backdrop-filter: blur(var(--blur-card, var(--surface-blur)));
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: var(--card-radius);
}

.v-application .market-base .splitter-pane-resizer.vertical {
  background-color: transparent;
  border-color: transparent;
}

.market-base #left-pane::-webkit-scrollbar,
.market-base .market-right::-webkit-scrollbar,
.market-base .market-filter-cache::-webkit-scrollbar,
.market-base .market-filter-card > .overflow-y-auto::-webkit-scrollbar,
.market-base .market-filter-card .tab::-webkit-scrollbar,
.market-base .mod-detail::-webkit-scrollbar {
  width: 24px;
}

.market-base #left-pane::-webkit-scrollbar-thumb:vertical,
.market-base .market-right::-webkit-scrollbar-thumb:vertical,
.market-base .market-filter-cache::-webkit-scrollbar-thumb:vertical,
.market-base .market-filter-card > .overflow-y-auto::-webkit-scrollbar-thumb:vertical,
.market-base .market-filter-card .tab::-webkit-scrollbar-thumb:vertical,
.market-base .mod-detail::-webkit-scrollbar-thumb:vertical {
  border-left: 8px solid transparent;
  border-right: 8px solid transparent;
  border-radius: 12px / 4px;
  background-clip: padding-box;
}

.market-base #left-pane::-webkit-scrollbar-track:vertical,
.market-base .market-right::-webkit-scrollbar-track:vertical,
.market-base .market-filter-cache::-webkit-scrollbar-track:vertical,
.market-base .market-filter-card > .overflow-y-auto::-webkit-scrollbar-track:vertical,
.market-base .market-filter-card .tab::-webkit-scrollbar-track:vertical,
.market-base .mod-detail::-webkit-scrollbar-track:vertical {
  margin-block: 12px;
}

.market-base .market-filter-card .tab > .v-card,
.market-base .market-filter-card .filter-category-column {
  padding: 4px !important;
  background: transparent !important;
  border: 0 !important;
  box-shadow: none !important;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

.market-base .mod-detail .header-container {
  padding: 0 0 8px !important;
  background: transparent !important;
  border: 0 !important;
  box-shadow: none !important;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

.market-base .market-filter-card .market-tabs {
  margin: 6px 12px 10px 12px;
  border-radius: 12px;
  padding: 3px;
  border: 1px solid transparent;
  background: transparent !important;
  border-color: transparent !important;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

.market-base .market-filter-card .market-tabs .v-btn__overlay,
.market-base .market-filter-card .market-tabs .v-btn__underlay,
.market-base .market-filter-card .market-tabs .v-tab__slider {
  display: none !important;
}

.market-base .market-filter-card .market-tabs .v-slide-group__content {
  gap: 10px;
}

.market-base .market-filter-card .market-tab {
  border-radius: 9px !important;
  font-weight: 500;
  font-size: 0.85rem;
  text-transform: none;
  letter-spacing: normal;
  transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  min-height: 32px;
  height: 32px;
  opacity: 0.65;
  color: rgba(var(--v-theme-on-surface), 0.7) !important;
}

.market-base .market-filter-card .market-tab:hover {
  opacity: 1;
  background: rgba(var(--v-theme-on-surface), 0.08);
  color: rgb(var(--v-theme-on-surface)) !important;
}

.market-base .market-filter-card .market-tab.v-tab--selected,
.market-base .market-filter-card .market-tab--active {
  background: rgba(var(--v-theme-on-surface), 0.12) !important;
  color: rgb(var(--v-theme-on-surface)) !important;
  opacity: 1 !important;
  font-weight: 600 !important;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.1) !important;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15) !important;
}

.market-base .mod-detail .v-expansion-panel {
  background: rgba(var(--v-theme-on-surface), 0.03) !important;
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.1)) !important;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

.market-base .mod-detail .market-neutral-surface {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.05)) !important;
}

.market-base .mod-detail .header-container > .flex-col {
  min-width: 0;
}

.market-base .mod-detail .header-container [role='toolbar'],
.market-base .mod-detail .header-container .ml-1.flex {
  flex-wrap: wrap;
}

.market-base .mod-detail .market-detail-stat {
  background: rgba(var(--v-theme-on-surface), 0.05);
  white-space: nowrap;
}

.v-application .market-base .info {
  background-color: rgba(33, 150, 243, 0.8) !important;
  border-color: rgba(33, 150, 243, 0.8) !important;
}

.v-application .market-base .error {
  background-color: rgba(255, 82, 82, 0.8) !important;
  border-color: rgba(255, 82, 82, 0.8) !important;
}

.dark.v-application .market-base .info {
  background-color: rgba(33, 150, 243, 0.5) !important;
  border-color: rgba(33, 150, 243, 0.5) !important;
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
}

.dark.v-application .market-base .error {
  background-color: rgba(255, 82, 82, 0.5) !important;
  border-color: rgba(255, 82, 82, 0.5) !important;
}

.market-base .v-sheet.v-alert {
    margin: 4px 4px 4px 4px !important;
}

.market-base .v-virtual-scroll__item {
  left: 6px;
}

.dark .market-right {
  background-color: rgba(0, 0, 0, 0.3);
  backdrop-filter: blur(4px);
}
</style>
