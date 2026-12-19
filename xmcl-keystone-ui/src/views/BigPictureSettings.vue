<template>
  <div class="bp-subpage bp-settings-page">
    <div class="bp-subpage-card">
      <div class="bp-subpage-header">
        <v-icon color="primary">tv</v-icon>
        <span>{{ t('bigPicture.title') }}</span>
      </div>

      <div class="flex flex-col gap-3">
        <!-- Launch by default -->
        <div
          class="bp-setting-row"
          tabindex="0"
          role="checkbox"
          :aria-checked="defaultLaunch"
          data-gamepad-focusable
          @click="defaultLaunch = !defaultLaunch"
          @keydown.enter.prevent="defaultLaunch = !defaultLaunch"
          @keydown.space.prevent="defaultLaunch = !defaultLaunch"
        >
          <div class="bp-setting-info">
            <div class="bp-setting-title">{{ t('bigPicture.launchByDefault') }}</div>
            <div class="bp-setting-desc">{{ t('bigPicture.launchByDefaultHint') }}</div>
          </div>
          <v-switch
            v-model="defaultLaunch"
            color="primary"
            hide-details
            density="comfortable"
            inset
            data-gamepad-skip
            tabindex="-1"
            @click.stop
          />
        </div>

        <!-- Auto on Gamepad -->
        <div
          class="bp-setting-row"
          tabindex="0"
          role="checkbox"
          :aria-checked="autoOnGamepad"
          data-gamepad-focusable
          @click="autoOnGamepad = !autoOnGamepad"
          @keydown.enter.prevent="autoOnGamepad = !autoOnGamepad"
          @keydown.space.prevent="autoOnGamepad = !autoOnGamepad"
        >
          <div class="bp-setting-info">
            <div class="bp-setting-title">{{ t('bigPicture.autoOnGamepad') }}</div>
            <div class="bp-setting-desc">{{ t('bigPicture.autoOnGamepadHint') }}</div>
          </div>
          <v-switch
            v-model="autoOnGamepad"
            color="primary"
            hide-details
            density="comfortable"
            inset
            data-gamepad-skip
            tabindex="-1"
            @click.stop
          />
        </div>

        <div
          class="bp-setting-row"
          tabindex="0"
          role="button"
          data-gamepad-focusable
          @click="onToggleFullscreen"
          @keydown.enter.prevent="onToggleFullscreen"
          @keydown.space.prevent="onToggleFullscreen"
        >
          <div class="bp-setting-info">
            <div class="bp-setting-title flex items-center gap-2">
              <v-icon size="small" color="primary">fullscreen</v-icon>
              {{ t('bigPicture.toggleFullscreen') }}
            </div>
            <div class="bp-setting-desc">{{ t('bigPicture.toggleFullscreenHint') }}</div>
          </div>
          <v-btn
            color="primary"
            variant="tonal"
            size="small"
            class="rounded-lg"
            data-gamepad-skip
            tabindex="-1"
            @click.stop="onToggleFullscreen"
          >
            {{ t('bigPicture.toggleFullscreen') }}
          </v-btn>
        </div>

        <div
          class="bp-setting-row"
          tabindex="0"
          role="button"
          data-gamepad-focusable
          @click="exitBigPicture"
          @keydown.enter.prevent="exitBigPicture"
          @keydown.space.prevent="exitBigPicture"
        >
          <div class="bp-setting-info">
            <div class="bp-setting-title flex items-center gap-2">
              <v-icon size="small" color="primary">desktop_windows</v-icon>
              {{ t('bigPicture.desktopMode') }}
            </div>
            <div class="bp-setting-desc">{{ t('bigPicture.exit') }}</div>
          </div>
          <v-btn
            color="primary"
            variant="tonal"
            size="small"
            class="rounded-lg"
            data-gamepad-skip
            tabindex="-1"
            @click.stop="exitBigPicture"
          >
            {{ t('bigPicture.exit') }}
          </v-btn>
        </div>
      </div>
    </div>

    <div class="bp-subpage-card">
      <div class="bp-subpage-header">
        <v-icon color="primary">speed</v-icon>
        <span>{{ t('bigPicture.displayAndPerformance') }}</span>
      </div>

      <div class="flex flex-col gap-3">
        <div
          class="bp-setting-row"
          tabindex="0"
          role="checkbox"
          :aria-checked="performanceMode"
          data-gamepad-focusable
          @click="onTogglePerformance"
          @keydown.enter.prevent="onTogglePerformance"
          @keydown.space.prevent="onTogglePerformance"
        >
          <div class="bp-setting-info">
            <div class="bp-setting-title">{{ t('bigPicture.performanceMode') }}</div>
            <div class="bp-setting-desc">{{ t('bigPicture.performanceModeHint') }}</div>
          </div>
          <v-switch
            v-model="performanceMode"
            color="primary"
            hide-details
            density="comfortable"
            inset
            data-gamepad-skip
            tabindex="-1"
            @click.stop
          />
        </div>

        <div class="bp-setting-row">
          <div class="bp-setting-info">
            <div class="bp-setting-title">{{ t('bigPicture.uiScale') }}</div>
            <div class="bp-setting-desc">{{ t('bigPicture.uiScaleHint') }}</div>
          </div>
          <div class="flex items-center gap-2">
            <button
              v-for="opt in scaleOptions"
              :key="opt.value"
              type="button"
              class="bp-folder-tab"
              :class="{ active: uiScale === opt.value }"
              data-gamepad-focusable
              @click="onSelectScale(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div class="bp-setting-row">
          <div class="bp-setting-info">
            <div class="bp-setting-title">{{ t('bigPicture.clockFormat') }}</div>
            <div class="bp-setting-desc">{{ t('bigPicture.clockFormatHint') }}</div>
          </div>
          <div class="flex items-center gap-2">
            <button
              v-for="opt in clockOptions"
              :key="opt.value"
              type="button"
              class="bp-folder-tab"
              :class="{ active: clockFormat === opt.value }"
              data-gamepad-focusable
              @click="onSelectClock(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div
          class="bp-setting-row"
          tabindex="0"
          role="checkbox"
          :aria-checked="soundEffects"
          data-gamepad-focusable
          @click="onToggleSounds"
          @keydown.enter.prevent="onToggleSounds"
          @keydown.space.prevent="onToggleSounds"
        >
          <div class="bp-setting-info">
            <div class="bp-setting-title">{{ t('bigPicture.soundEffects') }}</div>
            <div class="bp-setting-desc">{{ t('bigPicture.soundEffectsHint') }}</div>
          </div>
          <v-switch
            v-model="soundEffects"
            color="primary"
            hide-details
            density="comfortable"
            inset
            data-gamepad-skip
            tabindex="-1"
            @click.stop
          />
        </div>

        <div v-if="soundEffects" class="bp-setting-row">
          <div class="bp-setting-info">
            <div class="bp-setting-title">{{ t('bigPicture.soundVolume') }}</div>
            <div class="bp-setting-desc">{{ Math.round(soundVolume * 100) }}%</div>
          </div>
          <div class="w-48 flex items-center gap-2">
            <v-slider
              v-model="soundVolume"
              :min="0"
              :max="1"
              :step="0.05"
              color="primary"
              hide-details
              density="compact"
              @end="onVolumeEnd"
            />
          </div>
        </div>
      </div>
    </div>

    <div class="bp-subpage-card">
      <div class="bp-subpage-header">
        <v-icon color="primary">sports_esports</v-icon>
        <span>{{ t('gamepad.guideTitle') }}</span>
      </div>

      <div class="flex flex-col gap-3">
        <!-- Gamepad Enable -->
        <div
          class="bp-setting-row"
          tabindex="0"
          role="checkbox"
          :aria-checked="gamepadEnabled"
          data-gamepad-focusable
          @click="gamepadEnabled = !gamepadEnabled"
          @keydown.enter.prevent="gamepadEnabled = !gamepadEnabled"
          @keydown.space.prevent="gamepadEnabled = !gamepadEnabled"
        >
          <div class="bp-setting-info">
            <div class="bp-setting-title">{{ t('gamepad.enableSwitchLabel') }}</div>
            <div class="bp-setting-desc">
              {{
                gamepadConnected
                  ? gamepadName || t('gamepad.connected')
                  : t('bigPicture.noController')
              }}
            </div>
          </div>
          <v-switch
            v-model="gamepadEnabled"
            color="primary"
            hide-details
            density="comfortable"
            inset
            data-gamepad-skip
            tabindex="-1"
            @click.stop
          />
        </div>

        <!-- Steam Keyboard -->
        <div
          class="bp-setting-row"
          tabindex="0"
          role="checkbox"
          :aria-checked="autoOpenKeyboard"
          data-gamepad-focusable
          @click="autoOpenKeyboard = !autoOpenKeyboard"
          @keydown.enter.prevent="autoOpenKeyboard = !autoOpenKeyboard"
          @keydown.space.prevent="autoOpenKeyboard = !autoOpenKeyboard"
        >
          <div class="bp-setting-info">
            <div class="bp-setting-title">{{ t('gamepad.autoOpenKeyboardLabel') }}</div>
            <div class="bp-setting-desc">{{ t('gamepad.autoOpenKeyboardHint') }}</div>
          </div>
          <v-switch
            v-model="autoOpenKeyboard"
            color="primary"
            hide-details
            density="comfortable"
            inset
            data-gamepad-skip
            tabindex="-1"
            @click.stop
          />
        </div>

        <div
          v-if="connectedGamepads.length > 0"
          class="bp-setting-row"
          tabindex="0"
          role="button"
          data-gamepad-focusable
          @click="controllerPickerOpen = true"
          @keydown.enter.prevent="controllerPickerOpen = true"
          @keydown.space.prevent="controllerPickerOpen = true"
        >
          <div class="bp-setting-info">
            <div class="bp-setting-title flex items-center gap-2">
              <v-icon size="small" color="primary">swap_horiz</v-icon>
              {{ t('bigPicture.switchController') }}
            </div>
            <div class="bp-setting-desc">
              {{ gamepadName || t('gamepad.connected') }} ({{ connectedGamepads.length }})
            </div>
          </div>
          <v-btn
            color="primary"
            variant="tonal"
            size="small"
            class="rounded-lg"
            data-gamepad-skip
            tabindex="-1"
            @click.stop="controllerPickerOpen = true"
          >
            {{ t('bigPicture.switchController') }}
          </v-btn>
        </div>

        <!-- Vibration test -->
        <div
          class="bp-setting-row"
          tabindex="0"
          role="button"
          data-gamepad-focusable
          @click="onTestVibration"
          @keydown.enter.prevent="onTestVibration"
          @keydown.space.prevent="onTestVibration"
        >
          <div class="bp-setting-info">
            <div class="bp-setting-title flex items-center gap-2">
              <v-icon size="small" color="primary">vibration</v-icon>
              {{ t('bigPicture.testRumble') }}
            </div>
            <div class="bp-setting-desc">
              {{
                rumbleStatus === 'sent'
                  ? t('bigPicture.testRumbleSuccess')
                  : rumbleStatus === 'unavailable'
                    ? t('bigPicture.testRumbleUnavailable')
                    : t('bigPicture.testRumbleHint')
              }}
            </div>
          </div>
          <v-btn
            color="primary"
            variant="tonal"
            size="small"
            class="rounded-lg"
            data-gamepad-skip
            tabindex="-1"
            @click.stop="onTestVibration"
          >
            <v-icon start size="small">vibration</v-icon>
            {{ t('bigPicture.testRumble') }}
          </v-btn>
        </div>
      </div>
    </div>

    <BigPictureControllerPickerDialog
      v-if="controllerPickerOpen"
      v-model="controllerPickerOpen"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onUnmounted, ref } from 'vue'
import {
  useBigPicture,
  type BigPictureClockFormat,
  type BigPictureUiScale,
} from '@/composables/bigPicture'
import { useGamepad, vibrateGamepad } from '@/composables/gamepad'

const BigPictureControllerPickerDialog = defineAsyncComponent(
  () => import('./BigPictureControllerPickerDialog.vue'),
)

const { t } = useI18n()
const {
  defaultLaunch,
  autoOnGamepad,
  performanceMode,
  soundEffects,
  soundVolume,
  uiScale,
  clockFormat,
  playSound,
  toggleFullscreen,
  exitBigPicture,
} = useBigPicture()

const scaleOptions = computed<Array<{ value: BigPictureUiScale; label: string }>>(() => [
  { value: 'compact', label: t('bigPicture.scaleCompact') },
  { value: 'normal', label: t('bigPicture.scaleNormal') },
  { value: 'large', label: t('bigPicture.scaleLarge') },
])

const clockOptions = computed<Array<{ value: BigPictureClockFormat; label: string }>>(() => [
  { value: 'auto', label: t('bigPicture.clockAuto') },
  { value: '12h', label: '12h' },
  { value: '24h', label: '24h' },
])

function onToggleFullscreen() {
  toggleFullscreen()
  playSound('confirm')
}

function onTogglePerformance() {
  performanceMode.value = !performanceMode.value
  playSound('confirm')
}

function onSelectScale(val: BigPictureUiScale) {
  uiScale.value = val
  playSound('tab')
}

function onSelectClock(val: BigPictureClockFormat) {
  clockFormat.value = val
  playSound('tab')
}

function onToggleSounds() {
  soundEffects.value = !soundEffects.value
  if (soundEffects.value) {
    if (soundVolume.value <= 0) soundVolume.value = 0.25
    playSound('confirm')
  }
}

function onVolumeEnd() {
  if (soundVolume.value <= 0) {
    soundEffects.value = false
  } else {
    playSound('confirm')
  }
}

const gamepad = useGamepad()
const gamepadEnabled = gamepad.enabled
const gamepadConnected = gamepad.connected
const gamepadName = gamepad.name
const connectedGamepads = gamepad.connectedGamepads
const autoOpenKeyboard = gamepad.autoOpenKeyboard
const controllerPickerOpen = ref(false)

const rumbleStatus = ref<'idle' | 'sent' | 'unavailable'>('idle')
let rumbleTimer: ReturnType<typeof setTimeout> | null = null

async function onTestVibration() {
  const ok = await vibrateGamepad({
    duration: 300,
    strongMagnitude: 0.8,
    weakMagnitude: 0.6,
    gamepadIndex: gamepad.activeIndex.value,
  })
  rumbleStatus.value = ok ? 'sent' : 'unavailable'
  if (rumbleTimer) clearTimeout(rumbleTimer)
  rumbleTimer = setTimeout(() => {
    rumbleStatus.value = 'idle'
  }, 3000)
}

onUnmounted(() => {
  if (rumbleTimer) clearTimeout(rumbleTimer)
})
</script>
