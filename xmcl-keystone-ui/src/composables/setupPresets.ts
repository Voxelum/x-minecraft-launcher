import { useLocalStorage } from '@vueuse/core'
import { DEFAULT_BOTTOM_ITEMS, DEFAULT_TOP_ITEMS, type SidebarItemId, type SidebarSettings } from './sidebarSettings'

export type UserSourceLauncher =
  | 'new_player'
  | 'vanilla'
  | 'prism_mmc'
  | 'curseforge'
  | 'modrinth'
  | 'pcl2'
  | 'hmcl'
  | 'other'

export type UserIntent =
  | 'vanilla_play'
  | 'pvp'
  | 'modded_play'
  | 'builder'
  | 'redstone_tech'
  | 'modpack_author'
  | 'server_host'

export type RecommendedLayoutId =
  | 'lightweight'
  | 'multi_instance'
  | 'modrinth_pro'

export interface UserOnboardingProfile {
  sourceLauncher: UserSourceLauncher
  intents: UserIntent[]
  updatedAt: number
}

export interface PlaystyleOption {
  id: UserIntent
  icon: string
  mcIcon: string
  accent: string
}

export interface LayoutPresetOption {
  id: RecommendedLayoutId
  icon: string
  accent: string
  showInstances: boolean
  middleItems: SidebarItemId[]
  hiddenItems: SidebarItemId[]
  modrinthLayout: boolean
  defaultExpanded: boolean
}

export const PLAYSTYLE_OPTIONS: PlaystyleOption[] = [
  { id: 'vanilla_play', icon: 'sports_esports', mcIcon: 'vanilla', accent: '#22c55e' },
  { id: 'pvp', icon: 'shield', mcIcon: 'pvp', accent: '#ef4444' },
  { id: 'modded_play', icon: 'extension', mcIcon: 'modded', accent: '#a855f7' },
  { id: 'builder', icon: 'architecture', mcIcon: 'builder', accent: '#f59e0b' },
  { id: 'redstone_tech', icon: 'memory', mcIcon: 'redstone', accent: '#ec4899' },
  { id: 'modpack_author', icon: 'inventory_2', mcIcon: 'modpack', accent: '#3b82f6' },
  { id: 'server_host', icon: 'dns', mcIcon: 'server', accent: '#06b6d4' },
]

export const LAYOUT_PRESETS: Record<RecommendedLayoutId, LayoutPresetOption> = {
  lightweight: {
    id: 'lightweight',
    icon: 'bolt',
    accent: '#22c55e',
    showInstances: false,
    middleItems: ['mods', 'resourcePacks', 'shaderPacks', 'saves'],
    hiddenItems: [],
    modrinthLayout: false,
    defaultExpanded: false,
  },
  multi_instance: {
    id: 'multi_instance',
    icon: 'view_sidebar',
    accent: '#3b82f6',
    showInstances: true,
    middleItems: [],
    hiddenItems: [],
    modrinthLayout: false,
    defaultExpanded: false,
  },
  modrinth_pro: {
    id: 'modrinth_pro',
    icon: 'dashboard_customize',
    accent: '#1bd96a',
    showInstances: true,
    middleItems: [],
    hiddenItems: [],
    modrinthLayout: true,
    defaultExpanded: false,
  },
}

export const LAYOUT_PRESET_LIST: LayoutPresetOption[] = [
  LAYOUT_PRESETS.lightweight,
  LAYOUT_PRESETS.multi_instance,
  LAYOUT_PRESETS.modrinth_pro,
]

/**
 * Infer the most suitable initial UI layout from the user's previous launcher
 * and selected playstyles. This is only a recommendation; the user can freely
 * switch on the layout preview step.
 */
export function inferRecommendedLayout(
  source: UserSourceLauncher,
  intents: UserIntent[],
): RecommendedLayoutId {
  const intentSet = new Set(intents)

  // Heavy modpack authors, server hosts, or users coming from Modrinth/CurseForge
  if (
    intentSet.has('modpack_author') ||
    intentSet.has('server_host') ||
    source === 'modrinth' ||
    source === 'curseforge'
  ) {
    return 'modrinth_pro'
  }

  // Lightest players: new to Minecraft or official launcher, and only casual/vanilla/pvp intents
  const hasHeavyIntent =
    intentSet.has('modded_play') ||
    intentSet.has('builder') ||
    intentSet.has('redstone_tech')
  if ((source === 'new_player' || source === 'vanilla') && !hasHeavyIntent) {
    return 'lightweight'
  }

  // General players: multi-instance sidebar + focus home
  return 'multi_instance'
}

/**
 * Persist the user's self-reported profile independently from UI layout config.
 */
export function saveUserOnboardingProfile(
  sourceLauncher: UserSourceLauncher,
  intents: UserIntent[],
) {
  const profile = useLocalStorage<UserOnboardingProfile | null>('xmcl_userOnboardingProfile', null, {
    writeDefaults: false,
  })
  profile.value = {
    sourceLauncher,
    intents: [...intents],
    updatedAt: Date.now(),
  }
}

/**
 * Apply the chosen layout once as initial configuration to existing configurable settings.
 */
export function applySetupLayout(
  layoutId: RecommendedLayoutId,
  sidebarSettings: Pick<SidebarSettings, 'showInstances' | 'topItems' | 'middleItems' | 'bottomItems' | 'hiddenItems'>,
  defaultExpanded: { value: boolean },
  modrinthLayout: { value: boolean },
) {
  const preset = LAYOUT_PRESETS[layoutId] ?? LAYOUT_PRESETS.multi_instance
  sidebarSettings.showInstances.value = preset.showInstances
  sidebarSettings.topItems.value = [...DEFAULT_TOP_ITEMS]
  sidebarSettings.middleItems.value = [...preset.middleItems]
  sidebarSettings.bottomItems.value = [...DEFAULT_BOTTOM_ITEMS]
  sidebarSettings.hiddenItems.value = [...preset.hiddenItems]
  defaultExpanded.value = preset.defaultExpanded
  modrinthLayout.value = preset.modrinthLayout
}
