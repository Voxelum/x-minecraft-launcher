<template>
  <v-system-bar
    v-roving-tabindex
    topbar
    window
    role="toolbar"
    :aria-label="systemBarAriaLabel"
    class="moveable static! flex w-full grow-0 gap-1 p-0 text-[.875rem]! bg-[transparent]! dark:color-[#ffffffb3] pr-0 max-h-[30px]"
    :style="{ '-webkit-backdrop-filter': 'blur(var(--blur-appbar, 0px))', 'backdrop-filter': 'blur(var(--blur-appbar, 0px))' }"
  >
    <div v-if="back && shouldShiftBackControl" class="w-[80px] shrink-0" />
    <button
      v-if="back"
      v-shared-tooltip.bottom="() => backAriaLabel"
      type="button"
      v-ripple
      class="system-bar-back-btn non-moveable flex shrink-0 cursor-pointer select-none items-center"
      :class="{ 'system-bar-back-btn--sidebar-left': sidebarLeft }"
      :style="sidebarLeft && sidebarWidth ? { width: `${sidebarWidth}px` } : undefined"
      :aria-label="backAriaLabel"
      @click="onBack"
    >
      <v-icon size="small" aria-hidden="true"> arrow_back </v-icon>
    </button>
    <div class="system-bar-controls flex flex-1 min-w-0 h-full items-center gap-1">
      <slot />

      <AppAudioPlayer v-if="!noDebug" />

      <v-spacer />

      <button
        v-if="isStagingApi"
        type="button"
        v-shared-tooltip.bottom="() => t('setting.apiEnvironmentStagingTooltip')"
        data-testid="staging-env-badge"
        class="non-moveable staging-env-badge"
        :aria-label="t('setting.apiEnvironmentStagingTooltip')"
        @click="openApiEnvironmentSetting"
      >
        <v-icon size="12" aria-hidden="true">science</v-icon>
        <span>{{ t('setting.apiEnvironmentStagingBadge') }}</span>
      </button>

      <AppSystemBarBadge
        v-if="gamepadConnected"
        v-shared-tooltip.bottom="() => gamepadLabel"
        icon="sports_esports"
        :text="gamepadLabel"
        :aria-label="gamepadLabel"
        can-hide-text
        class="gamepad-badge"
        @click="openPalette"
      />

      <AppSystemBarBadge
        v-if="!noUser"
        v-shared-tooltip.bottom="() => t('commandPalette.openHint', { shortcut: paletteShortcut })"
        icon="search"
        :text="t('commandPalette.open')"
        :aria-label="t('commandPalette.openHint', { shortcut: paletteShortcut })"
        can-hide-text
        @click="openPalette"
      >
        <template #append>
          <kbd class="palette-hotkey">{{ paletteShortcut }}</kbd>
        </template>
      </AppSystemBarBadge>

      <AppSystemBarBadge
        v-if="!noTask"
        v-shared-tooltip.bottom="() => taskTooltip"
        icon="assignment"
        :can-hide-text="!taskInlineText"
        :text="taskInlineText"
        @click="showTaskDialog()"
      />
      <AppSystemBarBadge
        v-if="!noDebug"
        id="feedback-button"
        v-shared-tooltip.bottom="() => t('feedback.name')"
        icon="bug_report"
        can-hide-text
        @click="showFeedbackDialog"
      />
      <AppSystemBarBadge
        v-if="tutor"
        id="tutor-button"
        v-shared-tooltip.bottom="() => t('tutorial.tooltip')"
        icon="quiz"
        can-hide-text
        @click="tutor.start()"
      />
      <AppSystemBarBadge
        v-if="!noUser && bigPicture"
        v-shared-tooltip.bottom="() => t('bigPicture.enter')"
        icon="tv"
        :aria-label="t('bigPicture.enter')"
        can-hide-text
        data-testid="enter-big-picture-btn"
        @click="bigPicture.enterBigPicture()"
      />

      <span
        v-roving-tabindex
        class="flex h-full shrink grow-0 p-0"
        role="group"
        :aria-label="windowControlsAriaLabel"
      >
        <button
          v-if="!hideWindowControl"
          type="button"
          v-ripple
          :aria-label="minimizeAriaLabel"
          class="non-moveable system-btn"
          @click="minimize"
        >
          <v-icon size="small" aria-hidden="true">minimize</v-icon>
        </button>
        <button
          v-if="!hideWindowControl"
          type="button"
          v-ripple
          :aria-label="maximizeAriaLabel"
          class="non-moveable system-btn"
          @click="maximize"
        >
          <v-icon size="small" aria-hidden="true">crop_din</v-icon>
        </button>
        <button
          v-if="!hideWindowControl"
          type="button"
          v-ripple
          :aria-label="closeAriaLabel"
          class="non-moveable system-btn system-btn--close"
          @click="close"
        >
          <v-icon size="small" aria-hidden="true">close</v-icon>
        </button>
      </span>
    </div>
  </v-system-bar>
</template>

<script lang="ts" setup>
import { resolveXmclApiEnvironment, XMCL_API_ENVIRONMENT_FLIGHT } from '@xmcl/runtime-api'
import { useDialog } from '../composables/dialog'
import { useTaskCount } from '../composables/task'
import { useGamepad } from '@/composables/gamepad'
import { kBigPicture } from '@/composables/bigPicture'
import { kEnvironment } from '@/composables/environment'
import { kFlights } from '@/composables/flights'

import { injection } from '@/util/inject'
import { useWindowStyle } from '@/composables/windowStyle'
import { kTutorial } from '@/composables/tutorial'
import AppSystemBarBadge from '@/components/AppSystemBarBadge.vue'
import AppAudioPlayer from '@/components/AppAudioPlayer.vue'
import { useCommandPaletteVisible } from '@/composables/commandPalette'
import { kNetworkStatus } from '@/composables/useNetworkStatus'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { getExpectedSpeed } from '@/util/size'

import { kSettingsState } from '@/composables/setting'
import { formatShortcutDisplay } from '@/util/shortcut'

const props = defineProps<{
  noUser?: boolean
  noTask?: boolean
  noDebug?: boolean
  back?: boolean
  sidebarLeft?: boolean
  sidebarWidth?: number
}>()

const { state: settingsState } = injection(kSettingsState)
const { maximize, minimize, close } = windowController
const { shouldShiftBackControl, hideWindowControl } = useWindowStyle()
const { show: showFeedbackDialog } = useDialog('feedback')
const { show: showTaskDialog } = useDialog('task')
const { t } = useI18n()
const { count } = useTaskCount()
// Optional: the standalone multiplayer/app windows don't provide network status.
const networkStatus = inject(kNetworkStatus, undefined)?.status ?? ref(null)
const tutor = inject(kTutorial, undefined)
const bigPicture = inject(kBigPicture, undefined)

const taskSpeedText = computed(() =>
  networkStatus.value?.downloadSpeed ? getExpectedSpeed(networkStatus.value.downloadSpeed) : '',
)
const taskCountText = computed(() =>
  count.value === 0 ? t('task.empty') : t('task.nTaskRunning', { count: count.value }),
)
const taskInlineText = computed(() => {
  if (count.value === 0) return ''
  return taskSpeedText.value || taskCountText.value
})
const taskTooltip = computed(() => {
  if (count.value === 0) return t('task.empty')
  if (taskSpeedText.value) return `${taskCountText.value} · ${taskSpeedText.value}`
  return taskCountText.value
})

const paletteShown = useCommandPaletteVisible()
const {
  isActive: gamepadActive,
  connected: gamepadConnected,
  name: gamepadName,
  labels: gamepadLabels,
} = useGamepad()
const paletteShortcut = computed(() => {
  if (gamepadActive.value) {
    // Start / Menu button opens the palette in gamepad mode.
    return gamepadLabels.value.menu
  }
  const custom = settingsState.value?.quickActionShortcut
  return formatShortcutDisplay(custom || '')
})
const gamepadLabel = computed(() => gamepadName.value || t('gamepad.connected'))
const openPalette = () => {
  paletteShown.value = true
}

const router = useRouter()
const onBack = () => {
  router.back()
}

const env = inject(kEnvironment, undefined)
const flights = inject(kFlights, {})
const isStagingApi = computed(
  () =>
    resolveXmclApiEnvironment(
      env?.value?.apiEnvironment ?? flights[XMCL_API_ENVIRONMENT_FLIGHT],
    ) === 'staging',
)
const openApiEnvironmentSetting = () => {
  router.push('/setting')
}

const systemBarAriaLabel = 'Window'
const backAriaLabel = computed(() => t('shared.back'))
const minimizeAriaLabel = 'Minimize'
const maximizeAriaLabel = 'Maximize'
const closeAriaLabel = 'Close'
const windowControlsAriaLabel = 'Window controls'
</script>

<style lang="css" scoped>
.staging-env-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 7px;
  margin-right: 4px;
  border-radius: 4px;
  border: 1px solid rgba(251, 191, 36, 0.55);
  background: rgba(245, 158, 11, 0.22);
  color: #fbbf24;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  appearance: none;
  transition:
    background 0.2s ease,
    border-color 0.2s ease;
}

.staging-env-badge:hover {
  background: rgba(245, 158, 11, 0.34);
  border-color: rgba(251, 191, 36, 0.85);
}

.staging-env-badge:focus-visible {
  outline: 2px solid rgba(251, 191, 36, 0.8);
  outline-offset: 1px;
}

/* Keep a long controller name from pushing/overflowing the bar. */
.gamepad-badge {
  max-width: 180px;
  overflow: hidden;
}
.gamepad-badge :deep(.whitespace-nowrap) {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.system-btn {
  @apply h-full top-0 mr-0 flex cursor-pointer select-none items-center justify-center px-3 py-1 after:hidden! w-[40px] min-w-[40px];
  font-size: 16px !important;
  transition: all 0.3s cubic-bezier(0.25, 0.8, 0.5, 1);
  background: transparent;
  border: 0;
  color: inherit;
  appearance: none;
}

.system-btn:hover {
  background: rgba(255, 255, 255, 0.5);
}

.system-btn--close:hover {
  background: rgb(209, 12, 12);
}

.system-bar-back-btn:hover {
  background: rgba(255, 255, 255, 0.2);
}

.system-btn:focus-visible,
.system-bar-back-btn:focus-visible {
  outline: 2px solid rgba(255, 255, 255, 0.7);
  outline-offset: -2px;
}

.system-bar-back-btn {
  width: 80px;
  height: calc(100% - 4px);
  background: transparent;
  border: 0;
  /* Match the bar's curve inside the button inset. */
  border-radius: max(0px, calc(var(--surface-menu-item-radius) - 3px));
  color: inherit;
  appearance: none;
  justify-content: center;
}

.system-bar-back-btn--sidebar-left {
  margin-left: 4px;
}

.palette-hotkey {
  margin-left: 8px;
  font-family: ui-monospace, SFMono-Regular, monospace;
  font-size: 10px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 4px;
  background: rgba(125, 125, 125, 0.18);
  border: 1px solid rgba(125, 125, 125, 0.28);
  color: inherit;
  opacity: 0.75;
}

@media (max-width: 880px) {
  .palette-hotkey {
    margin-left: 4px;
  }
}
</style>
