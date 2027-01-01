<template>
  <div
    class="bp-container"
    :class="{
      'bp-perf-mode': performanceMode,
      'bp-scale--compact': uiScale === 'compact',
      'bp-scale--large': uiScale === 'large',
    }"
    data-testid="big-picture-container"
  >
    <div v-if="!performanceMode" class="bp-intro-flash" />

    <!-- Top Header -->
    <header class="bp-header">
      <div class="bp-brand">
        <div class="bp-logo-icon">
          <img :src="xmclLogo" alt="XMCL" class="bp-logo-img" />
        </div>
        <span class="bp-title">XMCL</span>
        <span class="bp-brand-divider" aria-hidden="true" />
        <span class="bp-tag">
          <span class="bp-tag-dot" aria-hidden="true" />
          <span>{{ t('bigPicture.title') }}</span>
        </span>
      </div>

      <nav class="bp-nav" role="tablist">
        <span v-if="gamepadActive" class="bp-glyph bp-nav-bumper">{{ leftBumperLabel }}</span>
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          class="bp-nav-item"
          :class="{ active: currentTab === tab.id }"
          role="tab"
          :aria-selected="currentTab === tab.id"
          :aria-label="t(tab.label)"
          tabindex="0"
          data-gamepad-focusable
          @click="selectTab(tab.id)"
          @keydown.enter.prevent="selectTab(tab.id)"
        >
          <v-icon size="18">{{ tab.icon }}</v-icon>
          <span>{{ t(tab.label) }}</span>
        </button>
        <span v-if="gamepadActive" class="bp-glyph bp-nav-bumper">{{ rightBumperLabel }}</span>
      </nav>

      <!-- Right Status Bar -->
      <div class="bp-status-bar">
        <!-- Live Game Status Pill (Running or Launching) -->
        <div
          v-if="primaryRunningInstance"
          class="bp-game-status-pill bp-game-status-pill--running"
        >
          <button
            type="button"
            class="flex items-center gap-2 bg-transparent border-0 p-0 text-inherit cursor-pointer outline-none"
            tabindex="0"
            data-gamepad-focusable
            :title="t('bigPicture.clickToViewGame', { name: primaryRunningInstance.name })"
            :aria-label="t('bigPicture.clickToViewGame', { name: primaryRunningInstance.name })"
            @click="switchToInstance(primaryRunningInstance.path)"
          >
            <span class="bp-status-pulse" />
            <v-icon size="16" color="success">sports_esports</v-icon>
            <span class="bp-game-status-name">{{ primaryRunningInstance.name }}</span>
            <span v-if="runningSessionLabel" class="text-[11px] font-mono text-white/70">
              {{ runningSessionLabel }}
            </span>
          </button>
          <button
            type="button"
            class="bp-game-status-kill"
            tabindex="0"
            data-gamepad-focusable
            :title="t('bigPicture.forceKill')"
            :aria-label="t('bigPicture.forceKill')"
            @click="forceKillInstance(primaryRunningInstance.path)"
          >
            <v-icon size="14">close</v-icon>
          </button>
        </div>

        <button
          v-else-if="primaryLaunchingInstance"
          type="button"
          class="bp-game-status-pill bp-game-status-pill--launching"
          tabindex="0"
          data-gamepad-focusable
          :title="t('bigPicture.launchingGame', { name: primaryLaunchingInstance.name })"
          :aria-label="t('bigPicture.launchingGame', { name: primaryLaunchingInstance.name })"
          @click="switchToInstance(primaryLaunchingInstance.path)"
        >
          <v-icon size="16" color="primary" class="animate-spin">sync</v-icon>
          <span class="bp-game-status-name">
            {{ t('bigPicture.launchingGame', { name: primaryLaunchingInstance.name }) }}
          </span>
        </button>

        <button
          type="button"
          class="bp-header-btn"
          :class="agentRunning ? '!bg-primary/20 !border-primary/50' : ''"
          tabindex="0"
          data-gamepad-focusable
          :title="`${t('bigPicture.quickMenu')} (${menuLabel})`"
          :aria-label="t('bigPicture.quickMenu')"
          @click="quickActionDialog = true"
        >
          <span v-if="gamepadActive" class="bp-glyph !mr-0">{{ menuLabel }}</span>
          <v-icon v-else size="18" color="warning">bolt</v-icon>
          <span class="text-xs font-semibold">{{ t('bigPicture.quickMenu') }}</span>
          <span v-if="agentRunning" class="bp-status-pulse" />
        </button>

        <button
          type="button"
          class="bp-header-btn transition-all duration-300 relative overflow-hidden"
          :class="
            runningTaskCount > 0
              ? '!bg-primary/20 !border-primary/50 text-white shadow-[0_0_15px_rgba(var(--v-theme-primary),0.35)]'
              : ''
          "
          tabindex="0"
          data-gamepad-focusable
          :title="`${t('task.name', 2)} (${backLabel})`"
          :aria-label="t('task.name', 2)"
          @click="taskDialog = true"
        >
          <v-icon v-if="runningTaskCount > 0" size="18" color="primary" class="animate-spin">
            sync
          </v-icon>
          <v-icon v-else size="18" color="medium-emphasis"> task_alt </v-icon>

          <span v-if="runningTaskCount > 0" class="bp-badge">{{ runningTaskCount }}</span>

          <span v-if="runningTaskCount > 0" class="text-xs font-semibold">
            <span class="hidden md:inline">{{ activeTaskSummary }}</span>
            <span class="md:hidden">{{ activeTaskPercentage }}%</span>
          </span>

          <div
            v-if="runningTaskCount > 0"
            class="absolute bottom-0 left-0 h-[2px] bg-primary transition-all duration-300 shadow-[0_0_8px_rgba(var(--v-theme-primary),0.8)]"
            :style="{ width: `${activeTaskPercentage}%` }"
          />
        </button>

        <div class="bp-system-cluster">
          <div
            class="bp-indicator"
            :class="!isOnline ? 'text-red-400' : ''"
            :title="isOnline ? t('bigPicture.networkOnline') : t('bigPicture.networkOffline')"
          >
            <v-icon size="16" :color="isOnline ? 'white' : 'error'">
              {{ isOnline ? 'wifi' : 'wifi_off' }}
            </v-icon>
          </div>

          <div
            v-if="batterySupported"
            class="bp-indicator"
            :title="`${t('bigPicture.battery')}: ${batteryLevel}%${batteryCharging ? ` (${t('bigPicture.charging')})` : ''}`"
          >
            <v-icon size="16" :color="batteryCharging ? 'warning' : 'white'">
              {{ batteryCharging ? 'battery_charging_full' : 'battery_full' }}
            </v-icon>
            <span class="text-xs font-semibold">{{ batteryLevel }}%</span>
          </div>

          <div class="bp-clock">
            {{ currentTime }}
          </div>
        </div>

        <!-- User Profile Avatar -->
        <button
          v-if="userProfile"
          type="button"
          class="cursor-pointer flex items-center gap-2 pl-2 bg-transparent border-0"
          tabindex="0"
          data-gamepad-focusable
          :title="gameProfileName"
          :aria-label="gameProfileName || t('bigPicture.accountSwitcherTitle')"
          @click="openUserProfile"
        >
          <PlayerAvatar
            class="overflow-hidden rounded-full ring-2 ring-white/20"
            :src="avatarUrl"
            :dimension="32"
          />
        </button>

        <!-- Exit Big Picture Button -->
        <button
          type="button"
          class="bp-exit-btn"
          tabindex="0"
          data-gamepad-focusable
          :aria-label="t('bigPicture.exit')"
          :title="t('bigPicture.exit')"
          @click="exitBigPicture"
        >
          <v-icon size="20">power_settings_new</v-icon>
        </button>
      </div>
      <div
        v-if="showPcGamepadNotice"
        class="absolute z-20 inset-x-8 top-full mt-3 px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-400/30 flex items-center justify-between gap-4 flex-wrap"
      >
        <div class="flex items-center gap-3 min-w-0">
          <v-icon size="20" color="warning" class="shrink-0">sports_esports</v-icon>
          <div class="text-xs text-white/80 leading-snug">
            <strong class="text-white">{{ t('bigPicture.pcNoticeTitle') }}</strong>
            — {{ t('bigPicture.pcNoticeBody') }}
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            class="bp-folder-tab"
            tabindex="0"
            data-gamepad-focusable
            @click="exitBigPicture"
          >
            <v-icon size="14">desktop_windows</v-icon>
            <span>{{ t('bigPicture.desktopMode') }}</span>
          </button>
          <button
            type="button"
            class="bp-folder-tab active"
            tabindex="0"
            data-gamepad-focusable
            @click="dismissPcNotice"
          >
            <span>{{ t('bigPicture.pcNoticeDismiss') }}</span>
          </button>
        </div>
      </div>
    </header>

    <!-- Main Content Area -->
    <main class="bp-content">
      <transition name="bp-tab" mode="out-in">
        <BigPictureLibrary
          v-if="currentTab === 'library'"
          :bg-config-version="bgConfigVersion"
          @browse-market="onBrowseMarket"
          @open-mods="modsDrawer = true"
          @open-instance-settings="instanceSettingsDialog = true"
          @open-add-instance="addInstanceDialog = true"
          @open-background="backgroundDialog = true"
        />
        <BigPictureMarket
          v-else-if="currentTab === 'discover'"
          :initial-category="marketCategory"
        />
        <BigPictureMultiplayer v-else-if="currentTab === 'multiplayer'" ref="multiplayerView" />
        <BigPictureSettings v-else-if="currentTab === 'settings'" />
      </transition>
    </main>

    <BigPictureControllerPickerDialog
      v-if="controllerPickerDialog"
      v-model="controllerPickerDialog"
    />
    <BigPictureNewsDrawer v-if="newsDrawer" v-model="newsDrawer" />
    <BigPictureAccountDialog v-if="accountDialog" v-model="accountDialog" />
    <BigPictureHelpDialog v-if="helpDialog" v-model="helpDialog" />
    <BigPictureFeedbackDialog v-if="feedbackDialog" v-model="feedbackDialog" />
    <BigPictureTaskDialog v-if="taskDialog" v-model="taskDialog" />
    <BigPictureQuickActionDialog v-if="quickActionDialog" v-model="quickActionDialog" :instances="selectableInstances" @action="onQuickAction" />
    <BigPictureAddInstanceDialog v-if="addInstanceDialog" v-model="addInstanceDialog" />
    <BigPictureInstanceSettingsDialog
      v-if="instanceSettingsDialog"
      v-model="instanceSettingsDialog"
      :instance-name="currentInstanceDisplayName"
    />
    <BigPictureModsDrawer v-if="modsDrawer" v-model="modsDrawer" @browse-market="onBrowseMarket('mod')" />
    <BigPictureBackgroundDialog
      v-if="backgroundDialog"
      v-model="backgroundDialog"
      :instance-path="currentInstance?.path || ''"
      :instance-name="currentInstanceDisplayName"
      @change="bgConfigVersion++"
    />

    <!-- Bottom Action Legend Bar (shown only when gamepad is active: connected & enabled) -->
    <footer v-if="gamepadActive" class="bp-footer">
      <div class="bp-footer-left flex items-center gap-4 min-w-0">
        <button
          type="button"
          class="bp-controller-badge shrink-0 cursor-pointer border-0"
          :title="
            connectedGamepads.length > 1
              ? t('bigPicture.switchControllerHint')
              : gamepadName || t('gamepad.connected')
          "
          tabindex="0"
          data-gamepad-focusable
          @click="controllerPickerDialog = true"
        >
          <div class="bp-controller-badge-icon">
            <v-icon size="16" color="primary">sports_esports</v-icon>
          </div>
          <span class="bp-controller-badge-name">
            {{ gamepadName || t('gamepad.connected') }}
          </span>
          <span
            v-if="connectedGamepads.length > 1"
            class="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-primary/25 text-primary"
          >
            {{ connectedGamepads.length }}
          </span>
        </button>

        <div class="bp-legend-group">
          <div class="bp-legend-item">
            <span class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
            <span>{{ t('bigPicture.play') }} / {{ t('gamepad.guide.confirm') }}</span>
          </div>
          <div class="bp-legend-item">
            <span class="bp-glyph bp-glyph--b">{{ buttonBLabel }}</span>
            <span>{{ t('shared.back') }}</span>
          </div>
          <div v-if="currentTab === 'library' && currentInstance" class="bp-legend-item">
            <span class="bp-glyph bp-glyph--x">{{ buttonXLabel }}</span>
            <span>{{ t('bigPicture.instanceSettings') }}</span>
          </div>
          <div v-if="currentTab === 'library' && currentInstance" class="bp-legend-item">
            <span class="bp-glyph bp-glyph--y">{{ buttonYLabel }}</span>
            <span>{{ t('bigPicture.openFolder') }}</span>
          </div>
          <div class="bp-legend-item">
            <span class="bp-glyph">{{ bumpersLabel }}</span>
            <span>{{ t('bigPicture.switchTab') }}</span>
          </div>
          <div v-if="primaryRunningInstance" class="bp-legend-item text-red-400">
            <span class="bp-glyph !border-red-500/60 !text-red-400">{{ forceKillComboLabel }}</span>
            <span>{{ t('bigPicture.forceKill') }}</span>
          </div>
        </div>
      </div>

      <div class="bp-legend-group bp-legend-group--secondary">
        <div class="bp-legend-item">
          <span class="bp-glyph">{{ menuLabel }}</span>
          <span>{{ t('bigPicture.quickMenu') }}</span>
        </div>
        <div class="bp-legend-item">
          <span class="bp-glyph">{{ backLabel }}</span>
          <span>{{ t('task.name', 2) }}</span>
        </div>
        <div class="bp-legend-item">
          <span class="bp-glyph">L3</span>
          <span>{{ t('help') }}</span>
        </div>
        <div class="bp-legend-item">
          <span class="bp-glyph">R3</span>
          <span>{{ t('bigPicture.virtualKeyboard') }}</span>
        </div>
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { useOnline } from '@vueuse/core'
import { BaseServiceKey, LaunchServiceKey, BedrockServiceKey, TaskState } from '@xmcl/runtime-api'
import { useService } from '@/composables/service'
import { useBigPicture } from '@/composables/bigPicture'
import { useGamepad } from '@/composables/gamepad'
import { kUserContext } from '@/composables/user'
import { kInstance } from '@/composables/instance'
import { kInstances } from '@/composables/instances'
import { useHasMinecraftLicense } from '@/composables/minecraftLicense'
import { kInstanceLaunchCoordinator } from '@/composables/instanceLaunchCoordinator'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { useNotifier } from '@/composables/notifier'
import { kTaskManager } from '@/composables/taskManager'
import { kNetworkStatus } from '@/composables/useNetworkStatus'
import { kSettingsState } from '@/composables/setting'
import { useLocalizedTaskFunc } from '@/composables/task'
import { kLaunchButton } from '@/composables/launchButton'
import { getExpectedSpeed } from '@/util/size'
import { getLocalDateString } from '@/util/date'
import { matchShortcut, parseShortcut } from '@/util/shortcut'
import { injection } from '@/util/inject'
import PlayerAvatar from '@/components/PlayerAvatar.vue'
import xmclLogo from '@/assets/logo.webp'
import { useAgentChatEntry, useAgentChatStatus } from '@/composables/agentChat'
import BigPictureLibrary from './BigPictureLibrary.vue'
import type { BigPictureMarketCategory } from './BigPictureMarket.vue'
import type { BigPictureQuickActionId } from './BigPictureQuickActionDialog.vue'
import './bigPicture.css'

const BigPictureMarket = defineAsyncComponent(() => import('./BigPictureMarket.vue'))
const BigPictureMultiplayer = defineAsyncComponent(() => import('./BigPictureMultiplayer.vue'))
const BigPictureSettings = defineAsyncComponent(() => import('./BigPictureSettings.vue'))
const BigPictureControllerPickerDialog = defineAsyncComponent(
  () => import('./BigPictureControllerPickerDialog.vue'),
)
const BigPictureNewsDrawer = defineAsyncComponent(() => import('./BigPictureNewsDrawer.vue'))
const BigPictureHelpDialog = defineAsyncComponent(() => import('./BigPictureHelpDialog.vue'))
const BigPictureFeedbackDialog = defineAsyncComponent(() => import('./BigPictureFeedbackDialog.vue'))
const BigPictureAccountDialog = defineAsyncComponent(() => import('./BigPictureAccountDialog.vue'))
const BigPictureTaskDialog = defineAsyncComponent(() => import('./BigPictureTaskDialog.vue'))
const BigPictureQuickActionDialog = defineAsyncComponent(() => import('./BigPictureQuickActionDialog.vue'))
const BigPictureAddInstanceDialog = defineAsyncComponent(() => import('./BigPictureAddInstanceDialog.vue'))
const BigPictureInstanceSettingsDialog = defineAsyncComponent(() => import('./BigPictureInstanceSettingsDialog.vue'))
const BigPictureModsDrawer = defineAsyncComponent(() => import('./BigPictureModsDrawer.vue'))
const BigPictureBackgroundDialog = defineAsyncComponent(() => import('./BigPictureBackgroundDialog.vue'))

const { t } = useI18n()
const isOnline = useOnline()
const {
  exitBigPicture,
  toggleFullscreen,
  registerVirtualKeyboardHandler,
  performanceMode,
  soundEffects,
  pcNoticeDismissed,
  uiScale,
  clockFormat,
  playSound,
} = useBigPicture()
const gamepad = useGamepad()
const { state: settingsState } = injection(kSettingsState)

const { showVirtualKeyboard, getEnvironment, openDirectory } = useService(BaseServiceKey)

const { open: openAgentChat } = useAgentChatEntry()
const { running: agentRunning } = useAgentChatStatus()

function onOpenAgentChat() {
  playSound('confirm')
  openAgentChat()
}

const isSteamDeck = ref(false)
let unmounted = false
onMounted(async () => {
  try {
    const env = await getEnvironment()
    if (!unmounted && env?.steamDeck) {
      isSteamDeck.value = true
    }
  } catch {}
})

const gamepadConnected = gamepad.connected
const gamepadActive = gamepad.isActive
const gamepadName = gamepad.name
const connectedGamepads = gamepad.connectedGamepads
const autoOpenKeyboard = gamepad.autoOpenKeyboard

const showPcGamepadNotice = computed(
  () => !gamepadConnected.value && !isSteamDeck.value && !pcNoticeDismissed.value,
)

function dismissPcNotice() {
  pcNoticeDismissed.value = true
}
const isSteamController = computed(() => {
  const name = (gamepadName.value || '').toLowerCase()
  return (
    isSteamDeck.value ||
    name.includes('steam deck') ||
    name.includes('valve') ||
    name.includes('steam')
  )
})

async function triggerVirtualKeyboard(preferSteam?: boolean): Promise<boolean> {
  try {
    return await showVirtualKeyboard(preferSteam ?? isSteamController.value)
  } catch (err) {
    console.warn('Failed to open virtual keyboard:', err)
    return false
  }
}

const unregisterVirtualKeyboard = registerVirtualKeyboardHandler((preferSteam) =>
  triggerVirtualKeyboard(preferSteam),
)

let lastKeyboardTrigger = 0
function handleFocusIn(e: FocusEvent) {
  if (!autoOpenKeyboard.value) return
  if (!gamepadActive.value && !isSteamDeck.value) return
  const target = e.target as HTMLElement | null
  if (!target) return
  const tag = target.tagName ? target.tagName.toLowerCase() : ''
  const isTextInput =
    (tag === 'textarea' && !(target as HTMLTextAreaElement).readOnly && !(target as HTMLTextAreaElement).disabled) ||
    (tag === 'input' &&
      !(target as HTMLInputElement).readOnly &&
      !(target as HTMLInputElement).disabled &&
      !['checkbox', 'radio', 'button', 'submit', 'file', 'range', 'color', 'hidden'].includes(
        (target as HTMLInputElement).type?.toLowerCase(),
      ))

  if (isTextInput) {
    const now = Date.now()
    if (now - lastKeyboardTrigger > 1200) {
      lastKeyboardTrigger = now
      void triggerVirtualKeyboard()
    }
  }
}

const buttonALabel = gamepad.buttonA
const buttonBLabel = gamepad.buttonB
const buttonXLabel = gamepad.buttonX
const buttonYLabel = gamepad.buttonY
const bumpersLabel = computed(() => gamepad.labels.value.bumpers)
const leftBumperLabel = computed(() => bumpersLabel.value.split('/')[0] || 'LB')
const rightBumperLabel = computed(() => bumpersLabel.value.split('/')[1] || 'RB')
const menuLabel = computed(() => gamepad.labels.value.menu)
const backLabel = computed(() => gamepad.labels.value.back)
const forceKillComboLabel = computed(() => {
  const [left, right] = gamepad.labels.value.bumpers.split('/')
  if (left && right) {
    return `${left}+${right}+${buttonBLabel.value}`
  }
  return `LB+RB+${buttonBLabel.value}`
})

const { userProfile, gameProfile } = injection(kUserContext)
const { instance: currentInstance, select } = injection(kInstance)
const { instances } = injection(kInstances)
const { hasMinecraftLicense } = useHasMinecraftLicense()
const selectableInstances = computed(() =>
  instances.value.filter((instance) => instance.edition !== 'bedrock' || hasMinecraftLicense.value),
)
const { isRunning, isLaunching, cancelCommandLaunch } = injection(kInstanceLaunchCoordinator)
const { abort: abortJavaLaunch } = injection(kInstanceLaunch)
const { getGameProcesses, kill: killProcess } = useService(LaunchServiceKey)
const { killGame: killBedrockGame } = useService(BedrockServiceKey)
const { notify } = useNotifier()

const currentInstanceDisplayName = computed(() => {
  if (!currentInstance.value) return ''
  return (
    currentInstance.value.name ||
    (currentInstance.value.runtime.minecraft
      ? `Minecraft ${currentInstance.value.runtime.minecraft}`
      : '')
  )
})

const primaryRunningInstance = computed(() => {
  return instances.value.find((i) => isRunning(i.path))
})

const sessionNow = ref(Date.now())
watch(
  () => primaryRunningInstance.value?.path,
  (path, _, onCleanup) => {
    if (!path) return
    sessionNow.value = Date.now()
    const timer = setInterval(() => { sessionNow.value = Date.now() }, 1000)
    onCleanup(() => clearInterval(timer))
  },
  { immediate: true },
)

const runningSessionLabel = computed(() => {
  const start = primaryRunningInstance.value?.lastPlayedDate
  if (!start || start < 0) return ''
  const total = Math.max(0, Math.floor((sessionNow.value - start) / 1000))
  const hrs = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const mm = String(mins).padStart(2, '0')
  const ss = String(secs).padStart(2, '0')
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`
})

const primaryLaunchingInstance = computed(() => {
  return instances.value.find((i) => isLaunching(i.path))
})

function switchToInstance(path: string) {
  select(path)
  if (currentTab.value !== 'library') {
    currentTab.value = 'library'
  }
}

const killingPaths = new Set<string>()
async function forceKillInstance(instancePath?: string) {
  const targetPath =
    instancePath || primaryRunningInstance.value?.path || currentInstance.value?.path
  if (!targetPath || killingPaths.has(targetPath)) return

  const targetInstance = instances.value.find((i) => i.path === targetPath)
  if (!targetInstance) return
  const isBedrockTarget = targetInstance.edition === 'bedrock'

  killingPaths.add(targetPath)
  try {
    if (isBedrockTarget) {
      await killBedrockGame()
      notify({
        level: 'warning',
        title: t('bigPicture.gameKilled'),
        body: t('bigPicture.gameKilledBody'),
      })
      return
    }

    // Only match client processes belonging to this exact gameDirectory (never kill dedicated servers or another instance).
    const processes = await getGameProcesses()
    const matched = processes.filter(
      (p) => p.options.gameDirectory === targetPath && p.options.side !== 'server',
    )
    let killedAny = false
    let firstError: unknown
    for (const p of matched) {
      try {
        await killProcess(p.pid, true)
        killedAny = true
      } catch (err) {
        firstError ??= err
      }
    }
    // Only abort the launch pipeline if the target itself is the currently selected instance.
    if (currentInstance.value?.path === targetPath && isLaunching(targetPath)) {
      if (!cancelCommandLaunch(targetPath)) abortJavaLaunch()
    }
    if (killedAny) {
      notify({
        level: 'warning',
        title: t('bigPicture.gameKilled'),
        body: t('bigPicture.gameKilledBody'),
      })
    } else if (firstError) {
      notify({
        level: 'error',
        title: t('bigPicture.stopGameFailed'),
        body: firstError instanceof Error ? firstError.message : String(firstError),
      })
    }
  } catch (err: any) {
    console.error('Failed to kill game:', err)
    notify({
      level: 'error',
      title: t('bigPicture.stopGameFailed'),
      body: err?.message || String(err),
    })
  } finally {
    killingPaths.delete(targetPath)
  }
}

function onGamepadForceKill() {
  if (primaryRunningInstance.value) {
    void forceKillInstance(primaryRunningInstance.value.path)
  } else if (currentInstance.value?.path && isRunning(currentInstance.value.path)) {
    void forceKillInstance(currentInstance.value.path)
  }
}

const isBedrock = computed(() => currentInstance.value?.edition === 'bedrock')
const gameProfileName = computed(() => gameProfile.value.name || userProfile.value?.username || '')
const avatarUrl = computed(
  () => userProfile.value?.profiles[userProfile.value?.selectedProfile]?.textures?.SKIN?.url,
)

const accountDialog = ref(false)
function openUserProfile() {
  accountDialog.value = true
}

// Navigation Tabs
type BigPictureTab = 'library' | 'discover' | 'multiplayer' | 'settings'

const tabs = computed(() => {
  const list: { id: BigPictureTab; label: string; icon: string }[] = [
    { id: 'library', label: 'bigPicture.library', icon: 'sports_esports' },
    { id: 'discover', label: 'bigPicture.discover', icon: 'explore' },
  ]
  if (!isBedrock.value) {
    list.push({ id: 'multiplayer', label: 'bigPicture.multiplayer', icon: 'hub' })
  }
  list.push({ id: 'settings', label: 'bigPicture.settings', icon: 'settings' })
  return list
})

const currentTab = ref<BigPictureTab>('library')
const multiplayerView = ref<{ onInnerTab(direction: 'prev' | 'next'): void } | null>(null)

watch(isBedrock, (bedrock) => {
  if (bedrock && currentTab.value === 'multiplayer') {
    currentTab.value = 'library'
  }
})

function hasActiveOverlay(): boolean {
  return (
    document.querySelectorAll('.v-overlay--active > .v-overlay__content, .v-dialog--active').length >
    0
  )
}

function selectTab(id: BigPictureTab) {
  if (currentTab.value !== id) {
    currentTab.value = id
    playSound('tab')
  }
}

function nextTab() {
  if (hasActiveOverlay()) return
  const list = tabs.value
  const idx = list.findIndex((t) => t.id === currentTab.value)
  if (idx === -1) {
    selectTab(list[0].id)
    return
  }
  selectTab(list[(idx + 1) % list.length].id)
}

function prevTab() {
  if (hasActiveOverlay()) return
  const list = tabs.value
  const idx = list.findIndex((t) => t.id === currentTab.value)
  if (idx === -1) {
    selectTab(list[0].id)
    return
  }
  selectTab(list[(idx - 1 + list.length) % list.length].id)
}

const currentTime = ref('')
function updateTime() {
  const options: Intl.DateTimeFormatOptions = { timeStyle: 'short' }
  if (clockFormat.value === '12h') options.hour12 = true
  else if (clockFormat.value === '24h') options.hour12 = false
  const next = getLocalDateString(Date.now(), options)
  if (next !== currentTime.value) {
    currentTime.value = next
  }
}
watch(clockFormat, updateTime)
let timeInterval: ReturnType<typeof setInterval> | null = null

// Battery status via Web Battery API (with proper listener cleanup on unmount)
const batterySupported = ref(false)
const batteryLevel = ref(100)
const batteryCharging = ref(false)
let disposeBattery: (() => void) | null = null

async function setupBattery() {
  if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
    try {
      const battery = await (navigator as any).getBattery()
      if (unmounted) return
      batterySupported.value = true
      const updateBattery = () => {
        batteryLevel.value = Math.round(battery.level * 100)
        batteryCharging.value = battery.charging
      }
      updateBattery()
      battery.addEventListener('levelchange', updateBattery)
      battery.addEventListener('chargingchange', updateBattery)
      disposeBattery = () => {
        battery.removeEventListener('levelchange', updateBattery)
        battery.removeEventListener('chargingchange', updateBattery)
      }
    } catch {}
  }
}

// Task Monitoring & Status Indicator
const { tasks } = injection(kTaskManager)
const { status: networkStatus } = injection(kNetworkStatus)
const localizeTask = useLocalizedTaskFunc()
const { onClick: onLaunchClick } = injection(kLaunchButton)

const runningTasks = computed(() => tasks.value.filter((t) => t.state === TaskState.Running))
const runningTaskCount = computed(() => runningTasks.value.length)
const activeTask = computed(() => runningTasks.value[0])

const activeTaskPercentage = computed(() => {
  if (!activeTask.value) return 0
  const total = activeTask.value.progress?.total ?? -1
  const current = activeTask.value.progress?.progress ?? 0
  if (total <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((current / total) * 100)))
})

const activeTaskSummary = computed(() => {
  if (!activeTask.value) return ''
  const loc = localizeTask(activeTask.value)
  const speed = networkStatus.value?.downloadSpeed
  const speedStr = speed && speed > 0 ? ` · ${getExpectedSpeed(speed)}` : ''
  if (activeTaskPercentage.value > 0) {
    return `${loc.title} (${activeTaskPercentage.value}%${speedStr})`
  }
  return loc.title + speedStr
})

// Single-hosted Dialogs & Drawers
const controllerPickerDialog = ref(false)
const lastMultiControllerKey = ref('')
watch(
  () => connectedGamepads.value.map((g) => g.index).join(','),
  (key) => {
    if (connectedGamepads.value.length >= 2) {
      if (key && key !== lastMultiControllerKey.value) {
        lastMultiControllerKey.value = key
        controllerPickerDialog.value = true
      }
    } else {
      lastMultiControllerKey.value = ''
    }
  },
  { immediate: true },
)

const newsDrawer = ref(false)
const taskDialog = ref(false)
const quickActionDialog = ref(false)
const addInstanceDialog = ref(false)
const instanceSettingsDialog = ref(false)
const modsDrawer = ref(false)
const backgroundDialog = ref(false)
const helpDialog = ref(false)
const feedbackDialog = ref(false)
const bgConfigVersion = ref(0)
const marketCategory = ref<BigPictureMarketCategory>('modpack')

function onQuickAction(id: BigPictureQuickActionId) {
  switch (id) {
    case 'launch':
      if (currentInstance.value?.path) {
        onLaunchClick()
      }
      break
    case 'add-instance':
      addInstanceDialog.value = true
      break
    case 'tasks':
      taskDialog.value = true
      break
    case 'mods':
      if (currentInstance.value && !isBedrock.value) {
        modsDrawer.value = true
      }
      break
    case 'instance-settings':
      if (currentInstance.value) {
        instanceSettingsDialog.value = true
      }
      break
    case 'folder':
      if (currentInstance.value?.path) {
        openDirectory(currentInstance.value.path)
      }
      break
    case 'background':
      if (currentInstance.value?.path) {
        backgroundDialog.value = true
      }
      break
    case 'account':
      accountDialog.value = true
      break
    case 'discover':
      currentTab.value = 'discover'
      break
    case 'help':
      helpDialog.value = true
      break
    case 'feedback':
      feedbackDialog.value = true
      break
    case 'ai-assistant':
      onOpenAgentChat()
      break
    case 'news':
      newsDrawer.value = true
      playSound('confirm')
      break
    case 'random-instance': {
      const list = selectableInstances.value.filter((i) => i.path !== currentInstance.value?.path)
      if (list.length > 0) {
        const picked = list[Math.floor(Math.random() * list.length)]
        switchToInstance(picked.path)
        playSound('favorite')
      }
      break
    }
    case 'switch-controller':
      controllerPickerDialog.value = true
      playSound('confirm')
      break
    case 'virtual-keyboard':
      void triggerVirtualKeyboard()
      break
    case 'toggle-fullscreen':
      toggleFullscreen()
      playSound('confirm')
      break
    case 'toggle-performance':
      performanceMode.value = !performanceMode.value
      playSound('confirm')
      break
    case 'toggle-sound':
      soundEffects.value = !soundEffects.value
      if (soundEffects.value) playSound('confirm')
      break
    case 'exit-big-picture':
      exitBigPicture()
      break
  }
}

function onBrowseMarket(cat?: BigPictureMarketCategory) {
  marketCategory.value = cat || 'modpack'
  currentTab.value = 'discover'
}

// Gamepad Context: register Big Picture input overrides
onMounted(() => {
  updateTime()
  timeInterval = setInterval(updateTime, 10000)
  void setupBattery()

  gamepad.registerContext('big-picture', {
    onCancel: () => {
      // Let Vuetify close whichever dialog/menu/nested modal is actually topmost.
      if (hasActiveOverlay()) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        return
      }
      if (currentTab.value !== 'library') {
        currentTab.value = 'library'
      }
    },
    onActionX: () => {
      if (hasActiveOverlay()) return
      if (currentTab.value === 'library' && currentInstance.value) {
        instanceSettingsDialog.value = true
      }
    },
    onActionY: () => {
      if (hasActiveOverlay()) return
      if (currentTab.value === 'library' && currentInstance.value?.path) {
        openDirectory(currentInstance.value.path)
      }
    },
    onMenu: () => {
      if (quickActionDialog.value) {
        quickActionDialog.value = false
      } else if (!hasActiveOverlay()) {
        quickActionDialog.value = true
      }
    },
    onSelect: () => {
      if (taskDialog.value) {
        taskDialog.value = false
      } else if (!hasActiveOverlay()) {
        taskDialog.value = true
      }
    },
    onHelp: () => {
      if (helpDialog.value) {
        helpDialog.value = false
      } else if (!hasActiveOverlay()) {
        helpDialog.value = true
      }
    },
    onFeedback: () => {
      if (feedbackDialog.value) {
        feedbackDialog.value = false
      } else if (!hasActiveOverlay()) {
        feedbackDialog.value = true
      }
    },
    onKeyboard: () => {
      void triggerVirtualKeyboard()
    },
    onInnerTab: (direction) => {
      if (currentTab.value === 'multiplayer' && !hasActiveOverlay()) {
        multiplayerView.value?.onInnerTab(direction)
      }
    },
    onTab: (direction) => {
      if (direction === 'next') nextTab()
      else prevTab()
    },
  })
})

onUnmounted(() => {
  unmounted = true
  if (timeInterval) clearInterval(timeInterval)
  disposeBattery?.()
  disposeBattery = null
  unregisterVirtualKeyboard()
  gamepad.unregisterContext('big-picture')
})

// Keyboard navigation listener:
// - Escape: Vuetify closes active dialogs/menus on its own; only return to Library when no overlay is open.
// - Configured Quick Action shortcut (default Ctrl/Cmd+Shift+C): toggle Big Picture Quick Menu.
// - F11: toggle fullscreen (matches Help documentation).
function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (hasActiveOverlay()) {
      return
    }
    if (currentTab.value !== 'library') {
      currentTab.value = 'library'
    }
    return
  }

  const configuredShortcut = settingsState.value?.quickActionShortcut ?? ''
  const parsed = parseShortcut(configuredShortcut)
  if (matchShortcut(e, parsed)) {
    const target = e.target as HTMLElement | null
    const isInput =
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    const isFuncKey = /^f[1-9][0-2]?$/i.test(parsed.key)
    const hasModifier =
      parsed.ctrl || parsed.shift || parsed.alt || parsed.meta || parsed.cmdOrCtrl
    if (isInput && !hasModifier && !isFuncKey) {
      return
    }
    e.preventDefault()
    if (quickActionDialog.value) {
      quickActionDialog.value = false
    } else if (!hasActiveOverlay()) {
      quickActionDialog.value = true
    }
    return
  }

  if (e.key === 'F11') {
    e.preventDefault()
    toggleFullscreen()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('focusin', handleFocusIn)
  window.addEventListener('gamepad-force-kill', onGamepadForceKill)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('focusin', handleFocusIn)
  window.removeEventListener('gamepad-force-kill', onGamepadForceKill)
})
</script>
