<template>
  <SettingCard class="mb-4" :title="t('setting.sidebarStyle')" icon="dashboard">
    <div class="flex flex-col gap-4">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-1.5 flex-wrap">
          <v-btn
            variant="tonal"
            size="small"
            :color="sidebarLockLayout ? 'warning' : 'primary'"
            :prepend-icon="sidebarLockLayout ? 'lock' : 'lock_open'"
            @click="sidebarLockLayout = !sidebarLockLayout"
          >
            {{ sidebarLockLayout ? t('setting.sidebarLayoutLocked') : t('setting.sidebarLayoutUnlocked') }}
          </v-btn>
          <template v-if="sidebarStyle === 'notch' && notchFreePos">
            <v-btn
              variant="tonal"
              size="small"
              prepend-icon="screen_rotation"
              @click="notchFreeOrientation = notchFreeOrientation === 'vertical' ? 'horizontal' : 'vertical'"
            >
              {{ t('setting.sidebarFlipOrientation') }}
            </v-btn>
            <v-btn
              variant="tonal"
              size="small"
              prepend-icon="dock_to_left"
              @click="notchFreePos = null"
            >
              {{ t('setting.sidebarDockToEdge') }}
            </v-btn>
          </template>
        </div>

        <div class="flex items-center gap-1">
          <v-btn
            variant="text"
            size="small"
            :color="exportCopied ? 'success' : undefined"
            :prepend-icon="exportCopied ? 'check' : 'content_copy'"
            @click="onExportSettings"
          >
            {{ exportCopied ? t('setting.sidebarExportCopied') : t('setting.sidebarExport') }}
          </v-btn>
          <v-btn
            variant="text"
            size="small"
            prepend-icon="file_download"
            @click="toggleImportPanel"
          >
            {{ t('setting.sidebarImport') }}
          </v-btn>
          <v-btn
            variant="text"
            size="small"
            color="warning"
            prepend-icon="restart_alt"
            data-testid="sidebar-settings-reset"
            @click="resetSidebarSettings"
          >
            {{ t('shared.reset') }}
          </v-btn>
        </div>
      </div>

      <div v-if="showImportPanel" class="surface-panel pa-3 flex flex-col gap-2">
        <v-textarea
          v-model="importText"
          :placeholder="t('setting.sidebarImportPlaceholder')"
          rows="3"
          density="compact"
          variant="outlined"
          hide-details
          no-resize
          class="text-caption font-mono"
        />
        <div class="flex items-center justify-between gap-2">
          <span v-if="importError" class="text-caption text-error">
            {{ t('setting.sidebarImportInvalid') }}
          </span>
          <span v-else class="text-caption sidebar-muted">
            {{ t('setting.sidebarImportHint') }}
          </span>
          <div class="flex items-center gap-1.5">
            <v-btn size="small" variant="text" @click="showImportPanel = false">
              {{ t('shared.cancel') }}
            </v-btn>
            <v-btn
              size="small"
              color="primary"
              variant="flat"
              :disabled="!importText.trim()"
              @click="onApplyImport"
            >
              {{ t('setting.sidebarImportApply') }}
            </v-btn>
          </div>
        </div>
      </div>

      <v-tabs
        v-model="activeTab"
        density="compact"
        color="primary"
        class="sidebar-settings-tabs"
      >
        <v-tab value="layout" class="text-caption font-weight-bold">
          <v-icon start size="16">view_quilt</v-icon>
          {{ t('setting.sidebarTabLayout') }}
        </v-tab>
        <v-tab value="items" class="text-caption font-weight-bold">
          <v-icon start size="16">reorder</v-icon>
          {{ t('setting.sidebarTabItems') }}
        </v-tab>
        <v-tab value="tools" class="text-caption font-weight-bold">
          <v-icon start size="16">extension</v-icon>
          {{ t('setting.sidebarTabTools') }}
        </v-tab>
      </v-tabs>

      <div v-if="activeTab === 'layout'" class="flex flex-col gap-4">
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div class="surface-panel pa-3.5 flex flex-col gap-2.5">
            <span class="text-caption font-weight-bold sidebar-muted uppercase tracking-wider">
              {{ t('setting.sidebarStyle') }}
            </span>
            <v-btn-toggle
              v-roving-tabindex
              v-model="sidebarStyleIndex"
              mandatory
              density="compact"
              variant="outlined"
              color="primary"
              :aria-label="t('setting.sidebarStyle')"
            >
              <v-btn size="small" class="flex-1">
                <v-icon start size="small">view_sidebar</v-icon>
                {{ t('setting.sidebarClassic') }}
              </v-btn>
              <v-btn size="small" class="flex-1">
                <v-icon start size="small">dashboard</v-icon>
                {{ t('setting.sidebarNotch') }}
              </v-btn>
            </v-btn-toggle>
          </div>

          <div class="surface-panel pa-3.5 flex flex-col gap-2.5">
            <span class="text-caption font-weight-bold sidebar-muted uppercase tracking-wider">
              {{ t('setting.sidebarPosition') }}
            </span>
            <v-btn-toggle
              v-roving-tabindex
              v-model="sidebarPositionIndex"
              mandatory
              density="compact"
              variant="outlined"
              color="primary"
              :aria-label="t('setting.sidebarPosition')"
            >
              <v-btn size="small" class="flex-1" :title="t('setting.sidebarPosLeft')">
                <v-icon size="small">arrow_back</v-icon>
              </v-btn>
              <v-btn size="small" class="flex-1" :title="t('setting.sidebarPosRight')">
                <v-icon size="small">arrow_forward</v-icon>
              </v-btn>
              <v-btn v-if="sidebarStyle === 'notch'" size="small" class="flex-1" :title="t('setting.sidebarPosTop')">
                <v-icon size="small">arrow_upward</v-icon>
              </v-btn>
              <v-btn v-if="sidebarStyle === 'notch'" size="small" class="flex-1" :title="t('setting.sidebarPosBottom')">
                <v-icon size="small">arrow_downward</v-icon>
              </v-btn>
            </v-btn-toggle>
          </div>

          <div class="surface-panel pa-3.5 flex flex-col gap-2.5">
            <span class="text-caption font-weight-bold sidebar-muted uppercase tracking-wider">
              {{ t('setting.sidebarIconShape') }}
            </span>
            <v-btn-toggle
              v-roving-tabindex
              v-model="iconShapeIndex"
              mandatory
              density="compact"
              variant="outlined"
              color="primary"
              :aria-label="t('setting.sidebarIconShape')"
            >
              <v-btn size="small" class="flex-1">{{ t('setting.sidebarShapeRounded') }}</v-btn>
              <v-btn size="small" class="flex-1">{{ t('setting.sidebarShapeCircle') }}</v-btn>
              <v-btn size="small" class="flex-1">{{ t('setting.sidebarShapeSquare') }}</v-btn>
            </v-btn-toggle>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="surface-panel pa-3.5 flex flex-col gap-2.5">
            <span class="text-caption font-weight-bold sidebar-muted uppercase tracking-wider">
              {{ t('setting.sidebarIndicatorStyle') }}
            </span>
            <v-btn-toggle
              v-roving-tabindex
              v-model="indicatorStyleIndex"
              mandatory
              density="compact"
              variant="outlined"
              color="primary"
              :aria-label="t('setting.sidebarIndicatorStyle')"
            >
              <v-btn size="small" class="flex-1">{{ t('setting.sidebarIndicatorPill') }}</v-btn>
              <v-btn size="small" class="flex-1">{{ t('setting.sidebarIndicatorGlow') }}</v-btn>
              <v-btn size="small" class="flex-1">{{ t('setting.sidebarIndicatorBar') }}</v-btn>
              <v-btn size="small" class="flex-1">{{ t('setting.sidebarIndicatorNone') }}</v-btn>
            </v-btn-toggle>
          </div>

          <div class="surface-panel pa-3.5 flex flex-col gap-2.5">
            <span class="text-caption font-weight-bold sidebar-muted uppercase tracking-wider">
              {{ t('setting.sidebarHoverEffect') }}
            </span>
            <v-btn-toggle
              v-roving-tabindex
              v-model="hoverEffectIndex"
              mandatory
              density="compact"
              variant="outlined"
              color="primary"
              :aria-label="t('setting.sidebarHoverEffect')"
            >
              <v-btn size="small" class="flex-1">{{ t('setting.sidebarHoverNone') }}</v-btn>
              <v-btn size="small" class="flex-1">{{ t('setting.sidebarHoverScale') }}</v-btn>
              <v-btn size="small" class="flex-1">{{ t('setting.sidebarHoverLift') }}</v-btn>
            </v-btn-toggle>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div
            v-for="slider in layoutSliders"
            :key="slider.key"
            class="sidebar-control-row px-3.5 py-2.5 flex items-center justify-between gap-3"
          >
            <div class="text-body-2 font-weight-medium">
              {{ slider.label }}
            </div>
            <div class="w-36 shrink-0">
              <v-slider
                :model-value="slider.model.value"
                :min="slider.min"
                :max="slider.max"
                :step="slider.step"
                hide-details
                thumb-label
                color="primary"
                density="compact"
                @update:model-value="slider.model.value = $event"
              />
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div
            v-for="toggle in layoutToggles"
            :key="toggle.key"
            class="surface-card-row px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer select-none"
            role="switch"
            tabindex="0"
            :aria-checked="toggle.model.value"
            @click="toggle.model.value = !toggle.model.value"
            @keydown.enter.prevent="toggle.model.value = !toggle.model.value"
            @keydown.space.prevent="toggle.model.value = !toggle.model.value"
          >
            <div class="min-w-0">
              <div class="text-body-2 font-weight-medium">{{ toggle.title }}</div>
              <div class="text-caption sidebar-muted">{{ toggle.hint }}</div>
            </div>
            <v-switch
              :model-value="toggle.model.value"
              readonly
              color="primary"
              hide-details
              density="compact"
              class="shrink-0 pointer-events-none"
            />
          </div>
        </div>

        <template v-if="sidebarStyle === 'notch'">
          <v-divider />
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div class="sidebar-control-row px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div class="text-body-2 font-weight-medium">{{ t('setting.sidebarNotchStyle') }}</div>
              <v-btn-toggle
                v-roving-tabindex
                v-model="notchStyleIndex"
                mandatory
                density="compact"
                variant="outlined"
                color="primary"
                :aria-label="t('setting.sidebarNotchStyle')"
              >
                <v-btn size="small">{{ t('setting.sidebarNotchFloating') }}</v-btn>
                <v-btn size="small">{{ t('setting.sidebarNotchAttached') }}</v-btn>
              </v-btn-toggle>
            </div>

            <div class="sidebar-control-row px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div class="text-body-2 font-weight-medium">{{ t('setting.sidebarAlign') }}</div>
              <v-btn-toggle
                v-roving-tabindex
                v-model="sidebarAlignIndex"
                mandatory
                density="compact"
                variant="outlined"
                color="primary"
                :aria-label="t('setting.sidebarAlign')"
              >
                <v-btn size="small"><v-icon size="small">format_align_left</v-icon></v-btn>
                <v-btn size="small"><v-icon size="small">format_align_center</v-icon></v-btn>
                <v-btn size="small"><v-icon size="small">format_align_right</v-icon></v-btn>
              </v-btn-toggle>
            </div>

            <div
              v-for="toggle in notchToggles"
              :key="toggle.key"
              class="surface-card-row px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer select-none"
              role="switch"
              tabindex="0"
              :aria-checked="toggle.model.value"
              @click="toggle.model.value = !toggle.model.value"
              @keydown.enter.prevent="toggle.model.value = !toggle.model.value"
              @keydown.space.prevent="toggle.model.value = !toggle.model.value"
            >
              <div class="min-w-0">
                <div class="text-body-2 font-weight-medium">{{ toggle.title }}</div>
                <div class="text-caption sidebar-muted">{{ toggle.hint }}</div>
              </div>
              <v-switch
                :model-value="toggle.model.value"
                readonly
                color="primary"
                hide-details
                density="compact"
                class="shrink-0 pointer-events-none"
              />
            </div>

            <div
              v-for="slider in notchSliders"
              :key="slider.key"
              class="sidebar-control-row px-3.5 py-2.5 flex items-center justify-between gap-3"
            >
              <div class="text-body-2 font-weight-medium">
                {{ slider.label }}
              </div>
              <div class="w-36 shrink-0">
                <v-slider
                  :model-value="slider.model.value"
                  :min="slider.min"
                  :max="slider.max"
                  :step="slider.step"
                  hide-details
                  thumb-label
                  color="primary"
                  density="compact"
                  @update:model-value="slider.model.value = $event"
                />
              </div>
            </div>
          </div>
        </template>
      </div>

      <div v-else-if="activeTab === 'items'" class="flex flex-col gap-3">
        <div class="text-caption sidebar-muted px-0.5">
          {{ t('setting.sidebarDragHint') }}
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3 items-start">
          <div
            v-for="section in itemSections"
            :key="section.key"
            class="surface-panel pa-3 flex flex-col gap-2"
            @dragover.prevent
            @drop.prevent="onDropToSection(section.key)"
          >
            <div class="text-caption font-weight-bold sidebar-muted uppercase tracking-wider px-1">
              {{ section.title }}
            </div>

            <div
              v-if="section.items.length === 0"
              class="text-caption sidebar-muted px-1 py-2"
            >
              {{
                section.key === 'middle'
                  ? t('setting.sidebarSectionEmptyTools', { tab: t('setting.sidebarTabTools') })
                  : t('setting.sidebarSectionEmpty')
              }}
            </div>

            <div v-else class="flex flex-col gap-1.5">
              <div
                v-for="(id, idx) in section.items"
                :key="id"
                class="sidebar-control-row px-3 py-2 flex items-center justify-between gap-2"
                :class="{ 'drag-target': dragOverId === id }"
                @dragover.prevent="onItemDragOver(id)"
                @dragleave="onItemDragLeave(id)"
                @drop.stop.prevent="onItemDrop(id, section.key)"
              >
                <div
                  draggable="true"
                  class="flex items-center gap-2 min-w-0 flex-1 cursor-grab"
                  @dragstart="onItemDragStart(id, $event)"
                  @dragend="onItemDragEnd"
                >
                  <v-icon size="16" class="sidebar-muted shrink-0">drag_indicator</v-icon>
                  <v-icon size="18" :color="isItemVisible(id) ? 'primary' : undefined" class="shrink-0">
                    {{ catalog[id]?.icon }}
                  </v-icon>
                  <span
                    class="text-body-2 font-weight-medium truncate"
                    :class="{ 'sidebar-muted': !isItemVisible(id) }"
                  >
                    {{ catalog[id]?.label() }}
                  </span>
                  <v-chip
                    v-if="isItemLocked(id)"
                    size="x-small"
                    variant="tonal"
                    color="primary"
                    label
                    class="shrink-0"
                  >
                    <v-icon start size="12">lock</v-icon>
                    {{ t('setting.sidebarAlwaysVisible') }}
                  </v-chip>
                </div>

                <div class="flex items-center gap-0.5 shrink-0" @mousedown.stop>
                  <v-btn
                    icon="arrow_upward"
                    variant="text"
                    size="x-small"
                    :disabled="idx === 0"
                    :aria-label="t('setting.sidebarMoveUp')"
                    @click="moveItem(id, -1)"
                  />
                  <v-btn
                    icon="arrow_downward"
                    variant="text"
                    size="x-small"
                    :disabled="idx === section.items.length - 1"
                    :aria-label="t('setting.sidebarMoveDown')"
                    @click="moveItem(id, 1)"
                  />
                  <v-btn
                    icon="swap_horiz"
                    variant="text"
                    size="x-small"
                    :title="t('setting.sidebarSwapSection')"
                    :aria-label="t('setting.sidebarSwapSection')"
                    @click="swapItemSection(id)"
                  />
                  <v-btn
                    v-if="!catalog[id]?.isCore"
                    icon="close"
                    variant="text"
                    size="x-small"
                    color="error"
                    :title="t('shared.remove')"
                    :aria-label="t('shared.remove')"
                    @click="removeToolItem(id)"
                  />
                  <v-switch
                    :model-value="isItemVisible(id)"
                    :disabled="isItemLocked(id)"
                    color="primary"
                    density="compact"
                    hide-details
                    class="ml-1"
                    @update:model-value="toggleItemVisible(id)"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-else class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <div class="flex items-center gap-1.5 flex-wrap">
            <v-chip
              v-for="cat in toolCategories"
              :key="cat.key"
              size="small"
              :variant="toolCategory === cat.key ? 'flat' : 'tonal'"
              :color="toolCategory === cat.key ? 'primary' : undefined"
              class="cursor-pointer"
              @click="toolCategory = cat.key"
            >
              {{ cat.label }}
            </v-chip>
          </div>
          <v-text-field
            v-model="toolSearch"
            :placeholder="t('shared.search')"
            prepend-inner-icon="search"
            density="compact"
            variant="outlined"
            hide-details
            clearable
            class="max-w-56"
          />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          <div
            v-for="toolId in filteredTools"
            :key="toolId"
            class="surface-card-row px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer select-none"
            :class="{ 'tool-card--active': isItemVisible(toolId) }"
            role="button"
            tabindex="0"
            :aria-pressed="isItemVisible(toolId)"
            @click="toggleExtraTool(toolId)"
            @keydown.enter.prevent="toggleExtraTool(toolId)"
            @keydown.space.prevent="toggleExtraTool(toolId)"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <v-icon size="18" :color="isItemVisible(toolId) ? 'primary' : undefined">
                {{ catalog[toolId]?.icon }}
              </v-icon>
              <span class="text-body-2 font-weight-medium truncate">
                {{ catalog[toolId]?.label() }}
              </span>
            </div>
            <v-switch
              :model-value="isItemVisible(toolId)"
              color="primary"
              density="compact"
              hide-details
              readonly
              class="shrink-0 pointer-events-none"
            />
          </div>
        </div>
      </div>
    </div>
  </SettingCard>
</template>

<script setup lang="ts">
import SettingCard from '@/components/SettingCard.vue'
import {
  type SidebarItemCategory,
  useSidebarItemCatalog,
  useSidebarItemDragDrop,
} from '@/composables/sidebarItems'
import {
  EXTRA_SIDEBAR_TOOLS,
  SidebarAlign,
  SidebarHoverEffect,
  SidebarIconShape,
  SidebarIndicatorStyle,
  SidebarItemId,
  SidebarNotchStyle,
  SidebarPosition,
  SidebarSection,
  SidebarStyle,
  useInjectSidebarSettings,
} from '@/composables/sidebarSettings'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { computed, onBeforeUnmount, type Ref, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const POSITIONS: SidebarPosition[] = ['left', 'right', 'top', 'bottom']
const STYLES: SidebarStyle[] = ['classic', 'notch']
const ALIGNS: SidebarAlign[] = ['start', 'center', 'end']
const SHAPES: SidebarIconShape[] = ['rounded', 'circle', 'square']
const NOTCH_STYLES: SidebarNotchStyle[] = ['floating', 'attached']
const INDICATORS: SidebarIndicatorStyle[] = ['pill', 'glow', 'bar', 'none']
const HOVERS: SidebarHoverEffect[] = ['none', 'scale', 'lift']

const { t } = useI18n()
const activeTab = ref<'layout' | 'items' | 'tools'>('layout')
const toolSearch = ref('')
const toolCategory = ref<'all' | SidebarItemCategory>('all')
const exportCopied = ref(false)
const showImportPanel = ref(false)
const importText = ref('')
const importError = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null

const {
  position: sidebarPosition,
  style: sidebarStyle,
  align: sidebarAlign,
  scale: sidebarScale,
  autoHide: sidebarAutoHide,
  showOnlyPinned: sidebarShowOnlyPinned,
  iconShape: sidebarIconShape,
  iconSize: sidebarIconSize,
  itemGap: sidebarItemGap,
  cornerRadius: sidebarCornerRadius,
  lockLayout: sidebarLockLayout,
  indicatorStyle: sidebarIndicatorStyle,
  hoverEffect: sidebarHoverEffect,
  showBorder: sidebarShowBorder,
  compact: sidebarCompact,
  showDividers: sidebarShowDividers,
  showInstances: sidebarShowInstances,
  showAddInstanceButton: sidebarShowAddInstanceButton,
  notchMaxInstances: sidebarNotchMaxInstances,
  notchShowTrigger: sidebarNotchShowTrigger,
  notchStyle: sidebarNotchStyle,
  notchHideDelay: sidebarNotchHideDelay,
  notchFreePos,
  notchFreeOrientation,
  topItems,
  middleItems,
  bottomItems,
  isItemLocked,
  isItemVisible,
  toggleItemVisible,
  moveItem,
  reorderItem,
  swapItemSection,
  addToolItem,
  removeToolItem,
  exportSettings,
  importSettings,
  resetSidebarSettings,
} = useInjectSidebarSettings()

const { catalog } = useSidebarItemCatalog()

const {
  dragOverId,
  onItemDragStart,
  onItemDragOver,
  onItemDragLeave,
  onItemDrop,
  onDropToSection,
  onItemDragEnd,
} = useSidebarItemDragDrop(reorderItem)

const sidebarPositionIndex = computed({
  get: () => Math.max(0, POSITIONS.indexOf(sidebarPosition.value)),
  set: (v: number) => {
    sidebarPosition.value = POSITIONS[v] || 'left'
    notchFreePos.value = null
  },
})

const sidebarStyleIndex = computed({
  get: () => Math.max(0, STYLES.indexOf(sidebarStyle.value)),
  set: (v: number) => {
    sidebarStyle.value = STYLES[v] || 'classic'
  },
})

const sidebarAlignIndex = computed({
  get: () => Math.max(0, ALIGNS.indexOf(sidebarAlign.value)),
  set: (v: number) => {
    sidebarAlign.value = ALIGNS[v] || 'center'
  },
})

const iconShapeIndex = computed({
  get: () => Math.max(0, SHAPES.indexOf(sidebarIconShape.value)),
  set: (v: number) => {
    sidebarIconShape.value = SHAPES[v] || 'rounded'
  },
})

const notchStyleIndex = computed({
  get: () => Math.max(0, NOTCH_STYLES.indexOf(sidebarNotchStyle.value)),
  set: (v: number) => {
    sidebarNotchStyle.value = NOTCH_STYLES[v] || 'floating'
  },
})

const indicatorStyleIndex = computed({
  get: () => Math.max(0, INDICATORS.indexOf(sidebarIndicatorStyle.value)),
  set: (v: number) => {
    sidebarIndicatorStyle.value = INDICATORS[v] || 'pill'
  },
})

const hoverEffectIndex = computed({
  get: () => Math.max(0, HOVERS.indexOf(sidebarHoverEffect.value)),
  set: (v: number) => {
    sidebarHoverEffect.value = HOVERS[v] || 'scale'
  },
})

interface SliderEntry {
  key: string
  label: string
  model: Ref<number>
  min: number
  max: number
  step: number
}

interface ToggleEntry {
  key: string
  title: string
  hint: string
  model: Ref<boolean>
}

const layoutSliders = computed<SliderEntry[]>(() => [
  { key: 'iconSize', label: `${t('setting.sidebarIconSize')} (${sidebarIconSize.value}px)`, model: sidebarIconSize, min: 32, max: 56, step: 2 },
  { key: 'itemGap', label: `${t('setting.sidebarItemGap')} (${sidebarItemGap.value}px)`, model: sidebarItemGap, min: 0, max: 16, step: 1 },
])

const layoutToggles = computed<ToggleEntry[]>(() => {
  const rows: ToggleEntry[] = [
    { key: 'compact', title: t('setting.sidebarCompact'), hint: t('setting.sidebarCompactHint'), model: sidebarCompact },
    { key: 'border', title: t('setting.sidebarShowBorder'), hint: t('setting.sidebarShowBorderHint'), model: sidebarShowBorder },
    { key: 'dividers', title: t('setting.sidebarShowDividers'), hint: t('setting.sidebarShowDividersHint'), model: sidebarShowDividers },
    { key: 'instances', title: t('setting.sidebarShowInstances'), hint: t('setting.sidebarShowInstancesHint'), model: sidebarShowInstances },
  ]
  if (sidebarShowInstances.value) {
    rows.push(
      { key: 'pinned', title: t('setting.sidebarShowOnlyPinned'), hint: t('setting.sidebarShowOnlyPinnedHint'), model: sidebarShowOnlyPinned },
      { key: 'addInst', title: t('setting.sidebarShowAddInstance'), hint: t('setting.sidebarShowAddInstanceHint'), model: sidebarShowAddInstanceButton },
    )
  }
  return rows
})

const notchToggles = computed<ToggleEntry[]>(() => {
  const rows: ToggleEntry[] = [
    { key: 'autoHide', title: t('setting.sidebarAutoHide'), hint: t('setting.sidebarAutoHideShortcutHint'), model: sidebarAutoHide },
  ]
  if (sidebarAutoHide.value) {
    rows.push({ key: 'trigger', title: t('setting.sidebarNotchShowTrigger'), hint: t('setting.sidebarNotchShowTriggerHint'), model: sidebarNotchShowTrigger })
  }
  return rows
})

const notchSliders = computed<SliderEntry[]>(() => {
  const rows: SliderEntry[] = [
    { key: 'cornerRadius', label: `${t('setting.sidebarCornerRadius')} (${sidebarCornerRadius.value}px)`, model: sidebarCornerRadius, min: 0, max: 28, step: 2 },
    { key: 'scale', label: `${t('setting.sidebarScale')} (${sidebarScale.value}%)`, model: sidebarScale, min: 70, max: 130, step: 5 },
  ]
  if (sidebarAutoHide.value) {
    rows.push({ key: 'hideDelay', label: `${t('setting.sidebarNotchHideDelay')} (${(sidebarNotchHideDelay.value / 1000).toFixed(1)}s)`, model: sidebarNotchHideDelay, min: 400, max: 4000, step: 200 })
  }
  if (sidebarShowInstances.value) {
    rows.push({ key: 'maxInstances', label: `${t('setting.sidebarNotchMaxInstances')} (${sidebarNotchMaxInstances.value})`, model: sidebarNotchMaxInstances, min: 2, max: 12, step: 1 })
  }
  return rows
})

const itemSections = computed<Array<{ key: SidebarSection; title: string; items: SidebarItemId[] }>>(() => [
  { key: 'top', title: t('setting.sidebarSectionTop'), items: topItems.value },
  { key: 'middle', title: t('setting.sidebarTabTools'), items: middleItems.value },
  { key: 'bottom', title: t('setting.sidebarSectionBottom'), items: bottomItems.value },
])

const toolCategories = computed<Array<{ key: 'all' | SidebarItemCategory; label: string }>>(() => [
  { key: 'all', label: t('setting.sidebarCategoryAll') },
  { key: 'instance', label: t('setting.sidebarCategoryInstance') },
  { key: 'utility', label: t('setting.sidebarCategoryUtility') },
])

const filteredTools = computed(() => {
  const query = toolSearch.value.trim().toLowerCase()
  return EXTRA_SIDEBAR_TOOLS.filter((id) => {
    const meta = catalog[id]
    if (!meta) return false
    if (toolCategory.value !== 'all' && meta.category !== toolCategory.value) return false
    if (query && !meta.label().toLowerCase().includes(query)) return false
    return true
  })
})

function toggleExtraTool(toolId: SidebarItemId) {
  if (isItemVisible(toolId)) {
    removeToolItem(toolId)
    return
  }
  addToolItem(toolId, catalog[toolId]?.defaultSection || 'middle')
}

function onExportSettings() {
  const payload = exportSettings()
  navigator.clipboard?.writeText(payload).catch(() => {})
  exportCopied.value = true
  if (copiedTimer) clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => {
    exportCopied.value = false
    copiedTimer = null
  }, 1800)
}

function toggleImportPanel() {
  showImportPanel.value = !showImportPanel.value
  importError.value = false
}

function onApplyImport() {
  if (importSettings(importText.value)) {
    importError.value = false
    importText.value = ''
    showImportPanel.value = false
  } else {
    importError.value = true
  }
}

watch(sidebarStyle, (newStyle) => {
  if (newStyle === 'classic' && (sidebarPosition.value === 'top' || sidebarPosition.value === 'bottom')) {
    sidebarPosition.value = 'left'
  }
})

onBeforeUnmount(() => {
  if (copiedTimer) clearTimeout(copiedTimer)
})
</script>

<style scoped>
.sidebar-muted {
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.sidebar-settings-tabs {
  border-bottom: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
}

.sidebar-control-row {
  border-radius: var(--card-item-radius);
  background: var(--panel-bg);
  border: var(--card-row-border);
  transition: border-color 0.2s ease, background-color 0.15s ease;
}

.surface-card-row {
  background: var(--panel-bg);
}

.tool-card--active {
  border-color: rgba(var(--v-theme-primary), 0.45) !important;
  background-color: rgba(var(--v-theme-primary), 0.08) !important;
}

.drag-target {
  border-color: rgb(var(--v-theme-primary)) !important;
  background-color: rgba(var(--v-theme-primary), 0.1) !important;
}
</style>
