import { computed, nextTick } from 'vue'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addSidebarItem,
  addSlotEntry,
  addStyle,
  clearPluginRegistrations,
  listSidebarItems,
  listSlotEntries,
  resetPluginRegistrations,
} from './registry'

beforeEach(() => {
  resetPluginRegistrations()
})

describe('plugin UI registry', () => {
  it('updates computed slot entries when a plugin registers after mount', async () => {
    const entries = computed(() => listSlotEntries('home.page.before'))
    expect(entries.value).toHaveLength(0)

    const dispose = addSlotEntry('demo', 'home.page.before', { render: () => null }, { order: 10 })
    await nextTick()
    expect(entries.value).toHaveLength(1)

    dispose()
    await nextTick()
    expect(entries.value).toHaveLength(0)
  })

  it('sorts slot entries by order', async () => {
    addSlotEntry('a', 'app.overlay', { render: () => null }, { order: 20 })
    addSlotEntry('b', 'app.overlay', { render: () => null }, { order: 10 })
    await nextTick()
    expect(listSlotEntries('app.overlay').map((entry) => entry.pluginId)).toEqual(['b', 'a'])
  })

  it('updates computed sidebar items and removes plugin registrations', async () => {
    const items = computed(() => listSidebarItems())
    addSidebarItem('demo', { title: 'Demo' })
    await nextTick()
    expect(items.value).toHaveLength(1)

    clearPluginRegistrations('demo')
    await nextTick()
    expect(items.value).toHaveLength(0)
  })

  it('keeps entries from other plugins when clearing one plugin', async () => {
    addSlotEntry('a', 'app.overlay', { render: () => null })
    addSlotEntry('b', 'app.overlay', { render: () => null })
    clearPluginRegistrations('a')
    expect(listSlotEntries('app.overlay').map((entry) => entry.pluginId)).toEqual(['b'])
  })

  it('does not touch the DOM when addStyle is called without a document', () => {
    expect(typeof document).toBe('undefined')
    expect(() => addStyle('demo', 'body { color: red }')()).not.toThrow()
  })
})
