<template>
  <div class="bp-container" data-testid="big-picture-container">
    <!-- Ambient intro cinematic burst -->
    <div class="bp-intro-flash" />

    <!-- Top Header -->
    <header class="bp-header">
      <div class="bp-brand">
        <div class="bp-logo-icon">
          <v-icon size="22" color="primary">videogame_asset</v-icon>
        </div>
        <span class="bp-title">XMCL</span>
        <span class="bp-tag">{{ t('bigPicture.title') }}</span>
      </div>

      <!-- Navigation Tabs -->
      <nav class="bp-nav" role="tablist">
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
          @click="currentTab = tab.id"
          @keydown.enter.prevent="currentTab = tab.id"
        >
          <v-icon size="18">{{ tab.icon }}</v-icon>
          <span>{{ t(tab.label) }}</span>
        </button>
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

        <!-- Quick Action (Menu) -->
        <button
          type="button"
          class="bp-header-btn"
          tabindex="0"
          data-gamepad-focusable
          :title="`${t('bigPicture.quickMenu')} (${menuLabel})`"
          :aria-label="t('bigPicture.quickMenu')"
          @click="quickActionDialog = true"
        >
          <v-icon size="18" color="warning">bolt</v-icon>
          <span class="text-xs font-semibold">{{ t('bigPicture.quickMenu') }}</span>
        </button>

        <!-- Tasks Manager -->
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

          <span class="text-xs font-semibold">
            <template v-if="runningTaskCount > 0">
              <span class="hidden md:inline">{{ activeTaskSummary }}</span>
              <span class="md:hidden">{{ activeTaskPercentage }}%</span>
            </template>
            <template v-else>
              <span>{{ t('task.name', 2) }}</span>
            </template>
          </span>

          <!-- Animated bottom progress line -->
          <div
            v-if="runningTaskCount > 0"
            class="absolute bottom-0 left-0 h-[2px] bg-primary transition-all duration-300 shadow-[0_0_8px_rgba(var(--v-theme-primary),0.8)]"
            :style="{ width: `${activeTaskPercentage}%` }"
          />
        </button>

        <!-- Help & Gamepad Guide -->
        <button
          type="button"
          class="bp-header-btn"
          tabindex="0"
          data-gamepad-focusable
          :title="`${t('help')} (L3)`"
          :aria-label="t('help')"
          @click="helpDialog = true"
        >
          <v-icon size="18">quiz</v-icon>
        </button>

        <!-- Feedback & Bugs -->
        <button
          type="button"
          class="bp-header-btn"
          tabindex="0"
          data-gamepad-focusable
          :title="t('feedback.name')"
          :aria-label="t('feedback.name')"
          @click="feedbackDialog = true"
        >
          <v-icon size="18">bug_report</v-icon>
        </button>

        <!-- On-Screen Virtual Keyboard -->
        <button
          v-if="gamepadConnected || isSteamDeck"
          type="button"
          class="bp-header-btn"
          tabindex="0"
          data-gamepad-focusable
          :title="`${t('bigPicture.virtualKeyboard')} (R3)`"
          :aria-label="t('bigPicture.virtualKeyboard')"
          @click="() => triggerVirtualKeyboard()"
        >
          <v-icon size="18">keyboard</v-icon>
        </button>

        <!-- Battery (if supported) -->
        <div
          v-if="batterySupported"
          class="bp-indicator"
          :title="`${t('bigPicture.battery')}: ${batteryLevel}%${batteryCharging ? ` (${t('bigPicture.charging')})` : ''}`"
        >
          <v-icon size="18" :color="batteryCharging ? 'warning' : 'white'">
            {{ batteryCharging ? 'battery_charging_full' : 'battery_full' }}
          </v-icon>
          <span class="text-xs font-semibold">{{ batteryLevel }}%</span>
        </div>

        <!-- Clock -->
        <div class="bp-clock">
          {{ currentTime }}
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
        <BigPictureMultiplayer v-else-if="currentTab === 'multiplayer'" />
        <BigPictureSettings v-else-if="currentTab === 'settings'" />
      </transition>
    </main>

    <!-- Single-hosted Shell Dialogs & Drawers -->
    <BigPictureAccountDialog v-model="accountDialog" />
    <BigPictureHelpDialog v-model="helpDialog" />
    <BigPictureFeedbackDialog v-model="feedbackDialog" />
    <BigPictureTaskDialog v-model="taskDialog" />
    <BigPictureQuickActionDialog v-model="quickActionDialog" @action="onQuickAction" />
    <BigPictureAddInstanceDialog v-model="addInstanceDialog" />
    <BigPictureInstanceSettingsDialog
      v-model="instanceSettingsDialog"
      :instance-name="currentInstanceDisplayName"
    />
    <BigPictureModsDrawer v-model="modsDrawer" @browse-market="onBrowseMarket('mod')" />
    <BigPictureBackgroundDialog
      v-model="backgroundDialog"
      :instance-path="currentInstance?.path || ''"
      :instance-name="currentInstanceDisplayName"
      @change="bgConfigVersion++"
    />

    <!-- Bottom Action Legend Bar (shown only when gamepad is active: connected & enabled) -->
    <footer v-if="gamepadActive" class="bp-footer">
      <div class="bp-footer-left flex items-center gap-4 min-w-0">
        <!-- Controller Status Badge at Bottom Left -->
        <div class="bp-controller-badge shrink-0" :title="gamepadName || t('gamepad.connected')">
          <div class="bp-controller-badge-icon">
            <v-icon size="16" color="primary">sports_esports</v-icon>
          </div>
          <span class="bp-controller-badge-name">
            {{ gamepadName || t('gamepad.connected') }}
          </span>
        </div>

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
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BaseServiceKey, LaunchServiceKey, BedrockServiceKey, TaskState } from '@xmcl/runtime-api'
import { useService } from '@/composables/service'
import { useBigPicture } from '@/composables/bigPicture'
import { useGamepad } from '@/composables/gamepad'
import { kUserContext } from '@/composables/user'
import { kInstance } from '@/composables/instance'
import { kInstances } from '@/composables/instances'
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
import BigPictureLibrary from './BigPictureLibrary.vue'
import BigPictureMarket, { type BigPictureMarketCategory } from './BigPictureMarket.vue'
import BigPictureMultiplayer from './BigPictureMultiplayer.vue'
import BigPictureSettings from './BigPictureSettings.vue'
import BigPictureHelpDialog from './BigPictureHelpDialog.vue'
import BigPictureFeedbackDialog from './BigPictureFeedbackDialog.vue'
import BigPictureAccountDialog from './BigPictureAccountDialog.vue'
import BigPictureTaskDialog from './BigPictureTaskDialog.vue'
import BigPictureQuickActionDialog, { type BigPictureQuickActionId } from './BigPictureQuickActionDialog.vue'
import BigPictureAddInstanceDialog from './BigPictureAddInstanceDialog.vue'
import BigPictureInstanceSettingsDialog from './BigPictureInstanceSettingsDialog.vue'
import BigPictureModsDrawer from './BigPictureModsDrawer.vue'
import BigPictureBackgroundDialog from './BigPictureBackgroundDialog.vue'
import './bigPicture.css'

const { t } = useI18n()
const { exitBigPicture, toggleFullscreen, registerVirtualKeyboardHandler } = useBigPicture()
const gamepad = useGamepad()
const { state: settingsState } = injection(kSettingsState)

const { showVirtualKeyboard, getEnvironment, openDirectory } = useService(BaseServiceKey)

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
const autoOpenKeyboard = gamepad.autoOpenKeyboard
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
const { isRunning, isLaunching } = injection(kInstanceLaunchCoordinator)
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
      abortJavaLaunch()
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

function nextTab() {
  if (hasActiveOverlay()) return
  const list = tabs.value
  const idx = list.findIndex((t) => t.id === currentTab.value)
  if (idx === -1) {
    currentTab.value = list[0].id
    return
  }
  currentTab.value = list[(idx + 1) % list.length].id
}

function prevTab() {
  if (hasActiveOverlay()) return
  const list = tabs.value
  const idx = list.findIndex((t) => t.id === currentTab.value)
  if (idx === -1) {
    currentTab.value = list[0].id
    return
  }
  currentTab.value = list[(idx - 1 + list.length) % list.length].id
}

// Clock
const currentTime = ref('')
function updateTime() {
  currentTime.value = getLocalDateString(Date.now(), { timeStyle: 'short' })
}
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
  timeInterval = setInterval(updateTime, 1000)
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
