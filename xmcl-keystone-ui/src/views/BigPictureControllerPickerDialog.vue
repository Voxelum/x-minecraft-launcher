<template>
  <v-dialog
    :model-value="modelValue"
    max-width="580"
    content-class="elevation-0"
    transition="dialog-transition"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="bp-subpage-card !m-0 !p-6 flex flex-col gap-4">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-3">
          <div class="w-11 h-11 rounded-2xl bg-primary/20 flex items-center justify-center">
            <v-icon size="24" color="primary">sports_esports</v-icon>
          </div>
          <div>
            <h2 class="text-xl font-black text-white">
              {{ t('bigPicture.selectControllerTitle') }}
            </h2>
            <div class="text-xs text-white/60">
              {{ t('bigPicture.selectControllerHint', { count: connectedGamepads.length }) }}
            </div>
          </div>
        </div>

        <button
          type="button"
          class="w-10 h-10 rounded-full border-0 bg-white/5 hover:bg-white/15 flex items-center justify-center transition-colors text-white/70"
          :aria-label="t('shared.close')"
          data-gamepad-focusable
          @click="$emit('update:modelValue', false)"
        >
          <span v-if="gamepadActive" class="bp-glyph bp-glyph--b !mr-0">{{ buttonBLabel }}</span>
          <v-icon v-else size="20">close</v-icon>
        </button>
      </div>

      <div
        v-if="connectedGamepads.length === 0"
        class="py-8 text-center text-sm text-white/60"
      >
        {{ t('bigPicture.noController') }}
      </div>

      <div v-else class="flex flex-col gap-2.5 max-h-[55vh] overflow-y-auto custom-scrollbar">
        <div
          v-for="pad in connectedGamepads"
          :key="pad.index"
          class="bp-setting-row !py-3 !px-4"
          :class="pad.active ? '!border-primary/60 !bg-primary/15' : ''"
          tabindex="0"
          role="radio"
          :aria-checked="pad.active"
          data-gamepad-focusable
          @click="onSelect(pad.index)"
          @keydown.enter.self.prevent="onSelect(pad.index)"
          @keydown.space.self.prevent="onSelect(pad.index)"
        >
          <div class="flex items-center gap-3 min-w-0 flex-1">
            <div
              class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              :class="pad.active ? 'bg-primary/25 text-primary' : 'bg-white/10 text-white/80'"
            >
              <v-icon size="22">sports_esports</v-icon>
            </div>
            <div class="min-w-0 flex-1">
              <div class="text-sm font-bold text-white truncate">
                {{ pad.name || `${t('bigPicture.controllerSlot', { index: pad.index + 1 })}` }}
              </div>
              <div class="text-xs text-white/50 flex items-center gap-2">
                <span>{{ t('bigPicture.controllerSlot', { index: pad.index + 1 }) }}</span>
                <span>•</span>
                <span class="uppercase">{{ pad.type }}</span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0" @click.stop>
            <v-btn
              variant="tonal"
              size="small"
              icon="vibration"
              class="rounded-lg"
              :title="t('bigPicture.testRumble')"
              data-gamepad-focusable
              @click="onPingPad(pad.index)"
            />
            <v-icon v-if="pad.active" color="primary" size="22">check_circle</v-icon>
          </div>
        </div>
      </div>
    </div>
  </v-dialog>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useGamepad, vibrateGamepad } from '@/composables/gamepad'
import { useBigPicture } from '@/composables/bigPicture'

withDefaults(
  defineProps<{
    modelValue?: boolean
  }>(),
  {
    modelValue: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', val: boolean): void
}>()

const { t } = useI18n()
const { playSound } = useBigPicture()
const gamepad = useGamepad()
const connectedGamepads = gamepad.connectedGamepads
const gamepadActive = gamepad.isActive
const buttonBLabel = gamepad.buttonB

function onSelect(index: number) {
  if (!gamepad.selectGamepad(index)) return
  playSound('confirm')
  void vibrateGamepad({
    duration: 180,
    strongMagnitude: 0.6,
    weakMagnitude: 0.4,
    gamepadIndex: index,
  })
  emit('update:modelValue', false)
}

function onPingPad(index: number) {
  playSound('navigate')
  void vibrateGamepad({
    duration: 240,
    strongMagnitude: 0.75,
    weakMagnitude: 0.5,
    gamepadIndex: index,
  })
}
</script>
