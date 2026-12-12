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
            <v-icon color="primary" size="24">map</v-icon>
          </div>
          <div>
            <h2 class="text-xl font-bold">{{ t('save.name', 2) }}</h2>
            <div class="text-xs text-white/60">
              {{ t('bigPicture.worldsCount', { count: saves.length }) }}
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <v-btn
            color="primary"
            variant="tonal"
            prepend-icon="shopping_bag"
            class="rounded-xl font-semibold"
            data-gamepad-focusable
            @click="onBrowseMore"
          >
            {{ t('bigPicture.discover') }}
          </v-btn>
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

      <!-- Saves List -->
      <div class="flex-1 overflow-y-auto py-3 custom-scrollbar flex flex-col gap-3">
        <!-- Error / Loading / Empty State -->
        <v-alert v-if="error" type="error" variant="tonal">
          {{ error.message || String(error) }}
        </v-alert>
        <div v-else-if="isValidating && saves.length === 0" class="flex justify-center py-12">
          <v-progress-circular indeterminate color="primary" />
        </div>
        <div
          v-else-if="saves.length === 0"
          class="flex flex-col items-center justify-center py-12 text-center text-white/50"
        >
          <v-icon size="48" class="mb-2">public_off</v-icon>
          <div class="text-base font-semibold">{{ t('save.empty') }}</div>
          <div class="text-xs text-white/40 mb-4">{{ t('bigPicture.noWorldsHint') }}</div>
          <v-btn
            color="primary"
            class="rounded-xl font-bold"
            data-gamepad-focusable
            @click="onBrowseMore"
          >
            {{ t('bigPicture.discover') }}
          </v-btn>
        </div>

        <!-- World Cards (single native button per row, no nested interactive button) -->
        <button
          v-for="world in saves"
          :key="world.path"
          type="button"
          class="bp-setting-row !py-3 !px-4 hover:border-primary/50 transition-colors w-full text-left"
          :disabled="launchingWorld"
          data-gamepad-focusable
          @click="playWorld(world)"
        >
          <div class="flex items-center gap-3 min-w-0">
            <img
              v-if="world.icon"
              :src="world.icon"
              class="w-12 h-12 rounded-lg object-cover bg-black/40 flex-shrink-0 border border-[var(--color-border)]"
              alt=""
            >
            <div v-else class="w-12 h-12 rounded-lg bg-primary/20 flex items-center justify-center flex-shrink-0">
              <v-icon size="24" color="primary">terrain</v-icon>
            </div>

            <div class="flex flex-col min-w-0">
              <div class="text-sm font-bold truncate text-white">
                {{ world.levelName || world.name || world.path }}
              </div>
              <div class="text-xs text-white/50 truncate flex items-center gap-2">
                <span v-if="getWorldModeLabel(world.mode)">{{ getWorldModeLabel(world.mode) }}</span>
                <span v-if="getWorldModeLabel(world.mode) && world.lastPlayed">•</span>
                <span v-if="world.lastPlayed">{{ formatDate(world.lastPlayed) }}</span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <span class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary/20 text-primary text-xs font-bold">
              <v-icon size="16">play_arrow</v-icon>
              {{ t('bigPicture.play') }}
            </span>
          </div>
        </button>
      </div>

      <!-- Footer legend -->
      <div v-if="gamepadActive" class="pt-3 border-t border-[var(--color-border)] flex items-center justify-between text-xs text-white/60">
        <div class="flex items-center gap-2">
          <span class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
          <span>{{ t('bigPicture.play') }}</span>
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
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { kInstanceSave, type InstanceSaveFile } from '@/composables/instanceSave'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { useGamepad } from '@/composables/gamepad'
import { useNotifier } from '@/composables/notifier'
import { injection } from '@/util/inject'
import { getLocalDateString } from '@/util/date'

const props = withDefaults(defineProps<{
  modelValue?: boolean
}>(), {
  modelValue: false,
})

const emit = defineEmits<{
  (e: 'update:modelValue', val: boolean): void
  (e: 'browse-market'): void
}>()

const { t } = useI18n()
const { notify } = useNotifier()
const { saves, isValidating, error, revalidate } = injection(kInstanceSave)
const { launch } = injection(kInstanceLaunch)
watch(() => props.modelValue, async (open) => {
  if (open) await revalidate()
}, { immediate: true })

const gamepad = useGamepad()
const gamepadActive = gamepad.isActive ?? gamepad.connected
const buttonALabel = gamepad.buttonA
const buttonBLabel = gamepad.buttonB

const launchingWorld = ref(false)
async function playWorld(world: InstanceSaveFile) {
  if (launchingWorld.value) return
  launchingWorld.value = true
  try {
    emit('update:modelValue', false)
    await launch('client', { world: world.name })
  } catch (e: any) {
    notify({
      level: 'error',
      title: t('bigPicture.launchWorldFailed'),
      body: e?.message || String(e),
    })
  } finally {
    launchingWorld.value = false
  }
}

function onBrowseMore() {
  emit('update:modelValue', false)
  emit('browse-market')
}

function getWorldModeLabel(mode: unknown) {
  switch (mode) {
    case 0:
      return t('gameType.survival')
    case 1:
      return t('gameType.creative')
    case 2:
      return t('gameType.adventure')
    case 3:
      return t('gameType.spectator')
    default:
      return ''
  }
}

function formatDate(timestamp: number) {
  if (!timestamp) return ''
  return getLocalDateString(timestamp, { dateStyle: 'short' })
}
</script>
