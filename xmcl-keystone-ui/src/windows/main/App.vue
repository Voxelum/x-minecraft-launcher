<template>
  <v-app
    v-if="!showSetup"
    class="h-full max-h-screen overflow-hidden select-none"
    :class="{ dark: isDark }"
  >
    <AppBackground class="launcher-background" />
    <AppSystemBar
      v-if="!isBigPicture"
      class="main-system-bar"
      back
      :sidebar-left="classicSidebarLeft"
      :sidebar-width="classicSidebarWidth"
    />
    <div
      v-show="!isBigPicture"
      class="app-layout flex-grow relative flex overflow-auto"
      :class="[
        layoutClasses,
        {
          'workspace-side-panel-aligned':
            sidebarPosition === 'left' ||
            (sidebarStyle === 'classic' && sidebarPosition === 'right'),
          'classic-sidebar-right': sidebarStyle === 'classic' && sidebarPosition === 'right',
        },
      ]"
    >
      <AppSideBarClassic v-if="sidebarStyle === 'classic'" />
      <AppSideBarNotch v-else />
      <main
        class="relative flex max-h-full flex-1 flex-col overflow-auto"
        :class="[
          mainClasses,
          { 'content-left-inset': sidebarStyle === 'notch' || sidebarPosition === 'right' },
        ]"
      >
        <router-view v-slot="{ Component }">
          <transition name="fade-transition" mode="out-in">
            <component :is="Component" class="z-2" />
          </transition>
        </router-view>
      </main>
    </div>
    <AppContextMenu :class="{ 'workspace-side-panel-attached': hasAttachedWorkspacePanel }" />
    <AppNotifier />
    <AgentBubbleOverlay v-if="!isBigPicture" />
    <AppOmniDialog :agent-enabled="true" />
    <AppAddInstanceDialog />
    <AppGameExitDialog />
    <SimpleDialog
      v-if="aotDialog"
      :model-value="true"
      :width="480"
      :title="aotDialog.title"
      :confirm="aotDialog.confirm"
      :confirm-icon="aotDialog.icon"
      :color="aotDialog.color"
      @update:model-value="aotPrompt = undefined"
      @confirm="confirmAot"
    >
      {{ aotDialog.message }}
    </SimpleDialog>
    <AppUnauthenticatedWarningDialog />
    <AppMultiplayerLoginDialog />
    <AppImageDialog />
    <InstanceScreenshots />
    <AppSharedTooltip />
    <UserProfileDialog :value="userProfileDialogShown" @input="userProfileDialogShown = $event" />
    <component
      :is="lazyDialogComponents[name]"
      v-for="name in retainedDialogs"
      :key="name"
      @vue:mounted="onLazyDialogMounted(name)"
      @after-leave="onLazyDialogAfterLeave(name)"
    />
    <HomeLogDialog />
    <AppSideBarGroupSettingDialog :default-color="defaultColor" />
    <AppSideBarAutoGroupDialog />
    <AppGamepadPrompt />
    <transition name="bp-mode">
      <AppBigPictureView v-if="isBigPicture" />
    </transition>
  </v-app>
  <v-app v-else class="h-full max-h-screen overflow-hidden" :class="{ dark: isDark }">
    <AppSystemBar no-user no-task />
    <div class="app-layout relative flex min-h-0 flex-1 overflow-hidden">
      <Setup @ready="onReady" />
    </div>
    <UserProfileDialog :value="userProfileDialogShown" @input="userProfileDialogShown = $event" />
    <component
      :is="lazyDialogComponents[name]"
      v-for="name in retainedDialogs"
      :key="name"
      @vue:mounted="onLazyDialogMounted(name)"
      @after-leave="onLazyDialogAfterLeave(name)"
    />
    <AppGamepadPrompt />
  </v-app>
</template>

<script lang="ts" setup>
import '@/assets/common.css'
import AgentBubbleOverlay from '@/components/AgentBubbleOverlay.vue'
import AppImageDialog from '@/components/AppImageDialog.vue'
import InstanceScreenshots from '@/views/InstanceScreenshots.vue'
import AppSharedTooltip from '@/components/AppSharedTooltip.vue'
import { useAuthProfileImportNotification } from '@/composables/authProfileImport'
import { useAgentChatHotkey } from '@/composables/agentChat'
import { kAgent, installAgentDevLauncher, useAgent } from '@/composables/agent'
import { useAgentRendererBridge } from '@/composables/agent/rendererBridge'
import { useCommandPaletteHotkey } from '@/composables/commandPalette'
import { kDialogModel, useRetainedDialogs } from '@/composables/dialog'
import { useDefaultErrorHandler } from '@/composables/errorHandler'
import { kInstance } from '@/composables/instance'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import SimpleDialog from '@/components/SimpleDialog.vue'
import {
  kInstanceLaunchCoordinator,
  useInstanceLaunchCoordinator,
} from '@/composables/instanceLaunchCoordinator'
import { kLaunchButton, useLaunchButton } from '@/composables/launchButton'
import { kLocalizedContent, useLocalizedContentControl } from '@/composables/localizedContent'
import { useNotifier } from '@/composables/notifier'
import { kCompact } from '@/composables/scrollTop'
import { kSettingsState } from '@/composables/setting'
import { kTheme } from '@/composables/theme'
import { kTutorial } from '@/composables/tutorial'
import { kInFocusMode, useInstanceFocusMode } from '@/composables/uiLayout'
import { getClassicSidebarWidth, kSidebarSettings, useSidebarSettings } from '@/composables/sidebarSettings'
import { injection } from '@/util/inject'
import AppAddInstanceDialog from '@/views/AppAddInstanceDialog.vue'
import AppBackground from '@/views/AppBackground.vue'
import AppOmniDialog from '@/views/AppOmniDialog.vue'
import AppContextMenu from '@/views/AppContextMenu.vue'
import AppGameExitDialog from '@/views/AppGameExitDialog.vue'
import AppMultiplayerLoginDialog from '@/views/AppMultiplayerLoginDialog.vue'
import AppUnauthenticatedWarningDialog from '@/views/AppUnauthenticatedWarningDialog.vue'
import UserProfileDialog from '@/components/UserProfileDialog.vue'
import AppNotifier from '@/views/AppNotifier.vue'
import AppSideBarClassic from '@/views/AppSideBarClassic.vue'
import AppSideBarNotch from '@/views/AppSideBarNotch.vue'
import AppSystemBar from '@/views/AppSystemBar.vue'
import Setup from '@/views/Setup.vue'
import { useLocalStorage, useMediaQuery } from '@vueuse/core'
import { kInstanceLauncher, useInstanceLauncher } from '@/composables/instanceLauncher'
import { kMinecraftFriends, useMinecraftFriendsImpl } from '@/composables/minecraftFriends'
import { useUserMenuControl } from '@/composables/userMenu'
import { UserSkinRenderPaused } from '@/composables/userSkin'
import AppSideBarGroupSettingDialog from '@/views/AppSideBarGroupSettingDialog.vue'
import AppSideBarAutoGroupDialog from '@/views/AppSideBarAutoGroupDialog.vue'
import AppGamepadPrompt from '@/views/AppGamepadPrompt.vue'
import AppBigPictureView from '@/views/AppBigPictureView.vue'
import HomeLogDialog from '@/views/HomeLogDialog.vue'
import { kBigPicture } from '@/composables/bigPicture'
import { useInstanceGroupDefaultColor } from '@/composables/instanceGroup'
import { kMultiplayerEntry, useMultiplayerEntry } from '@/composables/multiplayerEntry'
import { useModpackUrlPaste } from '@/composables/modpackPaste'
import { useFocusClipboardHandlers } from '@/composables/focusClipboard'

const lazyDialogComponents = {
  task: defineAsyncComponent(() => import('@/views/AppTaskDialog.vue')),
  feedback: defineAsyncComponent(() => import('@/views/AppFeedbackDialog.vue')),
  'share-instance': defineAsyncComponent(() => import('@/views/AppShareInstanceDialog.vue')),
  'share-profile': defineAsyncComponent(() => import('@/views/AppShareProfileDialog.vue')),
  'import-url-dialog': defineAsyncComponent(() => import('@/views/AppImportUrlDialog.vue')),
  'delete-instance': defineAsyncComponent(() => import('@/views/AppInstanceDeleteDialog.vue')),
  'launch-blocked': defineAsyncComponent(() => import('@/views/AppLaunchBlockedDialog.vue')),
  InstanceInstallSkipDialog: defineAsyncComponent(() => import('@/views/AppInstallSkipDialog.vue')),
  'modpack-update-or-create': defineAsyncComponent(
    () => import('@/views/AppModpackUpdateDialog.vue'),
  ),
  'instance-server-edit': defineAsyncComponent(
    () => import('@/views/AppAddOrEditServerDialog.vue'),
  ),
  'migrate-wizard': defineAsyncComponent(() => import('@/views/AppMigrateWizardDialog.vue')),
  'minecraft-friends': defineAsyncComponent(() => import('@/views/AppMinecraftFriendsDialog.vue')),
  'mod-group-select': defineAsyncComponent(() => import('@/views/ModGroupSelectDialog.vue')),
  'modrinth-login': defineAsyncComponent(() => import('@/views/AppModrinthLoginDialog.vue')),
  'modrinth-project-create': defineAsyncComponent(
    () => import('@/views/AppModrinthProjectCreateDialog.vue'),
  ),
  'modrinth-project-bind': defineAsyncComponent(
    () => import('@/views/AppModrinthProjectBindDialog.vue'),
  ),
  'modrinth-version-publish': defineAsyncComponent(
    () => import('@/views/AppModrinthVersionPublishDialog.vue'),
  ),
  'java-update': defineAsyncComponent(() => import('@/views/AppJavaUpdateDialog.vue')),
  'shaderpack-lang-translate': defineAsyncComponent(
    () => import('@/views/ShaderPackLangTranslateDialog.vue'),
  ),
  'instance-repair': defineAsyncComponent(() => import('@/views/AppInstanceRepairDialog.vue')),
}

const showSetup = ref(location.search.indexOf('bootstrap') !== -1)
const { state } = injection(kSettingsState)
const dialogModel = injection(kDialogModel)
const {
  dialogs: retainedDialogs,
  onMounted: onLazyDialogMounted,
  onAfterLeave: onLazyDialogAfterLeave,
} = useRetainedDialogs(
  computed(() => dialogModel.current.value.dialog),
  lazyDialogComponents,
)
const developerMode = computed(() => state.value?.developerMode ?? false)

const bigPicture = injection(kBigPicture)
const { isBigPicture } = bigPicture

provide('streamerMode', useLocalStorage('streamerMode', false, { writeDefaults: false }))
provide(kLocalizedContent, useLocalizedContentControl())
provide(kInstanceLauncher, useInstanceLauncher())
provide(kMinecraftFriends, useMinecraftFriendsImpl())

// Agent must run in App.vue (not Context.ts) because its tool factory
// injects kInstance/kInstanceMods/... which are provided by Context itself,
// and `inject` only resolves on descendants.
const agent = useAgent()
provide(kAgent, agent)
useAgentRendererBridge()
// Keep the window.__xmcl_agent debug surface restricted to developer mode.
installAgentDevLauncher(agent, developerMode)

// User profile dialog — moved from AppSystemBarUserMenu to App root
const userMenu = useUserMenuControl()
const userProfileDialogShown = userMenu.shown
const route = useRoute()
const hasAttachedWorkspacePanel = computed(
  () => route.meta.workspaceSidePanel === true && sidebarPosition.value === 'left',
)
provide(
  UserSkinRenderPaused,
  computed(() => !userProfileDialogShown.value && route.path !== '/me'),
)

// Bind Ctrl/Cmd+Shift+C to open the command palette.
useCommandPaletteHotkey()
// Bind Ctrl/Cmd+Shift+A to open the agent chat panel.
useAgentChatHotkey()
// Allow pasting a modpack or shared profile URL anywhere in the launcher.
useModpackUrlPaste()
// Unified window-focus clipboard handler (e.g. detect copied shared profile links).
useFocusClipboardHandlers({
  isActive: () => !showSetup.value && !dialogModel.current.value.dialog,
})

const defaultColor = useInstanceGroupDefaultColor()

const { path } = injection(kInstance)
const { t } = useI18n()
const { aotPrompt, confirmAot } = injection(kInstanceLaunch)
const aotDialog = computed(() => {
  switch (aotPrompt.value) {
    case 'train':
      return {
        title: t('aot.enable'), message: t('aotControls.train'),
        confirm: t('launch.launch'), icon: 'play_arrow', color: 'primary',
      }
    case 'cancel':
      return {
        title: t('aot.cancel'), message: t('aotControls.cancel'),
        confirm: t('aot.cancel'), icon: 'stop', color: 'warning',
      }
    case 'force':
      return {
        title: t('launch.forceKill'), message: t('aot.force'),
        confirm: t('launch.forceKill'), icon: 'stop_circle', color: 'error',
      }
  }
})
const isLessThan490px = useMediaQuery('(max-height: 570px)')
provide(kInFocusMode, useInstanceFocusMode(path, isLessThan490px))

provide(kLaunchButton, useLaunchButton())
provide(kInstanceLaunchCoordinator, useInstanceLaunchCoordinator())
provide(kMultiplayerEntry, useMultiplayerEntry())

const sidebarSettings = useSidebarSettings()
provide(kSidebarSettings, sidebarSettings)
const sidebarPosition = computed(() => sidebarSettings.position.value)
const sidebarStyle = computed(() => sidebarSettings.style.value)
const classicSidebarLeft = computed(
  () => sidebarStyle.value === 'classic' && sidebarPosition.value === 'left',
)
const classicSidebarWidth = computed(() =>
  getClassicSidebarWidth(sidebarSettings.iconSize.value, sidebarSettings.compact.value),
)
const layoutClasses = computed(() => ({
  'flex-row': sidebarPosition.value === 'left' || sidebarPosition.value === 'right',
  'flex-col': sidebarPosition.value === 'top' || sidebarPosition.value === 'bottom',
  'flex-row-reverse': sidebarPosition.value === 'right',
  'flex-col-reverse': sidebarPosition.value === 'bottom',
}))

const mainClasses = computed(() => ({
  'inset-y-0': sidebarPosition.value === 'left' || sidebarPosition.value === 'right',
  'inset-x-0': sidebarPosition.value === 'top' || sidebarPosition.value === 'bottom',
}))

const compact = ref(false)
provide(kCompact, compact)

const { dark } = injection(kTheme)

watch(
  dark,
  (newVal) => {
    state.value?.themeSet(newVal === 'system' ? newVal : newVal ? 'dark' : 'light')
  },
  { immediate: true },
)

const tutor = injection(kTutorial)
// Set theme and start tutorial
const onReady = async (data: any) => {
  await nextTick()
  showSetup.value = false
  await nextTick()
  bigPicture.flushPendingBigPicture()
  if (state.value) {
    state.value.themeSet(data.theme)
  } else {
    const unwatch = watch(state, (state) => {
      if (state) {
        state.themeSet(data.theme)
      }
      unwatch()
    })
  }
  tutor.start()
}

// color theme sync
const { isDark } = injection(kTheme)

// Notifier
const { notify } = useNotifier()
useDefaultErrorHandler(notify)
useAuthProfileImportNotification(notify)
</script>

<style scoped>
.main-system-bar {
  flex-shrink: 0;
  border-bottom: 1px solid var(--color-border, rgba(255, 255, 255, 0.12));
  background: var(--color-appbar-bg) !important;
}

.content-left-inset {
  padding-left: 4px;
}

.clip-head {
  clip-path: inset(0px 30px 30px 0px) !important;
  width: 64px;
  height: auto;
  /*to preserve the aspect ratio of the image*/
}

.v-input__icon--prepend {
  margin-right: 7px;
}

img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.workspace-side-panel-aligned :deep(.me-profile-panel-container) {
  padding-left: 0;
}

.classic-sidebar-right :deep(.multiplayer-desktop .desktop-main) {
  padding-right: 0;
}
</style>
