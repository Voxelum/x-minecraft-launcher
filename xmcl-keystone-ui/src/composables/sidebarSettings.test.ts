import { ref } from 'vue'
import { describe, expect, it, test, beforeEach, vi } from 'vitest'
import { getClassicSidebarWidth, useClassicSidebarTooltipDirection, useSidebarSettings, type SidebarPosition } from './sidebarSettings'

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => { store.delete(key) },
    setItem: (key: string, value: string) => { store.set(key, String(value)) },
  }
}

describe('useSidebarSettings', () => {
  beforeEach(() => {
    const storage = createMemoryStorage()
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('window', { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  })

  test('never allows hiding or removing the settings item', () => {
    const s = useSidebarSettings()
    expect(s.isItemLocked('settings')).toBe(true)
    expect(s.isItemVisible('settings')).toBe(true)

    s.toggleItemVisible('settings')
    expect(s.isItemVisible('settings')).toBe(true)
    expect(s.hiddenItems.value).not.toContain('settings')

    s.removeToolItem('settings')
    expect(s.isItemVisible('settings')).toBe(true)
    expect(s.isItemInSidebar('settings')).toBe(true)
  })

  test('supports drag-and-drop reordering across top, middle, and bottom sections', () => {
    const s = useSidebarSettings()
    s.addToolItem('quickLaunch')
    expect(s.middleItems.value).toEqual(['quickLaunch'])
    expect(s.bottomItems.value).toEqual(['autoGroup', 'multiplayer', 'settings'])

    s.reorderItem('agent', 'multiplayer', 'bottom')
    expect(s.topItems.value).toEqual(['myStuff', 'store'])
    expect(s.bottomItems.value).toEqual(['autoGroup', 'agent', 'multiplayer', 'settings'])

    s.reorderItem('autoGroup', 'myStuff', 'top')
    expect(s.topItems.value[0]).toBe('autoGroup')
    s.toggleItemVisible('autoGroup')
    expect(s.isItemVisible('autoGroup')).toBe(false)

    s.reorderItem('settings', 'myStuff', 'top')
    expect(s.topItems.value[1]).toBe('settings')
    expect(s.isItemVisible('settings')).toBe(true)
  })

  test('toggles pinned instances via O(1) lookup set', () => {
    const s = useSidebarSettings()
    expect(s.isInstancePinned('/inst/a')).toBe(false)
    s.togglePinInstance('/inst/a')
    expect(s.isInstancePinned('/inst/a')).toBe(true)
    expect(s.pinnedInstancesSet.value.has('/inst/a')).toBe(true)
    s.togglePinInstance('/inst/a')
    expect(s.isInstancePinned('/inst/a')).toBe(false)
  })

  test('exports and imports full customization including free position with locked-item protection', () => {
    const s = useSidebarSettings()
    s.style.value = 'notch'
    s.iconSize.value = 50
    s.itemGap.value = 8
    s.cornerRadius.value = 16
    s.lockLayout.value = true
    s.indicatorStyle.value = 'bar'
    s.hoverEffect.value = 'lift'
    s.showBorder.value = true
    s.notchFreePos.value = { x: 240, y: 120 }
    s.notchFreeOrientation.value = 'horizontal'
    s.addToolItem('quickLaunch', 'middle')

    const exported = s.exportSettings()
    s.resetSidebarSettings()
    expect(s.indicatorStyle.value).toBe('pill')
    expect(s.showBorder.value).toBe(false)
    expect(s.notchFreePos.value).toBeNull()
    expect(s.middleItems.value).toEqual([])

    expect(s.importSettings(exported)).toBe(true)
    expect(s.iconSize.value).toBe(50)
    expect(s.itemGap.value).toBe(8)
    expect(s.cornerRadius.value).toBe(16)
    expect(s.lockLayout.value).toBe(true)
    expect(s.indicatorStyle.value).toBe('bar')
    expect(s.hoverEffect.value).toBe('lift')
    expect(s.showBorder.value).toBe(true)
    expect(s.notchFreePos.value).toEqual({ x: 240, y: 120 })
    expect(s.notchFreeOrientation.value).toBe('horizontal')
    expect(s.middleItems.value).toEqual(['quickLaunch'])
    expect(s.isItemVisible('quickLaunch')).toBe(true)

    expect(s.importSettings('{invalid json')).toBe(false)

    expect(s.importSettings(JSON.stringify({
      topItems: ['myStuff'],
      bottomItems: ['multiplayer'],
      hiddenItems: ['settings'],
    }))).toBe(true)
    expect(s.isItemVisible('settings')).toBe(true)
    expect(s.isItemInSidebar('settings')).toBe(true)
  })
})

describe('classic sidebar helpers', () => {
  it('points tooltips inward when the sidebar changes sides', () => {
    const position = ref<SidebarPosition>('left')
    const direction = useClassicSidebarTooltipDirection(position)
    expect(direction.value).toBe('right')
    position.value = 'right'
    expect(direction.value).toBe('left')
    position.value = 'left'
    expect(direction.value).toBe('right')
  })

  it('computes classic sidebar width consistently for normal and compact modes', () => {
    expect(getClassicSidebarWidth(44, false)).toBe(72)
    expect(getClassicSidebarWidth(44, true)).toBe(66)
    expect(getClassicSidebarWidth(56, false)).toBe(84)
    expect(getClassicSidebarWidth(32, true)).toBe(60)
  })
})
