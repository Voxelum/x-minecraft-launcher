import { computed, ComputedRef, InjectionKey, Ref } from 'vue'
import { useLocalStorage } from '@vueuse/core'
import { injection } from '@/util/inject'

export type SidebarPosition = 'left' | 'right' | 'top' | 'bottom'
export type SidebarStyle = 'classic' | 'notch'
export type SidebarAlign = 'start' | 'center' | 'end'
export type SidebarIconShape = 'rounded' | 'circle' | 'square'
export type SidebarSection = 'top' | 'middle' | 'bottom'
export type SidebarNotchStyle = 'floating' | 'attached'
export type SidebarIndicatorStyle = 'pill' | 'glow' | 'bar' | 'none'
export type SidebarHoverEffect = 'none' | 'scale' | 'lift'
export type SidebarOrientation = 'vertical' | 'horizontal'

export interface SidebarFreePosition {
  x: number
  y: number
}

export type SidebarItemId =
  | 'myStuff'
  | 'store'
  | 'serverCatalog'
  | 'agent'
  | 'autoGroup'
  | 'multiplayer'
  | 'settings'
  | 'quickLaunch'
  | 'mods'
  | 'resourcePacks'
  | 'shaderPacks'
  | 'saves'
  | 'blueprints'
  | 'instanceSettings'
  | 'tasks'
  | 'logs'
  | 'screenshots'
  | 'bigPicture'
  | 'commandPalette'
  | 'openFolder'
  | 'friends'

export const DEFAULT_TOP_ITEMS: SidebarItemId[] = ['myStuff', 'store', 'serverCatalog', 'agent']
export const DEFAULT_BOTTOM_ITEMS: SidebarItemId[] = ['autoGroup', 'multiplayer', 'settings']

export const LOCKED_SIDEBAR_ITEMS: ReadonlySet<SidebarItemId> = new Set(['settings'])

export const EXTRA_SIDEBAR_TOOLS: SidebarItemId[] = [
  'quickLaunch',
  'mods',
  'resourcePacks',
  'shaderPacks',
  'saves',
  'blueprints',
  'instanceSettings',
  'openFolder',
  'tasks',
  'logs',
  'screenshots',
  'friends',
  'bigPicture',
  'commandPalette',
]

export const ALL_SIDEBAR_ITEMS: SidebarItemId[] = [
  ...DEFAULT_TOP_ITEMS,
  ...DEFAULT_BOTTOM_ITEMS,
  ...EXTRA_SIDEBAR_TOOLS,
]

const VALID_ITEM_SET: ReadonlySet<string> = new Set(ALL_SIDEBAR_ITEMS)
const VALID_POSITIONS: ReadonlySet<string> = new Set<SidebarPosition>(['left', 'right', 'top', 'bottom'])
const VALID_STYLES: ReadonlySet<string> = new Set<SidebarStyle>(['classic', 'notch'])
const VALID_ALIGNS: ReadonlySet<string> = new Set<SidebarAlign>(['start', 'center', 'end'])
const VALID_SHAPES: ReadonlySet<string> = new Set<SidebarIconShape>(['rounded', 'circle', 'square'])
const VALID_NOTCH_STYLES: ReadonlySet<string> = new Set<SidebarNotchStyle>(['floating', 'attached'])
const VALID_INDICATORS: ReadonlySet<string> = new Set<SidebarIndicatorStyle>(['pill', 'glow', 'bar', 'none'])
const VALID_HOVERS: ReadonlySet<string> = new Set<SidebarHoverEffect>(['none', 'scale', 'lift'])
const VALID_ORIENTATIONS: ReadonlySet<string> = new Set<SidebarOrientation>(['vertical', 'horizontal'])

export const ICON_SHAPE_RADIUS: Record<SidebarIconShape, string> = {
  rounded: '14px',
  circle: '9999px',
  square: '6px',
}

export interface SidebarSettings {
  position: Ref<SidebarPosition>
  style: Ref<SidebarStyle>
  align: Ref<SidebarAlign>
  scale: Ref<number>
  autoHide: Ref<boolean>
  showOnlyPinned: Ref<boolean>
  pinnedInstances: Ref<string[]>
  pinnedInstancesSet: ComputedRef<ReadonlySet<string>>
  iconShape: Ref<SidebarIconShape>
  iconSize: Ref<number>
  itemGap: Ref<number>
  cornerRadius: Ref<number>
  lockLayout: Ref<boolean>
  indicatorStyle: Ref<SidebarIndicatorStyle>
  hoverEffect: Ref<SidebarHoverEffect>
  showBorder: Ref<boolean>
  compact: Ref<boolean>
  showDividers: Ref<boolean>
  showInstances: Ref<boolean>
  showAddInstanceButton: Ref<boolean>
  notchMaxInstances: Ref<number>
  notchShowTrigger: Ref<boolean>
  notchStyle: Ref<SidebarNotchStyle>
  notchHideDelay: Ref<number>
  notchFreePos: Ref<SidebarFreePosition | null>
  notchFreeOrientation: Ref<SidebarOrientation>
  topItems: Ref<SidebarItemId[]>
  middleItems: Ref<SidebarItemId[]>
  bottomItems: Ref<SidebarItemId[]>
  hiddenItems: Ref<SidebarItemId[]>
  isInstancePinned: (path: string) => boolean
  togglePinInstance: (path: string) => void
  isItemLocked: (id: SidebarItemId) => boolean
  isItemVisible: (id: SidebarItemId) => boolean
  toggleItemVisible: (id: SidebarItemId) => void
  moveItem: (id: SidebarItemId, direction: -1 | 1) => void
  reorderItem: (sourceId: SidebarItemId, targetId: SidebarItemId | null, targetSection: SidebarSection) => void
  swapItemSection: (id: SidebarItemId) => void
  addToolItem: (id: SidebarItemId, section?: SidebarSection) => void
  removeToolItem: (id: SidebarItemId) => void
  isItemInSidebar: (id: SidebarItemId) => boolean
  exportSettings: () => string
  importSettings: (raw: string) => boolean
  resetSidebarSettings: () => void
}

export const kSidebarSettings: InjectionKey<SidebarSettings> = Symbol('SidebarSettings')

function sanitizeItemList(items: unknown, fallback: SidebarItemId[]): SidebarItemId[] {
  if (!Array.isArray(items)) return [...fallback]
  const seen = new Set<SidebarItemId>()
  const result: SidebarItemId[] = []
  for (const item of items) {
    if (typeof item === 'string' && VALID_ITEM_SET.has(item) && !seen.has(item as SidebarItemId)) {
      seen.add(item as SidebarItemId)
      result.push(item as SidebarItemId)
    }
  }
  return result
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

export function useSidebarSettings(): SidebarSettings {
  const position = useLocalStorage<SidebarPosition>('sidebar_position', 'left', { writeDefaults: false })
  const style = useLocalStorage<SidebarStyle>('sidebar_style', 'classic', { writeDefaults: false })
  const align = useLocalStorage<SidebarAlign>('sidebar_align', 'center', { writeDefaults: false })
  const scale = useLocalStorage('sidebar_scale', 100, { writeDefaults: false })
  const autoHide = useLocalStorage('sidebar_autoHide', true, { writeDefaults: false })
  const showOnlyPinned = useLocalStorage('sidebar_showOnlyPinned', false, { writeDefaults: false })
  const pinnedInstances = useLocalStorage<string[]>('sidebar_pinnedInstances', [])
  const iconShape = useLocalStorage<SidebarIconShape>('sidebar_iconShape', 'rounded', { writeDefaults: false })
  const iconSize = useLocalStorage('sidebar_iconSize', 44, { writeDefaults: false })
  const itemGap = useLocalStorage('sidebar_itemGap', 4, { writeDefaults: false })
  const cornerRadius = useLocalStorage('sidebar_cornerRadius', 22, { writeDefaults: false })
  const lockLayout = useLocalStorage('sidebar_lockLayout', false, { writeDefaults: false })
  const indicatorStyle = useLocalStorage<SidebarIndicatorStyle>('sidebar_indicatorStyle', 'pill', { writeDefaults: false })
  const hoverEffect = useLocalStorage<SidebarHoverEffect>('sidebar_hoverEffect', 'scale', { writeDefaults: false })
  const showBorder = useLocalStorage('sidebar_showBorder', false, { writeDefaults: false })
  const compact = useLocalStorage('sidebar_compact', false, { writeDefaults: false })
  const showDividers = useLocalStorage('sidebar_showDividers', true, { writeDefaults: false })
  const showInstances = useLocalStorage('sidebar_showInstances', true, { writeDefaults: false })
  const showAddInstanceButton = useLocalStorage('sidebar_showAddInstanceButton', true, { writeDefaults: false })
  const notchMaxInstances = useLocalStorage('sidebar_notchMaxInstances', 6, { writeDefaults: false })
  const notchShowTrigger = useLocalStorage('sidebar_notchShowTrigger', true, { writeDefaults: false })
  const notchStyle = useLocalStorage<SidebarNotchStyle>('sidebar_notchStyle', 'floating', { writeDefaults: false })
  const notchHideDelay = useLocalStorage('sidebar_notchHideDelay', 1800, { writeDefaults: false })
  const notchFreePos = useLocalStorage<SidebarFreePosition | null>('sidebar_notchFreePos', null, {
    writeDefaults: false,
    serializer: {
      read: (v: string) => {
        try {
          const parsed = JSON.parse(v)
          if (parsed && typeof parsed.x === 'number' && typeof parsed.y === 'number') {
            return { x: parsed.x, y: parsed.y }
          }
          return null
        } catch {
          return null
        }
      },
      write: (v: SidebarFreePosition | null) => JSON.stringify(v),
    },
  })
  const notchFreeOrientation = useLocalStorage<SidebarOrientation>('sidebar_notchFreeOrientation', 'vertical', { writeDefaults: false })
  const topItems = useLocalStorage<SidebarItemId[]>('sidebar_topItems', [...DEFAULT_TOP_ITEMS])
  const middleItems = useLocalStorage<SidebarItemId[]>('sidebar_middleItems', [])
  const bottomItems = useLocalStorage<SidebarItemId[]>('sidebar_bottomItems', [...DEFAULT_BOTTOM_ITEMS])
  const hiddenItems = useLocalStorage<SidebarItemId[]>('sidebar_hiddenItems', [])

  const pinnedInstancesSet = computed<ReadonlySet<string>>(() => new Set(pinnedInstances.value))
  const hiddenItemsSet = computed<ReadonlySet<SidebarItemId>>(() => new Set(hiddenItems.value))
  const sidebarItemsSet = computed<ReadonlySet<SidebarItemId>>(
    () => new Set([...topItems.value, ...middleItems.value, ...bottomItems.value]),
  )

  const sanitizeStoredItems = () => {
    const cleanTop = sanitizeItemList(topItems.value, DEFAULT_TOP_ITEMS)
    const usedSet = new Set(cleanTop)
    const cleanMiddle = sanitizeItemList(middleItems.value, []).filter(id => !usedSet.has(id))
    cleanMiddle.forEach(id => usedSet.add(id))
    const cleanBottom = sanitizeItemList(bottomItems.value, DEFAULT_BOTTOM_ITEMS).filter(id => !usedSet.has(id))
    const cleanHidden = sanitizeItemList(hiddenItems.value, [])
    if (cleanTop.length !== topItems.value.length) topItems.value = cleanTop
    if (cleanMiddle.length !== middleItems.value.length) middleItems.value = cleanMiddle
    if (cleanBottom.length !== bottomItems.value.length) bottomItems.value = cleanBottom
    if (cleanHidden.length !== hiddenItems.value.length) hiddenItems.value = cleanHidden
  }

  const ensureLockedItemsPresent = () => {
    LOCKED_SIDEBAR_ITEMS.forEach((lockedId) => {
      if (hiddenItems.value.includes(lockedId)) {
        hiddenItems.value = hiddenItems.value.filter(item => item !== lockedId)
      }
      if (!topItems.value.includes(lockedId) && !middleItems.value.includes(lockedId) && !bottomItems.value.includes(lockedId)) {
        bottomItems.value = [...bottomItems.value, lockedId]
      }
    })
  }
  sanitizeStoredItems()
  ensureLockedItemsPresent()
  if (
    !topItems.value.includes('serverCatalog') &&
    !middleItems.value.includes('serverCatalog') &&
    !bottomItems.value.includes('serverCatalog') &&
    !hiddenItems.value.includes('serverCatalog')
  ) {
    const storeIdx = topItems.value.indexOf('store')
    const nextTop = [...topItems.value]
    if (storeIdx >= 0) nextTop.splice(storeIdx + 1, 0, 'serverCatalog')
    else nextTop.push('serverCatalog')
    topItems.value = nextTop
  }

  const isInstancePinned = (path: string) => pinnedInstancesSet.value.has(path)

  const togglePinInstance = (path: string) => {
    pinnedInstances.value = pinnedInstancesSet.value.has(path)
      ? pinnedInstances.value.filter(p => p !== path)
      : [...pinnedInstances.value, path]
  }

  const isItemLocked = (id: SidebarItemId) => LOCKED_SIDEBAR_ITEMS.has(id)

  const isItemInSidebar = (id: SidebarItemId) => sidebarItemsSet.value.has(id)

  const isItemVisible = (id: SidebarItemId) =>
    isItemLocked(id) ? true : (sidebarItemsSet.value.has(id) && !hiddenItemsSet.value.has(id))

  const toggleItemVisible = (id: SidebarItemId) => {
    if (isItemLocked(id)) return
    hiddenItems.value = hiddenItemsSet.value.has(id)
      ? hiddenItems.value.filter(item => item !== id)
      : [...hiddenItems.value, id]
  }

  const moveItem = (id: SidebarItemId, direction: -1 | 1) => {
    const targetRef = topItems.value.includes(id)
      ? topItems
      : middleItems.value.includes(id)
        ? middleItems
        : bottomItems
    const list = [...targetRef.value]
    const index = list.indexOf(id)
    const nextIndex = index + direction
    if (index === -1 || nextIndex < 0 || nextIndex >= list.length) return
    const [moved] = list.splice(index, 1)
    list.splice(nextIndex, 0, moved)
    targetRef.value = list
  }

  const reorderItem = (sourceId: SidebarItemId, targetId: SidebarItemId | null, targetSection: SidebarSection) => {
    if (sourceId === targetId) return
    const nextTop = topItems.value.filter(item => item !== sourceId)
    const nextMiddle = middleItems.value.filter(item => item !== sourceId)
    const nextBottom = bottomItems.value.filter(item => item !== sourceId)
    const dest = targetSection === 'top'
      ? nextTop
      : targetSection === 'middle'
        ? nextMiddle
        : nextBottom
    const insertIdx = targetId ? dest.indexOf(targetId) : -1
    if (insertIdx === -1) {
      dest.push(sourceId)
    } else {
      dest.splice(insertIdx, 0, sourceId)
    }
    topItems.value = nextTop
    middleItems.value = nextMiddle
    bottomItems.value = nextBottom
  }

  const swapItemSection = (id: SidebarItemId) => {
    if (topItems.value.includes(id)) {
      topItems.value = topItems.value.filter(item => item !== id)
      middleItems.value = [...middleItems.value, id]
      return
    }
    if (middleItems.value.includes(id)) {
      middleItems.value = middleItems.value.filter(item => item !== id)
      bottomItems.value = [...bottomItems.value, id]
      return
    }
    if (bottomItems.value.includes(id)) {
      bottomItems.value = bottomItems.value.filter(item => item !== id)
      topItems.value = [...topItems.value, id]
    }
  }

  const addToolItem = (id: SidebarItemId, section: SidebarSection = 'middle') => {
    if (hiddenItemsSet.value.has(id)) {
      hiddenItems.value = hiddenItems.value.filter(item => item !== id)
    }
    if (sidebarItemsSet.value.has(id)) return
    const targetRef = section === 'top'
      ? topItems
      : section === 'middle'
        ? middleItems
        : bottomItems
    targetRef.value = [...targetRef.value, id]
  }

  const removeToolItem = (id: SidebarItemId) => {
    if (isItemLocked(id)) return
    topItems.value = topItems.value.filter(item => item !== id)
    middleItems.value = middleItems.value.filter(item => item !== id)
    bottomItems.value = bottomItems.value.filter(item => item !== id)
    hiddenItems.value = hiddenItems.value.filter(item => item !== id)
  }

  const resetSidebarSettings = () => {
    position.value = 'left'
    style.value = 'classic'
    align.value = 'center'
    scale.value = 100
    autoHide.value = true
    showOnlyPinned.value = false
    iconShape.value = 'rounded'
    iconSize.value = 44
    itemGap.value = 4
    cornerRadius.value = 22
    lockLayout.value = false
    indicatorStyle.value = 'pill'
    hoverEffect.value = 'scale'
    showBorder.value = false
    compact.value = false
    showDividers.value = true
    showInstances.value = true
    showAddInstanceButton.value = true
    notchMaxInstances.value = 6
    notchShowTrigger.value = true
    notchStyle.value = 'floating'
    notchHideDelay.value = 1800
    notchFreePos.value = null
    notchFreeOrientation.value = 'vertical'
    topItems.value = [...DEFAULT_TOP_ITEMS]
    middleItems.value = []
    bottomItems.value = [...DEFAULT_BOTTOM_ITEMS]
    hiddenItems.value = []
  }

  const exportSettings = (): string => JSON.stringify({
    version: 2,
    position: position.value,
    style: style.value,
    align: align.value,
    scale: scale.value,
    autoHide: autoHide.value,
    showOnlyPinned: showOnlyPinned.value,
    iconShape: iconShape.value,
    iconSize: iconSize.value,
    itemGap: itemGap.value,
    cornerRadius: cornerRadius.value,
    lockLayout: lockLayout.value,
    indicatorStyle: indicatorStyle.value,
    hoverEffect: hoverEffect.value,
    showBorder: showBorder.value,
    compact: compact.value,
    showDividers: showDividers.value,
    showInstances: showInstances.value,
    showAddInstanceButton: showAddInstanceButton.value,
    notchMaxInstances: notchMaxInstances.value,
    notchShowTrigger: notchShowTrigger.value,
    notchStyle: notchStyle.value,
    notchHideDelay: notchHideDelay.value,
    notchFreePos: notchFreePos.value,
    notchFreeOrientation: notchFreeOrientation.value,
    topItems: topItems.value,
    middleItems: middleItems.value,
    bottomItems: bottomItems.value,
    hiddenItems: hiddenItems.value,
  }, null, 2)

  const importSettings = (raw: string): boolean => {
    try {
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false
      if (VALID_STYLES.has(parsed.style)) style.value = parsed.style
      if (VALID_POSITIONS.has(parsed.position)) {
        position.value = style.value === 'classic' && (parsed.position === 'top' || parsed.position === 'bottom')
          ? 'left'
          : parsed.position
      }
      if (VALID_ALIGNS.has(parsed.align)) align.value = parsed.align
      if (VALID_SHAPES.has(parsed.iconShape)) iconShape.value = parsed.iconShape
      if (VALID_NOTCH_STYLES.has(parsed.notchStyle)) notchStyle.value = parsed.notchStyle
      if (VALID_INDICATORS.has(parsed.indicatorStyle)) indicatorStyle.value = parsed.indicatorStyle
      if (VALID_HOVERS.has(parsed.hoverEffect)) hoverEffect.value = parsed.hoverEffect
      if (VALID_ORIENTATIONS.has(parsed.notchFreeOrientation)) notchFreeOrientation.value = parsed.notchFreeOrientation
      if (typeof parsed.scale === 'number') scale.value = clampNumber(parsed.scale, 70, 130, 100)
      if (typeof parsed.iconSize === 'number') iconSize.value = clampNumber(parsed.iconSize, 32, 56, 44)
      if (typeof parsed.itemGap === 'number') itemGap.value = clampNumber(parsed.itemGap, 0, 16, 4)
      if (typeof parsed.cornerRadius === 'number') cornerRadius.value = clampNumber(parsed.cornerRadius, 0, 28, 22)
      if (typeof parsed.notchMaxInstances === 'number') notchMaxInstances.value = clampNumber(parsed.notchMaxInstances, 2, 12, 6)
      if (typeof parsed.notchHideDelay === 'number') notchHideDelay.value = clampNumber(parsed.notchHideDelay, 400, 4000, 1800)
      if (typeof parsed.autoHide === 'boolean') autoHide.value = parsed.autoHide
      if (typeof parsed.showOnlyPinned === 'boolean') showOnlyPinned.value = parsed.showOnlyPinned
      if (typeof parsed.showBorder === 'boolean') showBorder.value = parsed.showBorder
      if (typeof parsed.lockLayout === 'boolean') lockLayout.value = parsed.lockLayout
      if (typeof parsed.compact === 'boolean') compact.value = parsed.compact
      if (typeof parsed.showDividers === 'boolean') showDividers.value = parsed.showDividers
      if (typeof parsed.showInstances === 'boolean') showInstances.value = parsed.showInstances
      if (typeof parsed.showAddInstanceButton === 'boolean') showAddInstanceButton.value = parsed.showAddInstanceButton
      if (typeof parsed.notchShowTrigger === 'boolean') notchShowTrigger.value = parsed.notchShowTrigger
      if (parsed.notchFreePos === null) {
        notchFreePos.value = null
      } else if (parsed.notchFreePos && typeof parsed.notchFreePos.x === 'number' && typeof parsed.notchFreePos.y === 'number') {
        notchFreePos.value = { x: parsed.notchFreePos.x, y: parsed.notchFreePos.y }
      }
      if (Array.isArray(parsed.topItems)) {
        topItems.value = sanitizeItemList(parsed.topItems, DEFAULT_TOP_ITEMS)
      }
      const usedSet = new Set(topItems.value)
      if (Array.isArray(parsed.middleItems)) {
        middleItems.value = sanitizeItemList(parsed.middleItems, [])
          .filter(id => !usedSet.has(id))
      } else {
        middleItems.value = middleItems.value.filter(id => !usedSet.has(id))
      }
      middleItems.value.forEach(id => usedSet.add(id))
      if (Array.isArray(parsed.bottomItems)) {
        bottomItems.value = sanitizeItemList(parsed.bottomItems, DEFAULT_BOTTOM_ITEMS)
          .filter(id => !usedSet.has(id))
      }
      if (Array.isArray(parsed.hiddenItems)) {
        hiddenItems.value = sanitizeItemList(parsed.hiddenItems, [])
      }
      ensureLockedItemsPresent()
      return true
    } catch {
      return false
    }
  }

  return {
    position,
    style,
    align,
    scale,
    autoHide,
    showOnlyPinned,
    pinnedInstances,
    pinnedInstancesSet,
    iconShape,
    iconSize,
    itemGap,
    cornerRadius,
    lockLayout,
    indicatorStyle,
    hoverEffect,
    showBorder,
    compact,
    showDividers,
    showInstances,
    showAddInstanceButton,
    notchMaxInstances,
    notchShowTrigger,
    notchStyle,
    notchHideDelay,
    notchFreePos,
    notchFreeOrientation,
    topItems,
    middleItems,
    bottomItems,
    hiddenItems,
    isInstancePinned,
    togglePinInstance,
    isItemLocked,
    isItemVisible,
    toggleItemVisible,
    moveItem,
    reorderItem,
    swapItemSection,
    addToolItem,
    removeToolItem,
    isItemInSidebar,
    exportSettings,
    importSettings,
    resetSidebarSettings,
  }
}

export function useInjectSidebarSettings(): SidebarSettings {
  return injection(kSidebarSettings)
}

export function useClassicSidebarTooltipDirection(position: Ref<SidebarPosition>) {
  return computed(() => position.value === 'right' ? 'left' : 'right')
}

export function getClassicSidebarWidth(iconSize: number, compact: boolean): number {
  const effectiveItemSize = compact ? Math.max(32, iconSize - 6) : iconSize
  return Math.max(58, effectiveItemSize + 28)
}

