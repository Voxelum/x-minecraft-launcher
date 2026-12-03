import { describe, expect, test, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { getDefaultTheme, UIThemeDataV1, useTheme, useThemeWritter } from '../composables/theme'
import { deserialize as deserializeLegacy, loadV1Theme } from './theme.v0'
import { deserialize, serialize } from './theme.v1'

vi.mock('../composables/service', () => ({ useService: () => ({}) }))
vi.mock('vuetify', async () => {
  const { ref } = await import('vue')
  return {
    useTheme: () => ({
      change: vi.fn(),
      themes: ref({ dark: { colors: {} } }),
      global: { name: ref('dark') },
    }),
  }
})

describe('theme.v1 round-trip', () => {
  test('uses the requested dark sidebar and card defaults', () => {
    const theme = getDefaultTheme()
    expect(theme.colors.darkSideBarColor).toBe('#0c0c0ccc')
    expect(theme.colors.darkCardColor).toBe('#0c0c0ccc')
    expect(theme.blur.sideBar).toBe(10)
    expect(theme.blur.card).toBe(10)
  })

  test('preserves muted background volume (0)', () => {
    const theme = getDefaultTheme()
    theme.backgroundVolume = 0
    const restored = deserialize(serialize(theme))
    expect(restored.backgroundVolume).toBe(0)
  })

  test('preserves zero blur values', () => {
    const theme = getDefaultTheme()
    theme.blur = { ...theme.blur, background: 0, card: 0, appBar: 0, sideBar: 0 }
    const restored = deserialize(serialize(theme))
    expect(restored.blur.background).toBe(0)
    expect(restored.blur.card).toBe(0)
    expect(restored.blur.appBar).toBe(0)
    expect(restored.blur.sideBar).toBe(0)
  })

  test('preserves backgroundColorOverlay = false', () => {
    const theme = getDefaultTheme()
    theme.backgroundColorOverlay = false
    const restored = deserialize(serialize(theme))
    expect(restored.backgroundColorOverlay).toBe(false)
  })

  test('preserves non-zero values', () => {
    const theme = getDefaultTheme()
    theme.backgroundVolume = 0.5
    theme.blur = { ...theme.blur, background: 3, card: 20, appBar: 4, sideBar: 5 }
    theme.backgroundColorOverlay = true
    const restored = deserialize(serialize(theme))
    expect(restored.backgroundVolume).toBe(0.5)
    expect(restored.blur.background).toBe(3)
    expect(restored.blur.card).toBe(20)
    expect(restored.blur.appBar).toBe(4)
    expect(restored.blur.sideBar).toBe(5)
    expect(restored.backgroundColorOverlay).toBe(true)
  })

  test('round-trips dark mode values', () => {
    for (const dark of [true, false, 'system'] as const) {
      const theme = getDefaultTheme()
      theme.dark = dark
      const restored = deserialize(serialize(theme))
      expect(restored.dark).toBe(dark)
    }
  })

  test('preserves colors', () => {
    const theme = getDefaultTheme()
    theme.colors.darkPrimaryColor = '#abcdef'
    const restored = deserialize(serialize(theme))
    expect(restored.colors.darkPrimaryColor).toBe('#abcdef')
  })

  test('defaults missing or null colors and preserves custom colors when migrating legacy themes', () => {
    const data = serialize(getDefaultTheme())
    data.colors = JSON.parse('{"darkCardColor":null,"lightCardColor":"#abcdef80"}')
    const defaults = getDefaultTheme().colors
    const legacy = deserializeLegacy(data)
    expect(legacy.colors.darkCardColor).toBe(defaults.darkCardColor)
    expect(legacy.colors.lightCardColor).toBe('#abcdef80')

    vi.stubGlobal('localStorage', {
      getItem: (key: string) => ({
        darkTheme: 'dark',
        themes: JSON.stringify({ default: { colors: data.colors } }),
      }[key] ?? null),
    })
    try {
      const migrated = loadV1Theme()
      expect(migrated?.colors.darkCardColor).toBe(defaults.darkCardColor)
      expect(migrated?.colors.lightCardColor).toBe('#abcdef80')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('writer and renderer use defaults for missing settings and preserve explicit values', () => {
    const defaults = getDefaultTheme()
    const theme = ref<UIThemeDataV1>({
      ...defaults,
      dark: true,
      blur: { card: 5 },
      backgroundColorOverlay: undefined,
      backgroundVolume: undefined,
    })
    const scope = effectScope()
    try {
      scope.run(() => {
        const writer = useThemeWritter(theme, vi.fn())
        const renderer = useTheme(theme)

        for (const settings of [writer, renderer]) {
          expect(settings.blurCard.value).toBe(5)
          expect(settings.blurAppBar.value).toBe(defaults.blur.appBar)
          expect(settings.backgroundColorOverlay.value).toBe(defaults.backgroundColorOverlay)
          expect(settings.volume.value).toBe(defaults.backgroundVolume)
        }
        theme.value.blur.appBar = 0
        theme.value.backgroundColorOverlay = false
        theme.value.backgroundVolume = 0
        for (const settings of [writer, renderer]) {
          expect(settings.blurAppBar.value).toBe(0)
          expect(settings.backgroundColorOverlay.value).toBe(false)
          expect(settings.volume.value).toBe(0)
        }
      })
    } finally {
      scope.stop()
    }
  })
})
