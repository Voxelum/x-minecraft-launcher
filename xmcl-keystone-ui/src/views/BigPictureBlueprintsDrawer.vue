<template>
  <v-dialog
    :model-value="modelValue"
    max-width="850"
    content-class="elevation-0"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="bp-subpage-card !m-0 !p-6 max-h-[85vh] flex flex-col overflow-hidden">
      <!-- Header -->
      <div class="flex items-center justify-between pb-4 border-b border-[var(--color-border)]">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
            <v-icon color="primary" size="24">view_in_ar</v-icon>
          </div>
          <div>
            <h2 class="text-xl font-bold">{{ t('blueprint.name', 2) }}</h2>
            <div class="text-xs text-white/60">
              {{ t('bigPicture.blueprintsCount', { count: blueprintsList.length }) }}
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <v-btn
            icon="close"
            variant="text"
            size="small"
            :aria-label="t('shared.close')"
            data-gamepad-focusable
            @click="$emit('update:modelValue', false)"
          />
        </div>
      </div>

      <!-- Blueprints List -->
      <div class="flex-1 overflow-y-auto py-3 custom-scrollbar flex flex-col gap-3">
        <v-alert v-if="error" type="error" variant="tonal" density="compact">
          {{ error.message || String(error) }}
        </v-alert>
        <div v-else-if="isValidating && blueprintsList.length === 0" class="flex justify-center py-12">
          <v-progress-circular indeterminate color="primary" />
        </div>
        <!-- Empty State -->
        <div
          v-else-if="blueprintsList.length === 0"
          class="flex flex-col items-center justify-center py-12 text-center text-white/50"
        >
          <v-icon size="48" class="mb-2">layers_clear</v-icon>
          <div class="text-base font-semibold">{{ t('blueprint.empty') }}</div>
        </div>

        <!-- Blueprint Cards (click reveals file in explorer) -->
        <button
          v-for="bp in blueprintsList"
          :key="bp.path"
          type="button"
          class="bp-setting-row !py-3 !px-4 hover:border-primary/50 transition-colors w-full text-left"
          data-gamepad-focusable
          @click="showBlueprintInFolder(bp.path)"
        >
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-12 h-12 rounded-lg bg-primary/15 flex items-center justify-center flex-shrink-0 border border-primary/20">
              <v-icon size="24" color="primary">architecture</v-icon>
            </div>

            <div class="flex flex-col min-w-0">
              <div class="text-sm font-bold truncate text-white">
                {{ bp.fileName }}
              </div>
              <div class="text-xs text-white/50 truncate flex items-center gap-2">
                <span v-if="bp.format" class="uppercase text-primary/80 font-semibold">{{ bp.format }}</span>
                <span v-if="bp.dimensions">· {{ bp.dimensions.x }}×{{ bp.dimensions.y }}×{{ bp.dimensions.z }}</span>
                <span v-if="bp.blockCount">· {{ t('bigPicture.blocksCount', { count: bp.blockCount }) }}</span>
                <span v-if="bp.author">· {{ t('bigPicture.byAuthor', { author: bp.author }) }}</span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <span class="text-xs text-white/40">{{ formatSize(bp.size) }}</span>
            <v-icon size="16" class="text-white/40">folder_open</v-icon>
          </div>
        </button>
      </div>

      <!-- Footer legend -->
      <div v-if="gamepadActive" class="pt-3 border-t border-[var(--color-border)] flex items-center justify-between text-xs text-white/60">
        <div class="flex items-center gap-2">
          <span class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
          <span>{{ t('bigPicture.openFolder') }}</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="bp-glyph bp-glyph--b">{{ buttonBLabel }}</span>
          <span>{{ t('shared.back') }}</span>
        </div>
      </div>
    </div>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { kInstanceBlueprints } from '@/composables/instanceBlueprints'
import { useGamepad } from '@/composables/gamepad'
import { useService } from '@/composables/service'
import { BaseServiceKey } from '@xmcl/runtime-api'
import { injection } from '@/util/inject'
import { getExpectedSize } from '@/util/size'

withDefaults(defineProps<{
  modelValue?: boolean
}>(), {
  modelValue: false,
})

defineEmits<{
  (e: 'update:modelValue', val: boolean): void
}>()

const { t } = useI18n()
const { showItemInDirectory } = useService(BaseServiceKey)
const blueprintsContext = injection(kInstanceBlueprints)
const blueprintsList = computed(() => blueprintsContext?.blueprints?.value || [])
const isValidating = computed(() => blueprintsContext?.isValidating?.value ?? false)
const error = computed(() => blueprintsContext?.error?.value)

const gamepad = useGamepad()
const gamepadActive = gamepad.isActive
const buttonALabel = gamepad.buttonA
const buttonBLabel = gamepad.buttonB

function showBlueprintInFolder(filePath: string) {
  if (filePath) {
    showItemInDirectory(filePath)
  }
}

function formatSize(bytes: number) {
  if (!bytes || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  return getExpectedSize(bytes, 'B', 1)
}
</script>
