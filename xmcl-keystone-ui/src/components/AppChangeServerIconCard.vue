<script setup lang="ts">
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { useResizeObserver, useVModel } from '@vueuse/core'
import SettingCard from '@/components/SettingCard.vue'
import { BuiltinImages } from '@/constant'

const { t } = useI18n()
const props = defineProps<{
  icon: string
  color?: string
  /**
   * Icon shown when nothing is picked yet; packs bundle server-icon.png in
   * the instance folder and the launch chain preserves it, so the preview
   * mirrors that instead of jumping straight to the unknown-server glyph.
   */
  fallbackIcon?: string
}>()

const emit = defineEmits<{
  (event: 'update:icon', value: string): void
}>()

const iconModel = useVModel(props, 'icon', emit)

const dragOver = ref(false)

// The bundled fallback is probed through the image itself: a missing file
// makes v-img fire error and the preview falls back to the placeholder.
const fallbackFailed = ref(false)
watch(
  () => [props.icon, props.fallbackIcon],
  () => {
    fallbackFailed.value = false
  },
)
const previewSrc = computed(() =>
  props.icon ||
  (props.fallbackIcon && !fallbackFailed.value ? props.fallbackIcon : BuiltinImages.unknownServer),
)

// The preview is a square that spans exactly the picker + gap + icon url
// stack, so it is measured from the picker column rather than stretched via
// CSS (aspect-ratio on a stretched flex item resolved against content and
// lost the square). Below the md breakpoint the row stacks and the preview
// keeps the fixed 96px square.
const pickerColumn = ref<HTMLElement>()
const previewSize = ref(96)
useResizeObserver(pickerColumn, (entries) => {
  const height = Math.round(entries[0]?.contentRect?.height ?? 0)
  previewSize.value = window.innerWidth >= 960 && height > 0 ? height : 96
})

function pickIconFile() {
  windowController
    .showOpenDialog({
      title: t('server.iconPick'),
      // Raster formats only: the in-game server list decodes the icon through
      // Java ImageIO, which cannot read SVG.
      filters: [
        {
          name: t('server.iconPick'),
          extensions: ['png', 'jpg', 'jpeg', 'bmp', 'gif'],
        },
      ],
      properties: ['openFile'],
    })
    .then((result) => {
      if (result.canceled) return
      const filePath = result.filePaths[0]
      if (filePath) {
        iconModel.value = `http://launcher/media?path=${filePath}`
      }
    })
}

function onDrop(event: DragEvent) {
  dragOver.value = false
  const file = event.dataTransfer?.files?.[0]
  if (!file) return
  const path = (file as any).path as string | undefined
  if (path) {
    iconModel.value = `http://launcher/media?path=${path}`
  }
}
</script>

<template>
  <SettingCard
    :title="t('server.iconTitle')"
    :subtitle="t('server.iconHint')"
    icon="image"
    :color="color"
    class="change-icon-card transition-colors"
  >
    <template #header-action>
      <v-btn
        v-shared-tooltip="() => t('modified.reset')"
        :disabled=!iconModel
        icon
        variant="text"
        density="comfortable"
        @click="iconModel = ''"
      >
        <v-icon>restore</v-icon>
      </v-btn>
    </template>

    <div class="flex flex-col items-center gap-3 md:flex-row md:items-center">
      <div
        class="change-icon-card__preview flex-shrink-0"
        :class="{ 'change-icon-card__preview--empty': !iconModel && (!props.fallbackIcon || fallbackFailed) }"
        :style="{ width: previewSize + 'px', height: previewSize + 'px' }"
      >
        <!-- Unknown-server placeholder keeps the preview honest about what
             the in-game server list shows before an icon is picked. -->
        <v-img
          :src="previewSrc"
          :alt="t('server.iconTitle')"
          cover
          @load="fallbackFailed = false"
          @error="fallbackFailed = true"
        />
      </div>
      <div ref="pickerColumn" class="flex flex-col gap-3 flex-grow-1 min-w-0">
        <div
          class="change-icon-card__drop"
          :class="{ 'change-icon-card__drop--active': dragOver }"
          @dragover.prevent="dragOver = true"
          @dragleave.prevent="dragOver = false"
          @drop.prevent="onDrop"
          @click="pickIconFile"
        >
          <v-icon class="mb-1">upload_file</v-icon>
          <span class="text-caption">
            {{ t('server.iconPick') }}
          </span>
        </div>

        <v-text-field
          v-model="iconModel"
          :label="t('instance.iconUrl')"
          hide-details
          variant="outlined"
          density="compact"
          clearable
          prepend-inner-icon="link"
        />
      </div>
    </div>
  </SettingCard>
</template>

<style scoped>
/* Square on purpose: the inline style from previewSize keeps width and
   height equal at every breakpoint, so the artwork never squashes; the
   image covers inside the box. */
.change-icon-card__preview {
  position: relative;
  border-radius: 8px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: rgba(var(--v-theme-on-surface), 0.06);
}
.change-icon-card__preview :deep(.v-img) {
  position: absolute;
  inset: 0;
}
.change-icon-card__preview--empty {
  border: 1px dashed var(--color-border, rgba(var(--v-theme-on-surface), 0.24));
}
.change-icon-card__drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 16px;
  border: 1px dashed var(--color-border, rgba(var(--v-theme-on-surface), 0.24));
  border-radius: 8px;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
  user-select: none;
}
.change-icon-card__drop:hover {
  background-color: rgba(var(--v-theme-on-surface), 0.04);
}
.change-icon-card__drop--active {
  border-color: rgb(var(--v-theme-primary));
  background-color: rgba(var(--v-theme-primary), 0.08);
}
</style>
