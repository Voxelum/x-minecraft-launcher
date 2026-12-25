<template>
  <div
    ref="headerRef"
    class="market-list-header flex gap-1 items-center px-4 py-2 min-w-0"
  >
    <div class="market-list-header__count text-medium-emphasis">
      <span class="market-list-header__count-main">{{ label }}</span>
      <span
        v-if="total !== undefined && total > 0"
        class="market-list-header__count-total"
      >
        / {{ t('items.total', { total }) }}
      </span>
    </div>
    <slot
      name="badges"
      :compact="isCompactBadges"
      :narrow="isNarrowActions"
      :width="headerWidth"
    />
    <v-spacer />
    <div class="flex items-center gap-1 flex-shrink-0">
      <slot
        :compact="isCompactBadges"
        :narrow="isNarrowActions"
        :width="headerWidth"
      />
      <v-btn
        v-shared-tooltip="() => dense ? t('mod.comfortableView') : t('mod.denseView')"
        icon
        variant="text"
        density="comfortable"
        @click="dense = !dense"
      >
        <v-icon> {{ dense ? 'reorder' : 'list' }} </v-icon>
      </v-btn>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { vSharedTooltip } from '@/directives/sharedTooltip'

const props = withDefaults(defineProps<{
  /**
   * Already-formatted label (typically includes the count, e.g. "12 Mods").
   */
  label: string
  /**
   * Optional total count to render as " / N total" — for remote search results.
   */
  total?: number
  /**
   * Container width (px) below which badges should collapse into a compact indicator.
   */
  compactBadgesWidth?: number
  /**
   * Container width (px) below which secondary action buttons should collapse into a menu.
   */
  narrowActionsWidth?: number
}>(), {
  compactBadgesWidth: 460,
  narrowActionsWidth: 340,
})

const dense = defineModel<boolean>('dense', { required: true })

const headerRef = ref<HTMLElement | null>(null)
const { width: headerWidth } = useElementSize(headerRef)

const isCompactBadges = computed(() => headerWidth.value > 0 && headerWidth.value < props.compactBadgesWidth)
const isNarrowActions = computed(() => headerWidth.value > 0 && headerWidth.value < props.narrowActionsWidth)

const { t } = useI18n()
</script>

<style scoped>
.market-list-header__count {
  min-width: 0;
  flex-shrink: 1;
  display: inline-block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.875rem;
}
.market-list-header__count-main {
  display: inline-block;
  vertical-align: middle;
}
.market-list-header__count-total {
  margin-left: 4px;
  display: inline-block;
  vertical-align: middle;
}
</style>
