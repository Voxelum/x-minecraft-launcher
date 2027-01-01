import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, type Ref } from 'vue'

const storage = vi.hoisted(() => new Map<string, Ref>())

vi.mock('@vueuse/core', async () => {
  const { ref } = await import('vue')
  return {
    useLocalStorage: (key: string, value: unknown) => {
      if (!storage.has(key)) storage.set(key, ref(value))
      return storage.get(key)!
    },
  }
})
vi.mock('@/util/basename', () => ({
  basename: (path: string) => path.split('/').pop(),
}))

import { useActiveModrinthInstanceLayout, useInstanceFocusMode, useInstanceLayoutPreferences, useModrinthInstanceLayout } from './uiLayout'

beforeEach(() => storage.clear())

describe('instance layout preferences', () => {
  it('applies the selected default only when an instance is added', () => {
    const { defaultExpanded, modes, initializeInstance } = useInstanceLayoutPreferences()
    const path = ref('/instances/existing')
    const isFocus = useInstanceFocusMode(path, ref(false))

    expect(isFocus.value).toBe(true)
    initializeInstance('/instances/compact')
    expect(modes.value.compact).toBe(false)

    defaultExpanded.value = true
    initializeInstance('/instances/expanded')
    expect(modes.value.expanded).toBe(true)
    expect(isFocus.value).toBe(true)
    expect(modes.value.existing).toBeUndefined()

    path.value = '/instances/expanded'
    expect(isFocus.value).toBe(false)
    isFocus.value = true
    defaultExpanded.value = false
    expect(isFocus.value).toBe(true)
    expect(modes.value.expanded).toBe(false)
  })

  it('preserves the small-window behavior for saved layouts', () => {
    const { initializeInstance } = useInstanceLayoutPreferences()
    const small = ref(true)
    const isFocus = useInstanceFocusMode(ref('/instances/game'), small)
    expect(isFocus.value).toBe(true)
    initializeInstance('/instances/game')
    expect(isFocus.value).toBe(false)
    small.value = false
    expect(isFocus.value).toBe(true)
  })
})

describe('useActiveModrinthInstanceLayout', () => {
  it('follows the Modrinth layout preference outside an instance context', () => {
    const preference = useModrinthInstanceLayout()
    const active = useActiveModrinthInstanceLayout()

    expect(preference.value).toBe(false)
    expect(active.value).toBe(false)

    preference.value = true
    expect(active.value).toBe(true)
  })
})
