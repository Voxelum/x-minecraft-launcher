<template>
  <!-- Left: key hints card (floats in from the left) -->
  <Transition name="gp-qm-left">
    <div v-if="visible" class="gp-qm-card gp-qm-card--left" data-testid="gamepad-hints-card">
      <div class="gp-qm-card__title">
        <v-icon size="18" class="mr-2" color="primary">sports_esports</v-icon>
        {{ t('gamepad.guideTitle') }}
      </div>
      <div class="gp-guide" data-testid="gamepad-key-guide">
        <div v-for="item in keyGuide" :key="item.action" class="gp-guide__row">
          <span class="gp-guide__keys">
            <span v-for="k in item.keys" :key="k" class="gp-btn__key">{{ k }}</span>
          </span>
          <span class="gp-guide__label">{{ item.action }}</span>
        </div>
      </div>
    </div>
  </Transition>

  <!-- Right: enable/disable switcher (floats in from the right) -->
  <Transition name="gp-qm-right">
    <div v-if="visible" class="gp-qm-card gp-qm-card--right" data-testid="gamepad-toggle-card">
      <div class="gp-qm-card__title">
        <v-icon size="18" class="mr-2">sports_esports</v-icon>
        {{ gamepadName || t('gamepad.connected') }}
      </div>

      <!-- Immediate Enable/Disable Gamepad Controls -->
      <div
        class="gp-qm-switch cursor-pointer mb-2"
        :class="{ 'gp-qm-switch--focused': zone === 'switch' && switchIndex === 0 }"
        @click="setEnabled(!enabled)"
      >
        <div class="gp-qm-switch__text">
          <div class="gp-qm-switch__label">{{ t('gamepad.enableSwitchLabel') }}</div>
        </div>
        <v-switch
          :model-value="enabled"
          color="primary"
          hide-details
          density="comfortable"
          inset
          @click.stop="setEnabled(!enabled)"
        />
      </div>

      <div
        class="gp-qm-switch cursor-pointer mb-2"
        :class="{ 'gp-qm-switch--focused': zone === 'switch' && switchIndex === 1 }"
        @click="autoEnable = !autoEnable"
      >
        <div class="gp-qm-switch__text">
          <div class="gp-qm-switch__label">{{ t('gamepad.autoEnableLabel') }}</div>
        </div>
        <v-switch
          v-model="autoEnable"
          color="primary"
          hide-details
          density="comfortable"
          inset
          @click.stop
        />
      </div>

      <div
        class="gp-qm-switch cursor-pointer mb-2"
        :class="{ 'gp-qm-switch--focused': zone === 'switch' && switchIndex === 2 }"
        @click="autoOpenKeyboard = !autoOpenKeyboard"
      >
        <div class="gp-qm-switch__text">
          <div class="gp-qm-switch__label">{{ t('gamepad.autoOpenKeyboardLabel') }}</div>
        </div>
        <v-switch
          v-model="autoOpenKeyboard"
          color="primary"
          hide-details
          density="comfortable"
          inset
          @click.stop
        />
      </div>

      <div
        class="gp-qm-switch cursor-pointer mb-2"
        :class="{ 'gp-qm-switch--focused': zone === 'switch' && switchIndex === 3 }"
        @click="focusTooltips = !focusTooltips"
      >
        <div class="gp-qm-switch__text">
          <div class="gp-qm-switch__label">{{ t('gamepad.focusTooltipsLabel') }}</div>
        </div>
        <v-switch
          v-model="focusTooltips"
          color="primary"
          hide-details
          density="comfortable"
          inset
          @click.stop
        />
      </div>

      <div
        class="gp-qm-switch cursor-pointer"
        :class="{ 'gp-qm-switch--focused': zone === 'switch' && switchIndex === 4 }"
        @click="disableModPrompt = !disableModPrompt"
      >
        <div class="gp-qm-switch__text">
          <div class="gp-qm-switch__label">{{ t('gamepad.disableModPromptLabel') }}</div>
        </div>
        <v-switch
          v-model="disableModPrompt"
          color="primary"
          hide-details
          density="comfortable"
          inset
          @click.stop
        />
      </div>

      <button
        type="button"
        class="gp-qm-switch cursor-pointer mt-2 w-full text-left"
        :class="{ 'gp-qm-switch--focused': zone === 'switch' && switchIndex === 5 }"
        @click="onEnterBigPicture"
      >
        <div class="gp-qm-switch__text">
          <div class="gp-qm-switch__label flex items-center gap-1">
            <v-icon size="16" color="primary" class="mr-1">tv</v-icon>
            {{ t('bigPicture.enter') }}
          </div>
        </div>
        <v-icon size="18" color="primary">chevron_right</v-icon>
      </button>

      <div v-if="!enabled" class="gp-qm-hints">
        <span class="gp-qm-hint">
          <span class="gp-btn__key">{{ buttonALabel }}</span>
          {{ t('gamepad.toggle') }}
        </span>
        <span class="gp-qm-hint">
          <span class="gp-btn__key">{{ buttonBLabel }}</span>
          {{ t('shared.back') }}
        </span>
      </div>
    </div>
  </Transition>
</template>

<script lang="ts" setup>
import { computed, ref, watch, nextTick, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMediaQuery } from '@vueuse/core'
import { useNotifier } from '@/composables/notifier'
import { useCommandPaletteVisible } from '@/composables/commandPalette'
import { useGamepad } from '@/composables/gamepad'
import { useBigPicture } from '@/composables/bigPicture'
import './gamepad.css'

const { t } = useI18n()
const { notify } = useNotifier()
const { enterBigPicture } = useBigPicture()

function onEnterBigPicture() {
  close()
  enterBigPicture()
}

const gamepad = useGamepad()
const enabled = gamepad.enabled
const autoEnable = gamepad.autoEnable
const autoOpenKeyboard = gamepad.autoOpenKeyboard
const focusTooltips = gamepad.focusTooltips
const disableModPrompt = gamepad.disableModPrompt
const gamepadName = gamepad.name
const buttonALabel = gamepad.buttonA
const buttonBLabel = gamepad.buttonB
const labels = gamepad.labels

const wideEnoughForSideCards = useMediaQuery('(min-width: 1025px)')

// The cards flank the command palette: shown while it's open and a controller
// is connected (they slide in from the left / right around the centred palette).
const paletteShown = useCommandPaletteVisible()
const visible = computed(() => paletteShown.value && gamepad.connected.value)

// Legend teaching the button mapping.
const keyGuide = computed(() => [
  { keys: [buttonALabel.value], action: t('gamepad.guide.confirm') },
  { keys: [buttonBLabel.value], action: t('shared.back') },
  { keys: [labels.value.backspace], action: t('gamepad.guide.launch') },
  { keys: [labels.value.keyboard], action: t('gamepad.guide.instanceSettings') },
  { keys: [t('bigPicture.dpad')], action: t('gamepad.guide.navigate') },
  { keys: [labels.value.bumpers], action: t('gamepad.guide.tabs') },
  { keys: [labels.value.triggers], action: t('gamepad.guide.sections') },
  { keys: [labels.value.menu], action: t('shared.search') },
  { keys: [labels.value.back], action: t('task.manager') },
])

function setEnabled(value: boolean) {
  gamepad.setEnabled(value)
  notify({
    title: value ? t('gamepad.detectedTitle') : t('gamepad.guideTitle'),
    body: value
      ? t('gamepad.enabledNotify', { btnA: buttonALabel.value, btnB: buttonBLabel.value })
      : t('gamepad.disabledNotify'),
    level: value ? 'success' : 'info',
  })
}

function close() {
  paletteShown.value = false
  // Don't keep auto-opening the onboarding cards once dismissed while disabled.
  if (!enabled.value) gamepad.dismissPrompt()
}

type Zone = 'list' | 'switch'
const zone = ref<Zone>('list')
const switchIndex = ref<number>(0)
const SWITCH_COUNT = 6

const paletteInput = () =>
  document.querySelector<HTMLElement>(
    '[data-testid="command-palette-input"] textarea:not([aria-hidden="true"]), .omni-input textarea:not([aria-hidden="true"])',
  )

function updateSwitchFocus() {
  nextTick(() => {
    const switches = Array.from(
      document.querySelectorAll<HTMLElement>('.gp-qm-card--right .gp-qm-switch'),
    )
    const target = switches[switchIndex.value]
    if (target) {
      target.scrollIntoView({ block: 'nearest' })
      const input = target.querySelector<HTMLElement>('input')
      if (input) input.focus({ preventScroll: true })
      else target.focus({ preventScroll: true })
    }
  })
}

function focusList() {
  zone.value = 'list'
  paletteInput()?.focus()
}

function focusSwitch(index = 0) {
  if (!wideEnoughForSideCards.value) return
  zone.value = 'switch'
  switchIndex.value = Math.max(0, Math.min(index, SWITCH_COUNT - 1))
  updateSwitchFocus()
}

/** Drive the palette's own keyboard navigation with a synthetic key event. */
function sendToList(key: string) {
  const input = paletteInput()
  if (!input) return
  input.focus()
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}

function onNavigate(dir: 'up' | 'down' | 'left' | 'right') {
  if (zone.value === 'list') {
    if (dir === 'right') {
      if (wideEnoughForSideCards.value) {
        focusSwitch(0)
      }
      return
    }
    if (dir === 'left') {
      sendToList('ArrowLeft')
      return
    }
    sendToList(dir === 'up' ? 'ArrowUp' : 'ArrowDown')
    return
  }

  if (dir === 'left') {
    focusList()
    return
  }
  if (dir === 'up') {
    if (switchIndex.value > 0) {
      focusSwitch(switchIndex.value - 1)
    } else {
      focusList()
    }
    return
  }
  if (dir === 'down') {
    if (switchIndex.value < SWITCH_COUNT - 1) {
      focusSwitch(switchIndex.value + 1)
    }
    return
  }
}

function toggleCurrentSwitch() {
  switch (switchIndex.value) {
    case 0:
      setEnabled(!enabled.value)
      break
    case 1:
      autoEnable.value = !autoEnable.value
      break
    case 2:
      autoOpenKeyboard.value = !autoOpenKeyboard.value
      break
    case 3:
      focusTooltips.value = !focusTooltips.value
      break
    case 4:
      disableModPrompt.value = !disableModPrompt.value
      break
    case 5:
      onEnterBigPicture()
      break
  }
}

function onConfirm() {
  if (zone.value === 'switch' && wideEnoughForSideCards.value) {
    toggleCurrentSwitch()
  } else {
    sendToList('Enter')
  }
}

// While the menu is open: left/right switch zones, A confirms in the current
// zone, B or Start close it. Opts into `allowWhenDisabled` so disabled-pad
// onboarding can immediately toggle gamepad controls back on.
watch(
  visible,
  (v) => {
    if (v) {
      zone.value = !enabled.value && wideEnoughForSideCards.value ? 'switch' : 'list'
      if (zone.value === 'switch') {
        switchIndex.value = 0
        updateSwitchFocus()
      }
      gamepad.registerContext('gamepad-menu', {
        onConfirm,
        onCancel: () => close(),
        onMenu: () => close(),
        onNavigate,
        allowWhenDisabled: true,
      })
    } else {
      gamepad.unregisterContext('gamepad-menu')
    }
  },
  { immediate: true },
)

onUnmounted(() => {
  gamepad.unregisterContext('gamepad-menu')
})
</script>

<style scoped>
/* Cards flank the centred command palette, fixed to the screen edges. They sit
   above the palette's overlay so they read as part of the same "Start" surface,
   but only the cards capture pointer events (the rest passes through). */
/* The command palette is centred at width 720 / max 92vw (half = min(360px,46vw)).
   Each card fills the gutter BESIDE that reserved centre and is anchored by its
   inner edge 16px away from the palette, so it can NEVER overlap the palette.
   The width collapses to 0 on narrow screens, and we hide them under ~1024px
   where the gutter is too small to be useful. */
.gp-qm-card {
  position: fixed;
  top: 50%;
  transform: translateY(-50%);
  z-index: 2500;
  width: min(340px, calc(50vw - min(360px, 46vw) - 32px));
  max-height: calc(100vh - 32px);
  padding: 22px;
  border-radius: var(--surface-dialog-radius);
  border: var(--surface-border);
  background: var(--surface-dialog-bg);
  -webkit-backdrop-filter: blur(var(--surface-dialog-blur));
  backdrop-filter: blur(var(--surface-dialog-blur));
  box-shadow: var(--surface-shadow);
  overflow-x: hidden;
  overflow-y: auto;
  pointer-events: auto;
  box-sizing: border-box;
}
/* Anchor the inner edge to the palette gutter (16px gap), width grows outward. */
.gp-qm-card--left {
  right: calc(50% + min(360px, 46vw) + 16px);
}
.gp-qm-card--right {
  left: calc(50% + min(360px, 46vw) + 16px);
}

@media (max-width: 1024px) {
  .gp-qm-card {
    display: none;
  }
}

.gp-qm-card__title {
  display: flex;
  align-items: center;
  font-size: 0.95rem;
  font-weight: 700;
  color: rgba(var(--v-theme-on-surface), 0.92);
  margin-bottom: 16px;
  min-width: 0;
}

.gp-guide {
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
}

.gp-guide__label {
  overflow: visible;
  overflow-wrap: anywhere;
  white-space: normal;
}

/* Right card: enable/disable switch */
.gp-qm-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-radius: 14px;
  background: rgba(var(--v-theme-on-surface), 0.04);
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.06));
  transition: all 0.2s ease;
}
.gp-qm-switch--focused {
  background: rgba(var(--v-theme-primary), 0.15) !important;
  border-color: rgba(var(--v-theme-primary), 0.6) !important;
  box-shadow: 0 0 16px rgba(var(--v-theme-primary), 0.25) !important;
}

.gp-qm-switch__label {
  font-size: 0.9rem;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.9);
}

.gp-qm-hints {
  display: flex;
  gap: 16px;
  margin-top: 16px;
}
.gp-qm-hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

/* Transitions: cards float in from their side (keeping the -50% vertical centre). */
.gp-qm-left-enter-active,
.gp-qm-left-leave-active,
.gp-qm-right-enter-active,
.gp-qm-right-leave-active {
  transition:
    transform 0.35s cubic-bezier(0.4, 0, 0.2, 1),
    opacity 0.35s ease;
}
.gp-qm-left-enter-from,
.gp-qm-left-leave-to {
  transform: translate(-130%, -50%);
  opacity: 0;
}
.gp-qm-right-enter-from,
.gp-qm-right-leave-to {
  transform: translate(130%, -50%);
  opacity: 0;
}
</style>
