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
            <v-icon color="primary" size="24">wb_sunny</v-icon>
          </div>
          <div>
            <h2 class="text-xl font-bold">{{ t('shaderPack.name', 2) }}</h2>
            <div class="text-xs text-white/60">
              <span v-if="shaderMod" class="text-primary font-semibold">
                {{ t('bigPicture.shaderEngineActive', { name: shaderMod.name }) }}
              </span>
              <span v-else class="text-warning">{{ t('bigPicture.shaderEngineRecommended') }}</span>
              · {{ t('bigPicture.installedCount', { count: shaderPacks.length }) }}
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

      <!-- Shaders List -->
      <div class="flex-1 overflow-y-auto py-3 custom-scrollbar flex flex-col gap-2">
        <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-2">
          {{ error.message || String(error) }}
        </v-alert>
        <v-alert v-if="!shaderMod" type="warning" variant="tonal" density="compact" class="mb-2">
          {{ t('bigPicture.shaderEngineRequiredHint') }}
        </v-alert>

        <div v-if="refreshing && shaderPacks.length === 0" class="flex justify-center py-12">
          <v-progress-circular indeterminate color="primary" />
        </div>

        <template v-else>
          <!-- Disabled / Internal Option -->
          <div
            class="bp-setting-row !py-3 !px-4"
            :class="{
              '!border-primary/60 !bg-primary/10': !selectedShader,
              'opacity-60 pointer-events-none': !shaderMod,
            }"
            :tabindex="shaderMod ? 0 : -1"
            role="radio"
            :aria-checked="!selectedShader"
            :aria-disabled="!shaderMod"
            data-gamepad-focusable
            @click="selectShader(undefined)"
            @keydown.enter.prevent="selectShader(undefined)"
            @keydown.space.prevent="selectShader(undefined)"
          >
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center">
                <v-icon size="20">block</v-icon>
              </div>
              <div>
                <div class="text-sm font-bold text-white">{{ t('shaderPack.off') }}</div>
                <div class="text-xs text-white/40">{{ t('bigPicture.shaderOffDesc') }}</div>
              </div>
            </div>
            <v-icon v-if="!selectedShader" color="primary">check_circle</v-icon>
          </div>

          <!-- Empty State -->
          <div
            v-if="shaderPacks.length === 0"
            class="flex flex-col items-center justify-center py-12 text-center text-white/50"
          >
            <v-icon size="48" class="mb-2">wb_twilight</v-icon>
            <div class="text-base font-semibold">{{ t('shaderPack.noPacks') }}</div>
            <div class="text-xs text-white/40 mb-4">{{ t('shaderPack.noPacksInstalled') }}</div>
            <v-btn
              color="primary"
              class="rounded-xl font-bold"
              data-gamepad-focusable
              @click="onBrowseMore"
            >
              {{ t('bigPicture.discover') }}
            </v-btn>
          </div>

          <!-- Installed Shaderpacks -->
          <div
            v-for="sp in shaderPacks"
            :key="sp.fileName"
            class="bp-setting-row !py-3 !px-4"
            :class="{
              '!border-primary/60 !bg-primary/10': selectedShader === sp.fileName,
              'opacity-60 pointer-events-none': !shaderMod,
            }"
            :tabindex="shaderMod ? 0 : -1"
            role="radio"
            :aria-checked="selectedShader === sp.fileName"
            :aria-disabled="!shaderMod"
            data-gamepad-focusable
            @click="selectShader(sp.fileName)"
            @keydown.enter.prevent="selectShader(sp.fileName)"
            @keydown.space.prevent="selectShader(sp.fileName)"
          >
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-lg bg-primary/15 flex items-center justify-center flex-shrink-0">
                <v-icon size="20" color="primary">auto_awesome</v-icon>
              </div>
              <div class="flex flex-col min-w-0">
                <div class="text-sm font-bold truncate text-white">
                  {{ sp.fileName }}
                </div>
                <div class="text-xs text-white/50 truncate">
                  {{ formatSize(sp.size) }}
                </div>
              </div>
            </div>

            <v-icon v-if="selectedShader === sp.fileName" color="primary">check_circle</v-icon>
          </div>
        </template>
      </div>

      <!-- Footer legend -->
      <div v-if="gamepadActive" class="pt-3 border-t border-[var(--color-border)] flex items-center justify-between text-xs text-white/60">
        <div class="flex items-center gap-2">
          <span class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
          <span>{{ t('gamepad.guide.confirm') }}</span>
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
import { kInstanceShaderPacks } from '@/composables/instanceShaderPack'
import { useGamepad } from '@/composables/gamepad'
import { injection } from '@/util/inject'
import { getExpectedSize } from '@/util/size'

withDefaults(defineProps<{
  modelValue?: boolean
}>(), {
  modelValue: false,
})

const emit = defineEmits<{
  (e: 'update:modelValue', val: boolean): void
  (e: 'browse-market'): void
}>()

const { t } = useI18n()
const shaderPacksContext = injection(kInstanceShaderPacks)
const shaderPacks = computed(() => shaderPacksContext?.shaderPacks?.value || [])
const shaderMod = computed(() => shaderPacksContext?.shaderMod?.value)
const selectedShader = computed(() => shaderPacksContext?.shaderPack?.value)
const refreshing = computed(() => shaderPacksContext?.refreshing?.value ?? false)
const error = computed(() => shaderPacksContext?.error?.value)

const gamepad = useGamepad()
const gamepadActive = gamepad.isActive
const buttonALabel = gamepad.buttonA
const buttonBLabel = gamepad.buttonB

function selectShader(fileName: string | undefined) {
  if (!shaderMod.value) return
  if (shaderPacksContext?.shaderPack) {
    shaderPacksContext.shaderPack.value = fileName
  }
}

function onBrowseMore() {
  emit('update:modelValue', false)
  emit('browse-market')
}

function formatSize(bytes: number) {
  if (!bytes || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  return getExpectedSize(bytes, 'B', 1)
}
</script>
