<template>
  <v-dialog
    :model-value="modelValue"
    max-width="750"
    content-class="elevation-0"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="bp-subpage-card !m-0 !p-6 max-h-[85vh] flex flex-col overflow-hidden">
      <!-- Header -->
      <div class="flex items-center justify-between pb-2">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
            <v-icon color="primary" size="24">quiz</v-icon>
          </div>
          <div>
            <h2 class="text-xl font-bold">{{ t('bigPicture.helpTitle') }}</h2>
            <div class="text-xs text-white/60">
              {{ t('bigPicture.helpSubtitle') }}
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

      <v-divider />

      <!-- Content (focusable scroll region so controller D-pad/right stick can scroll at 800x400) -->
      <div
        class="flex-1 overflow-y-auto pt-4 custom-scrollbar flex flex-col gap-4"
        tabindex="0"
        data-gamepad-focusable
      >
        <div
          v-if="!gamepadConnected"
          class="surface-panel p-4 rounded-xl bg-amber-500/10 border border-amber-400/30 flex items-start gap-3"
        >
          <v-icon size="22" color="warning" class="shrink-0 mt-0.5">sports_esports</v-icon>
          <div class="flex flex-col gap-1 text-xs">
            <div class="text-sm font-bold text-white">{{ t('bigPicture.pcNoticeTitle') }}</div>
            <div class="text-white/75 leading-relaxed">{{ t('bigPicture.pcNoticeBody') }}</div>
          </div>
        </div>

        <div v-if="!gamepadConnected" class="surface-panel p-4 rounded-xl bg-white/5">
          <div class="text-sm font-bold text-white/90 mb-3 flex items-center gap-2">
            <v-icon size="18" color="primary">keyboard</v-icon>
            <span>{{ t('bigPicture.keyboardShortcuts') }}</span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-white/70">
            <div class="flex items-center gap-2">
              <kbd class="px-2 py-0.5 rounded bg-white/10 text-white">Esc</kbd>
              <span>{{ t('bigPicture.helpEscDesc') }}</span>
            </div>
            <div class="flex items-center gap-2">
              <kbd class="px-2 py-0.5 rounded bg-white/10 text-white">Enter</kbd>
              <span>{{ t('gamepad.guide.confirm') }}</span>
            </div>
            <div class="flex items-center gap-2">
              <kbd class="px-2 py-0.5 rounded bg-white/10 text-white">F11</kbd>
              <span>{{ t('bigPicture.helpF11Desc') }}</span>
            </div>
            <div class="flex items-center gap-2">
              <kbd class="px-2 py-0.5 rounded bg-white/10 text-white">{{ quickActionShortcutDisplay }}</kbd>
              <span>{{ t('bigPicture.quickMenu') }}</span>
            </div>
            <div class="flex items-center gap-2">
              <kbd class="px-2 py-0.5 rounded bg-white/10 text-white">Ctrl+Shift+A</kbd>
              <span>{{ t('bigPicture.aiAssistant') }}</span>
            </div>
          </div>
        </div>

        <!-- Controller Layout Mapping -->
        <div class="surface-panel p-4 rounded-xl bg-white/5">
          <div class="text-sm font-bold text-white/90 mb-3 flex items-center gap-2">
            <v-icon size="18" color="primary">sports_esports</v-icon>
            <span>{{ t('gamepad.guideTitle') }}</span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div class="flex items-center gap-3 p-2 rounded-lg bg-white/5">
              <span class="bp-glyph bp-glyph--a">{{ gamepad.buttonA }}</span>
              <span>
                <strong>{{ t('bigPicture.play') }} / {{ t('gamepad.guide.confirm') }}</strong>
                — {{ t('bigPicture.helpConfirmDesc') }}
              </span>
            </div>
            <div class="flex items-center gap-3 p-2 rounded-lg bg-white/5">
              <span class="bp-glyph bp-glyph--b">{{ gamepad.buttonB }}</span>
              <span>
                <strong>{{ t('shared.back') }}</strong>
                — {{ t('bigPicture.helpBackDesc') }}
              </span>
            </div>
            <div class="flex items-center gap-3 p-2 rounded-lg bg-white/5">
              <span class="bp-glyph bp-glyph--x">{{ gamepad.buttonX }}</span>
              <span>
                <strong>{{ t('bigPicture.instanceSettings') }}</strong>
                — {{ t('bigPicture.qaInstanceSettingsDesc') }}
              </span>
            </div>
            <div class="flex items-center gap-3 p-2 rounded-lg bg-white/5">
              <span class="bp-glyph bp-glyph--y">{{ gamepad.buttonY }}</span>
              <span>
                <strong>{{ t('bigPicture.openFolder') }}</strong>
                — {{ t('bigPicture.qaFolderDesc') }}
              </span>
            </div>
            <div class="flex items-center gap-3 p-2 rounded-lg bg-white/5">
              <span class="bp-glyph">{{ gamepad.labels.value.bumpers }}</span>
              <span>
                <strong>{{ t('bigPicture.switchTab') }}</strong>
                — {{ t('bigPicture.helpSwitchTabDesc') }}
              </span>
            </div>
            <div class="flex items-center gap-3 p-2 rounded-lg bg-white/5">
              <span class="bp-glyph">{{ gamepad.labels.value.menu }}</span>
              <span>
                <strong>{{ t('bigPicture.quickMenu') }}</strong>
                — {{ t('bigPicture.quickMenuDesc') }}
              </span>
            </div>
            <div class="flex items-center gap-3 p-2 rounded-lg bg-white/5">
              <span class="bp-glyph">{{ gamepad.labels.value.back }}</span>
              <span>
                <strong>{{ t('task.name', 2) }}</strong>
                — {{ t('bigPicture.qaTasksDesc') }}
              </span>
            </div>
            <div class="flex items-center gap-3 p-2 rounded-lg bg-white/5">
              <span class="bp-glyph">{{ t('bigPicture.dpadAndStick') }}</span>
              <span>
                <strong>{{ t('gamepad.guide.navigate') }}</strong>
                — {{ t('bigPicture.helpNavigateDesc') }}
              </span>
            </div>
          </div>
        </div>

        <!-- Keyboard Shortcuts -->
        <div v-if="gamepadConnected" class="surface-panel p-4 rounded-xl bg-white/5">
          <div class="text-sm font-bold text-white/90 mb-3 flex items-center gap-2">
            <v-icon size="18" color="primary">keyboard</v-icon>
            <span>{{ t('bigPicture.keyboardShortcuts') }}</span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-white/70">
            <div class="flex items-center gap-2">
              <kbd class="px-2 py-0.5 rounded bg-white/10 text-white">Esc</kbd>
              <span>{{ t('bigPicture.helpEscDesc') }}</span>
            </div>
            <div class="flex items-center gap-2">
              <kbd class="px-2 py-0.5 rounded bg-white/10 text-white">Enter</kbd>
              <span>{{ t('gamepad.guide.confirm') }}</span>
            </div>
            <div class="flex items-center gap-2">
              <kbd class="px-2 py-0.5 rounded bg-white/10 text-white">F11</kbd>
              <span>{{ t('bigPicture.helpF11Desc') }}</span>
            </div>
            <div class="flex items-center gap-2">
              <kbd class="px-2 py-0.5 rounded bg-white/10 text-white">{{ quickActionShortcutDisplay }}</kbd>
              <span>{{ t('bigPicture.quickMenu') }}</span>
            </div>
            <div class="flex items-center gap-2">
              <kbd class="px-2 py-0.5 rounded bg-white/10 text-white">Ctrl+Shift+A</kbd>
              <span>{{ t('bigPicture.aiAssistant') }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useGamepad } from '@/composables/gamepad'
import { kSettingsState } from '@/composables/setting'
import { injection } from '@/util/inject'
import { formatShortcutDisplay } from '@/util/shortcut'

withDefaults(
  defineProps<{
    modelValue?: boolean
  }>(),
  {
    modelValue: false,
  },
)

defineEmits<{
  (e: 'update:modelValue', val: boolean): void
}>()

const { t } = useI18n()
const gamepad = useGamepad()
const gamepadConnected = gamepad.connected
const gamepadActive = gamepad.isActive
const buttonBLabel = gamepad.buttonB

const { state: settingsState } = injection(kSettingsState)
const quickActionShortcutDisplay = computed(() =>
  formatShortcutDisplay(settingsState.value?.quickActionShortcut ?? ''),
)
</script>
