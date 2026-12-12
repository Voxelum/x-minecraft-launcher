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

        <!-- Switch to Desktop Mode -->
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
  </div>
</template>

<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { useBigPicture } from '@/composables/bigPicture'
import { useGamepad, vibrateGamepad } from '@/composables/gamepad'

const { t } = useI18n()
const { defaultLaunch, autoOnGamepad, exitBigPicture } = useBigPicture()
const gamepad = useGamepad()

const gamepadEnabled = gamepad.enabled
const gamepadConnected = gamepad.connected
const gamepadName = gamepad.name
const autoOpenKeyboard = gamepad.autoOpenKeyboard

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
