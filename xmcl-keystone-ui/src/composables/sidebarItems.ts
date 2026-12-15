import { useAgentChatEntry, useAgentChatStatus } from '@/composables/agentChat'
import { kBigPicture } from '@/composables/bigPicture'
import { useCommandPaletteVisible } from '@/composables/commandPalette'
import { ContextMenuItem } from '@/composables/contextMenu'
import { useDialog } from '@/composables/dialog'
import { kInstance } from '@/composables/instance'
import { kInstanceLaunchCoordinator } from '@/composables/instanceLaunchCoordinator'
import { kLaunchButton } from '@/composables/launchButton'
import { kMultiplayerEntry } from '@/composables/multiplayerEntry'
import { useService } from '@/composables/service'
import { kSettingsState } from '@/composables/setting'
import { SidebarItemId, SidebarSection, useInjectSidebarSettings } from '@/composables/sidebarSettings'
import { kTaskManager } from '@/composables/taskManager'
import { injection } from '@/util/inject'
import { BaseServiceKey, TaskState } from '@xmcl/runtime-api'
import { Ref } from 'vue'

export function useSidebarItemDragDrop(
  reorderItem: (sourceId: SidebarItemId, targetId: SidebarItemId | null, targetSection: SidebarSection) => void,
  locked?: Ref<boolean>,
) {
  const draggingItemId = ref<SidebarItemId | null>(null)
  const dragOverId = ref<SidebarItemId | null>(null)

  const onItemDragStart = (id: SidebarItemId, event?: DragEvent) => {
    if (locked?.value) return
    draggingItemId.value = id
    event?.dataTransfer?.setData('text/sidebar-item', id)
    if (event?.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
    }
  }

  const onItemDragOver = (id: SidebarItemId) => {
    if (!draggingItemId.value || draggingItemId.value === id) return
    dragOverId.value = id
  }

  const onItemDragLeave = (id: SidebarItemId) => {
    if (dragOverId.value === id) {
      dragOverId.value = null
    }
  }

  const onItemDrop = (targetId: SidebarItemId, section: SidebarSection) => {
    if (draggingItemId.value && draggingItemId.value !== targetId) {
      reorderItem(draggingItemId.value, targetId, section)
    }
    draggingItemId.value = null
    dragOverId.value = null
  }

  const onDropToSection = (section: SidebarSection) => {
    if (draggingItemId.value) {
      reorderItem(draggingItemId.value, null, section)
    }
    draggingItemId.value = null
    dragOverId.value = null
  }

  const onItemDragEnd = () => {
    draggingItemId.value = null
    dragOverId.value = null
  }

  return {
    draggingItemId,
    dragOverId,
    onItemDragStart,
    onItemDragOver,
    onItemDragLeave,
    onItemDrop,
    onDropToSection,
    onItemDragEnd,
  }
}

export type SidebarItemCategory = 'navigation' | 'instance' | 'utility'

export interface SidebarItemMeta {
  id: SidebarItemId
  icon: string
  label: () => string
  category: SidebarItemCategory
  to?: string
  testId?: string
  domId?: string
  isCore?: boolean
  defaultSection: SidebarSection
  active?: () => boolean
  action?: () => void
}

export const SIDEBAR_ITEM_ICONS: Record<SidebarItemId, string> = {
  myStuff: 'person',
  store: 'store',
  serverCatalog: 'dns',
  agent: 'smart_toy',
  autoGroup: 'sort',
  multiplayer: 'hub',
  settings: 'settings',
  quickLaunch: 'play_arrow',
  mods: 'extension',
  resourcePacks: 'palette',
  shaderPacks: 'wb_sunny',
  saves: 'map',
  blueprints: 'architecture',
  instanceSettings: 'tune',
  openFolder: 'folder_open',
  tasks: 'assignment',
  logs: 'subtitles',
  screenshots: 'photo_camera',
  friends: 'people',
  bigPicture: 'sports_esports',
  commandPalette: 'search',
}

export function useSidebarItemCatalog() {
  const { t, te } = useI18n()
  const route = useRoute()
  const { state } = injection(kSettingsState)
  const { path: instancePath } = injection(kInstance)
  const { request: openMultiplayer } = injection(kMultiplayerEntry)
  const { openDirectory } = useService(BaseServiceKey)
  const bigPicture = injection(kBigPicture)
  const { tasks } = injection(kTaskManager)
  const { onClick: onLaunchClick } = injection(kLaunchButton)
  const { isLaunching, isRunning } = injection(kInstanceLaunchCoordinator)
  const { open: openAgent } = useAgentChatEntry()
  const agentChatStatus = useAgentChatStatus()
  const paletteVisible = useCommandPaletteVisible()
  const { show: showTasks } = useDialog('task')
  const { show: showLogs } = useDialog('log')
  const { show: showScreenshots } = useDialog('screenshots')
  const { show: showFriends } = useDialog('minecraft-friends')
  const { show: showAutoGroup } = useDialog('auto-group-instances')

  const agentRunningInBackground = computed(() => agentChatStatus.running.value && !agentChatStatus.shown.value)
  const agentConfirmationPending = agentChatStatus.confirmationPending
  const hasUpdateBadge = computed(() => state.value?.updateStatus !== 'none')
  const activeTaskCount = computed(() =>
    tasks.value.reduce((count, task) => (task.state === TaskState.Running ? count + 1 : count), 0),
  )
  const isActiveInstanceLaunching = computed(() => Boolean(instancePath.value && isLaunching(instancePath.value)))
  const isActiveInstanceRunning = computed(() => Boolean(instancePath.value && isRunning(instancePath.value)))

  const catalog: Record<SidebarItemId, SidebarItemMeta> = {
    myStuff: {
      id: 'myStuff',
      icon: SIDEBAR_ITEM_ICONS.myStuff,
      label: () => t('myStuff'),
      category: 'navigation',
      to: '/me',
      testId: 'nav-accounts',
      domId: 'my-stuff-button',
      isCore: true,
      defaultSection: 'top',
    },
    store: {
      id: 'store',
      icon: SIDEBAR_ITEM_ICONS.store,
      label: () => t('store.name', 2),
      category: 'navigation',
      to: '/store',
      testId: 'nav-store',
      isCore: true,
      defaultSection: 'top',
    },
    serverCatalog: {
      id: 'serverCatalog',
      icon: SIDEBAR_ITEM_ICONS.serverCatalog,
      label: () => te('serverCatalog.title') ? t('serverCatalog.title') : 'Servers',
      category: 'navigation',
      to: '/servers',
      testId: 'nav-servers',
      isCore: true,
      defaultSection: 'top',
    },
    agent: {
      id: 'agent',
      icon: SIDEBAR_ITEM_ICONS.agent,
      label: () => agentConfirmationPending.value
        ? `${t('agent.title')}: ${t('agent.confirmPending')}`
        : t('agent.title'),
      category: 'utility',
      testId: 'nav-agent',
      isCore: true,
      defaultSection: 'top',
      action: openAgent,
    },
    autoGroup: {
      id: 'autoGroup',
      icon: SIDEBAR_ITEM_ICONS.autoGroup,
      label: () => t('instanceAutoGroup.title'),
      category: 'utility',
      testId: 'auto-group-instances',
      domId: 'auto-group-button',
      isCore: true,
      defaultSection: 'bottom',
      action: () => showAutoGroup(),
    },
    multiplayer: {
      id: 'multiplayer',
      icon: SIDEBAR_ITEM_ICONS.multiplayer,
      label: () => t('multiplayer.togetherName'),
      category: 'navigation',
      testId: 'nav-multiplayer',
      isCore: true,
      defaultSection: 'bottom',
      active: () => route.path === '/multiplayer',
      action: openMultiplayer,
    },
    settings: {
      id: 'settings',
      icon: SIDEBAR_ITEM_ICONS.settings,
      label: () => t('setting.name', 2),
      category: 'navigation',
      to: '/setting',
      testId: 'nav-settings',
      isCore: true,
      defaultSection: 'bottom',
    },
    quickLaunch: {
      id: 'quickLaunch',
      icon: SIDEBAR_ITEM_ICONS.quickLaunch,
      label: () => t('launch.launch'),
      category: 'instance',
      defaultSection: 'middle',
      active: () => isActiveInstanceRunning.value,
      action: () => {
        void onLaunchClick()
      },
    },
    mods: {
      id: 'mods',
      icon: SIDEBAR_ITEM_ICONS.mods,
      label: () => t('mod.name', 2),
      category: 'instance',
      to: '/mods',
      defaultSection: 'middle',
    },
    resourcePacks: {
      id: 'resourcePacks',
      icon: SIDEBAR_ITEM_ICONS.resourcePacks,
      label: () => t('resourcepack.name', 2),
      category: 'instance',
      to: '/resourcepacks',
      defaultSection: 'middle',
    },
    shaderPacks: {
      id: 'shaderPacks',
      icon: SIDEBAR_ITEM_ICONS.shaderPacks,
      label: () => t('shaderPack.name', 2),
      category: 'instance',
      to: '/shaderpacks',
      defaultSection: 'middle',
    },
    saves: {
      id: 'saves',
      icon: SIDEBAR_ITEM_ICONS.saves,
      label: () => t('save.name', 2),
      category: 'instance',
      to: '/save',
      defaultSection: 'middle',
    },
    blueprints: {
      id: 'blueprints',
      icon: SIDEBAR_ITEM_ICONS.blueprints,
      label: () => t('blueprint.name', 2),
      category: 'instance',
      to: '/blueprints',
      defaultSection: 'middle',
    },
    instanceSettings: {
      id: 'instanceSettings',
      icon: SIDEBAR_ITEM_ICONS.instanceSettings,
      label: () => t('baseSetting.title', 2),
      category: 'instance',
      to: '/base-setting',
      defaultSection: 'middle',
    },
    openFolder: {
      id: 'openFolder',
      icon: SIDEBAR_ITEM_ICONS.openFolder,
      label: () => t('instance.showInstance'),
      category: 'instance',
      defaultSection: 'middle',
      action: () => {
        if (instancePath.value) {
          openDirectory(instancePath.value)
        }
      },
    },
    tasks: {
      id: 'tasks',
      icon: SIDEBAR_ITEM_ICONS.tasks,
      label: () => t('task.manager'),
      category: 'utility',
      defaultSection: 'middle',
      action: () => showTasks(),
    },
    logs: {
      id: 'logs',
      icon: SIDEBAR_ITEM_ICONS.logs,
      label: () => t('logsCrashes.title'),
      category: 'utility',
      defaultSection: 'middle',
      action: () => showLogs(),
    },
    screenshots: {
      id: 'screenshots',
      icon: SIDEBAR_ITEM_ICONS.screenshots,
      label: () => t('screenshots.manage'),
      category: 'utility',
      defaultSection: 'middle',
      action: () => showScreenshots(),
    },
    friends: {
      id: 'friends',
      icon: SIDEBAR_ITEM_ICONS.friends,
      label: () => t('minecraftFriends.title'),
      category: 'utility',
      defaultSection: 'middle',
      action: () => showFriends(),
    },
    bigPicture: {
      id: 'bigPicture',
      icon: SIDEBAR_ITEM_ICONS.bigPicture,
      label: () => t('bigPicture.enter'),
      category: 'utility',
      defaultSection: 'middle',
      action: () => bigPicture.enterBigPicture(),
    },
    commandPalette: {
      id: 'commandPalette',
      icon: SIDEBAR_ITEM_ICONS.commandPalette,
      label: () => t('shared.search'),
      category: 'utility',
      defaultSection: 'middle',
      action: () => {
        paletteVisible.value = true
      },
    },
  }

  return {
    catalog,
    agentRunningInBackground,
    agentConfirmationPending,
    hasUpdateBadge,
    activeTaskCount,
    isActiveInstanceLaunching,
    isActiveInstanceRunning,
  }
}

export function useSidebarContextMenu() {
  const { t } = useI18n()
  const router = useRouter()
  const {
    style,
    position,
    compact,
    autoHide,
    lockLayout,
    notchFreePos,
    notchFreeOrientation,
    showOnlyPinned,
    isItemLocked,
    moveItem,
    swapItemSection,
    toggleItemVisible,
  } = useInjectSidebarSettings()

  const getSidebarMenuItems = (): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      {
        text: style.value === 'classic'
          ? `${t('setting.sidebarStyle')}: ${t('setting.sidebarNotch')}`
          : `${t('setting.sidebarStyle')}: ${t('setting.sidebarClassic')}`,
        icon: style.value === 'classic' ? 'dashboard' : 'view_sidebar',
        section: 'quick',
        onClick: () => {
          style.value = style.value === 'classic' ? 'notch' : 'classic'
          if (style.value === 'classic' && (position.value === 'top' || position.value === 'bottom')) {
            position.value = 'left'
          }
        },
      },
      {
        text: lockLayout.value ? t('setting.sidebarUnlockLayout') : t('setting.sidebarLockLayout'),
        icon: lockLayout.value ? 'lock_open' : 'lock',
        section: 'quick',
        onClick: () => {
          lockLayout.value = !lockLayout.value
        },
      },
      {
        text: t('setting.sidebarCompact'),
        icon: compact.value ? 'check_box' : 'check_box_outline_blank',
        section: 'quick',
        onClick: () => {
          compact.value = !compact.value
        },
      },
      {
        text: t('setting.sidebarShowOnlyPinned'),
        icon: showOnlyPinned.value ? 'push_pin' : 'outlined_flag',
        section: 'quick',
        onClick: () => {
          showOnlyPinned.value = !showOnlyPinned.value
        },
      },
    ]

    if (style.value === 'notch') {
      items.push({
        text: t('setting.sidebarAutoHide'),
        icon: autoHide.value ? 'visibility_off' : 'visibility',
        section: 'notch',
        onClick: () => {
          autoHide.value = !autoHide.value
        },
      })
      if (notchFreePos.value) {
        items.push(
          {
            text: t('setting.sidebarFlipOrientation'),
            icon: 'screen_rotation',
            section: 'notch',
            onClick: () => {
              notchFreeOrientation.value = notchFreeOrientation.value === 'vertical' ? 'horizontal' : 'vertical'
            },
          },
          {
            text: t('setting.sidebarDockToEdge'),
            icon: 'dock_to_left',
            section: 'notch',
            onClick: () => {
              notchFreePos.value = null
            },
          },
        )
      }
    }

    items.push({
      text: t('setting.sidebarCustomize'),
      icon: 'tune',
      section: 'settings',
      onClick: () => {
        void router.push('/setting')
      },
    })

    return items
  }

  const getItemMenuItems = (id: SidebarItemId): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      {
        text: t('setting.sidebarMoveUp'),
        icon: 'arrow_upward',
        section: 'order',
        onClick: () => moveItem(id, -1),
      },
      {
        text: t('setting.sidebarMoveDown'),
        icon: 'arrow_downward',
        section: 'order',
        onClick: () => moveItem(id, 1),
      },
      {
        text: t('setting.sidebarSwapSection'),
        icon: 'swap_horiz',
        section: 'order',
        onClick: () => swapItemSection(id),
      },
    ]

    if (!isItemLocked(id)) {
      items.push({
        text: t('setting.sidebarHideItem'),
        icon: 'visibility_off',
        color: 'warning',
        section: 'visibility',
        onClick: () => toggleItemVisible(id),
      })
    }

    items.push({
      text: t('setting.sidebarCustomize'),
      icon: 'tune',
      section: 'settings',
      onClick: () => {
        void router.push('/setting')
      },
    })

    return items
  }

  return {
    getSidebarMenuItems,
    getItemMenuItems,
  }
}
