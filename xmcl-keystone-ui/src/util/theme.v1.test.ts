import { describe, expect, test, vi } from 'vitest'
import { effectScope, nextTick, ref, watch } from 'vue'
import { useTheme as useVuetifyTheme } from 'vuetify'
import { createTheme } from 'vuetify/lib/composables/theme.js'
import { areThemeColorsAndBlurDefault, getDefaultTheme, UIThemeDataV1, useTheme, useThemeWritter } from '../composables/theme'
import { deserialize as deserializeLegacy, loadV1Theme } from './theme.v0'
import { deserialize, serialize } from './theme.v1'

vi.mock('../composables/service', () => ({ useService: () => ({}) }))
vi.mock('vuetify', async () => {
  const { createTheme } = await import('vuetify/lib/composables/theme.js')
  return {
    useTheme: vi.fn(() => createTheme({ defaultTheme: 'dark' })),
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
    theme.colors.darkBackground = '#123456A5'
    theme.colors.lightBackground = '#abcdefA5'
    const restored = deserialize(serialize(theme))
    expect(restored.colors.darkPrimaryColor).toBe('#abcdef')
    expect(restored.colors.darkBackground).toBe('#123456A5')
    expect(restored.colors.lightBackground).toBe('#abcdefA5')
  })

  test('persists independent border colors and defaults missing colors', async () => {
    vi.useFakeTimers()
    try {
      const theme = ref(getDefaultTheme())
      theme.value.dark = true
      const writer = useThemeWritter(theme, vi.fn())
      writer.borderColor.value = '#12345680'
      theme.value.dark = false
      writer.borderColor.value = '#abcdef00'
      const data = serialize(theme.value)
      const restored = deserialize(data)
      expect(restored.colors.darkBorderColor).toBe('#12345680')
      expect(restored.colors.lightBorderColor).toBe('#abcdef00')
      delete data.colors?.darkBorderColor
      delete data.colors?.lightBorderColor
      expect(deserialize(data).colors.darkBorderColor).toBe(getDefaultTheme().colors.darkBorderColor)
      expect(deserializeLegacy(data).colors.lightBorderColor).toBe(getDefaultTheme().colors.lightBorderColor)
      await vi.runAllTimersAsync()
    } finally {
      vi.useRealTimers()
    }
  })

  test('recognizes default colors and blur even with equivalent colors or missing blur', () => {
    const theme: UIThemeDataV1 = getDefaultTheme()
    theme.colors.darkPrimaryColor = '#4CAF50FF'
    theme.blur = { ...theme.blur, dialog: undefined }
    expect(areThemeColorsAndBlurDefault(theme, true)).toBe(true)
    theme.colors.lightBorderColor = '#abcdef80'
    expect(areThemeColorsAndBlurDefault(theme, true)).toBe(true)
    expect(areThemeColorsAndBlurDefault(theme, false)).toBe(false)
    theme.blur.background = 0.5
    expect(areThemeColorsAndBlurDefault(theme, true)).toBe(false)
  })

  test.each([true, false])('resets the selected palette and shared blur when dark is %s', async (dark) => {
    vi.stubGlobal('ref', ref)
    vi.stubGlobal('watch', watch)
    vi.stubGlobal('onMounted', vi.fn())
    const setCurrentTheme = vi.fn().mockResolvedValue(undefined)
    const deleteStoredTheme = vi.fn()
    const scope = effectScope()
    try {
      const override = getDefaultTheme()
      override.dark = !dark
      const renderer = scope.run(() => useTheme(ref(override), {
        getCurrentTheme: vi.fn(),
        setCurrentTheme,
        saveThemeToStore: vi.fn(),
        loadThemeFromStore: vi.fn(),
        getStoredThemes: vi.fn(),
        deleteStoredTheme,
      }))!
      renderer.currentTheme.value.dark = dark
      renderer.currentTheme.value.colors.darkBorderColor = '#12345678'
      renderer.currentTheme.value.colors.lightPrimaryColor = '#123456'
      renderer.currentTheme.value.blur.dialog = 2
      renderer.currentTheme.value.fontSize = 25
      renderer.currentTheme.value.customCssEnabled = true
      renderer.currentTheme.value.backgroundImage = { url: 'https://example.com/image.png', type: 'image', mimeType: 'image/png' }
      const before = { ...renderer.currentTheme.value, colors: { ...renderer.currentTheme.value.colors } }
      expect(renderer.themeColorsAndBlurDefault.value).toBe(false)
      await renderer.resetThemeColorsAndBlur()
      const expectedColors = { ...getDefaultTheme().colors }
      if (dark) expectedColors.lightPrimaryColor = before.colors.lightPrimaryColor
      else expectedColors.darkBorderColor = before.colors.darkBorderColor
      expect(renderer.currentTheme.value).toEqual({
        ...before,
        colors: expectedColors,
        blur: getDefaultTheme().blur,
      })
      expect(renderer.themeColorsAndBlurDefault.value).toBe(true)
      expect(setCurrentTheme).toHaveBeenCalledWith(serialize(renderer.currentTheme.value))
      expect(deleteStoredTheme).not.toHaveBeenCalled()
      renderer.currentTheme.value.dark = !dark
      expect(renderer.themeColorsAndBlurDefault.value).toBe(false)
    } finally {
      scope.stop()
      vi.unstubAllGlobals()
    }
  })

  test('uses the more transparent background colors for missing values', () => {
    const data = serialize(getDefaultTheme())
    delete data.colors?.darkBackground
    delete data.colors?.lightBackground
    const restored = deserialize(data)
    expect(restored.colors.darkBackground).toBe('#12121280')
    expect(restored.colors.lightBackground).toBe('#dedede80')
  })

  test('uses the light palette for missing colors without replacing saved colors', () => {
    const data = serialize(getDefaultTheme())
    delete data.colors?.lightSideBarColor
    delete data.colors?.lightCardColor
    delete data.colors?.lightDialogColor
    if (data.colors) data.colors.lightPrimaryColor = '#123456'

    const restored = deserialize(data)
    expect(restored.colors.lightSideBarColor).toBe('#f3f3f3cc')
    expect(restored.colors.lightCardColor).toBe('#f3f3f3cc')
    expect(restored.colors.lightDialogColor).toBe('#f3f3f3cc')
    expect(restored.colors.lightPrimaryColor).toBe('#123456')
  })

  test('resetting light colors applies the new palette without changing dark colors', async () => {
    vi.useFakeTimers()
    try {
      const theme = ref(getDefaultTheme())
      theme.value.dark = false
      theme.value.colors.lightPrimaryColor = '#123456'
      theme.value.colors.lightCardColor = '#abcdef80'
      theme.value.colors.darkCardColor = '#11223344'
      theme.value.colors.lightBackground = '#abcdefA5'
      theme.value.colors.darkBackground = '#123456A5'
      const save = vi.fn()
      const writer = useThemeWritter(theme, save)

      writer.resetToDefault()
      expect(theme.value.colors.lightPrimaryColor).toBe('#2e7d32')
      expect(theme.value.colors.lightCardColor).toBe('#f3f3f3cc')
      expect(theme.value.colors.darkCardColor).toBe('#11223344')
      expect(theme.value.colors.lightBackground).toBe('#dedede80')
      expect(theme.value.colors.darkBackground).toBe('#123456A5')
      await vi.runAllTimersAsync()
      expect(save).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  test('drops a delayed save from the previous theme after an import', async () => {
    vi.useFakeTimers()
    try {
      const theme = ref(getDefaultTheme())
      const save = vi.fn()
      const writer = useThemeWritter(theme, save)
      writer.resetToDefault()
      theme.value = getDefaultTheme()
      await vi.runAllTimersAsync()
      expect(save).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  test('resetting dark colors applies the new background without changing light colors', async () => {
    vi.useFakeTimers()
    try {
      const theme = ref(getDefaultTheme())
      theme.value.dark = true
      theme.value.colors.darkBackground = '#123456A5'
      theme.value.colors.lightBackground = '#abcdefA5'
      const writer = useThemeWritter(theme, vi.fn())
      writer.resetToDefault()
      expect(theme.value.colors.darkBackground).toBe('#12121280')
      expect(theme.value.colors.lightBackground).toBe('#abcdefA5')
      await vi.runAllTimersAsync()
    } finally {
      vi.useRealTimers()
    }
  })

  test('round-trips dialog colors and zero blur independently of cards', () => {
    const theme = getDefaultTheme()
    theme.colors.darkDialogColor = '#12345680'
    theme.colors.lightDialogColor = '#abcdefcc'
    theme.blur.dialog = 0
    const restored = deserialize(serialize(theme))
    expect(restored.colors.darkDialogColor).toBe('#12345680')
    expect(restored.colors.lightDialogColor).toBe('#abcdefcc')
    expect(restored.colors.darkCardColor).toBe(theme.colors.darkCardColor)
    expect(restored.blur.dialog).toBe(0)
    expect(restored.blur.card).toBe(theme.blur.card)
  })

  test('defaults missing dialog colors and leaves missing blur unset in stored data', () => {
    const data = serialize(getDefaultTheme())
    delete data.colors?.darkDialogColor
    delete data.colors?.lightDialogColor
    delete data.settings?.blurDialog
    const restored = deserialize(data)
    expect(restored.colors.darkDialogColor).toBe(getDefaultTheme().colors.darkDialogColor)
    expect(restored.colors.lightDialogColor).toBe(getDefaultTheme().colors.lightDialogColor)
    expect(restored.blur.dialog).toBeUndefined()
  })

  test('defaults missing or null colors and preserves custom colors when migrating legacy themes', () => {
    const data = serialize(getDefaultTheme())
    data.colors = JSON.parse('{"darkCardColor":null,"lightDialogColor":null,"lightCardColor":"#abcdef80"}')
    const defaults = getDefaultTheme().colors
    const legacy = deserializeLegacy(data)
    expect(legacy.colors.darkDialogColor).toBe(defaults.darkDialogColor)
    expect(legacy.colors.lightDialogColor).toBe(defaults.lightDialogColor)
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
      expect(migrated?.colors.darkDialogColor).toBe(defaults.darkDialogColor)
      expect(migrated?.colors.lightDialogColor).toBe(defaults.lightDialogColor)
      expect(migrated?.colors.darkCardColor).toBe(defaults.darkCardColor)
      expect(migrated?.colors.lightCardColor).toBe('#abcdef80')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('edits dialog settings independently with default blur for older themes', async () => {
    vi.useFakeTimers()
    try {
      const data = serialize(getDefaultTheme())
      delete data.colors?.darkDialogColor
      delete data.colors?.lightDialogColor
      delete data.settings?.blurDialog
      if (data.colors) {
        data.colors.darkCardColor = '#11111180'
        data.colors.lightCardColor = '#eeeeee80'
      }
      const theme = ref(deserialize(data))
      theme.value.dark = true
      const save = vi.fn()
      const writer = useThemeWritter(theme, save)

      expect(writer.dialogColor.value).toBe(getDefaultTheme().colors.darkDialogColor)
      writer.blurCard.value = 5
      expect(writer.blurDialog.value).toBe(getDefaultTheme().blur.dialog)
      writer.dialogColor.value = '#12345680'
      writer.blurDialog.value = 0
      writer.cardColor.value = '#abcdefcc'
      writer.blurCard.value = 5
      expect(writer.dialogColor.value).toBe('#12345680')
      expect(writer.blurDialog.value).toBe(0)

      theme.value.dark = false
      expect(writer.dialogColor.value).toBe(getDefaultTheme().colors.lightDialogColor)
      writer.dialogColor.value = '#fedcba80'
      theme.value.dark = true
      expect(writer.dialogColor.value).toBe('#12345680')
      expect(theme.value.colors.lightDialogColor).toBe('#fedcba80')
      await vi.runAllTimersAsync()
      expect(save).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  test('writer and renderer use defaults for missing settings and preserve explicit values', () => {
    vi.stubGlobal('ref', ref)
    vi.stubGlobal('watch', watch)
    vi.stubGlobal('onMounted', vi.fn())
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
          expect(settings.blurDialog.value).toBe(defaults.blur.dialog)
          expect(settings.blurAppBar.value).toBe(defaults.blur.appBar)
          expect(settings.backgroundColorOverlay.value).toBe(defaults.backgroundColorOverlay)
          expect(settings.volume.value).toBe(defaults.backgroundVolume)
        }
        theme.value.blur.dialog = 0
        theme.value.blur.appBar = 0
        theme.value.backgroundColorOverlay = false
        theme.value.backgroundVolume = 0
        for (const settings of [writer, renderer]) {
          expect(settings.blurDialog.value).toBe(0)
          expect(settings.blurAppBar.value).toBe(0)
          expect(settings.backgroundColorOverlay.value).toBe(false)
          expect(settings.volume.value).toBe(0)
        }
      })
    } finally {
      scope.stop()
      vi.unstubAllGlobals()
    }
  })

  test('applies font color and opacity to Vuetify as colors and themes change', async () => {
    vi.stubGlobal('ref', ref)
    vi.stubGlobal('watch', watch)
    vi.stubGlobal('onMounted', vi.fn())
    const framework = createTheme({ defaultTheme: 'dark' })
    vi.mocked(useVuetifyTheme).mockReturnValueOnce(framework)
    const theme = ref(getDefaultTheme())
    theme.value.dark = true
    theme.value.colors.darkFontColor = '#12345680'
    theme.value.colors.lightFontColor = '#12345680'
    const scope = effectScope()
    try {
      scope.run(() => useTheme(theme))
      expect(framework.themes.value.dark.colors['on-surface']).toBe('#123456')
      expect(framework.styles.value).toContain('--v-theme-on-background: 18,52,86;')
      expect(framework.styles.value).toContain('--v-high-emphasis-opacity: 0.5019607843137255;')

      theme.value.dark = false
      await nextTick()
      expect(framework.themes.value.light.colors['on-surface']).toBe('#123456')
      expect(framework.themes.value.light.colors['on-background']).toBe('#123456')
      expect(framework.themes.value.light.variables['high-emphasis-opacity']).toBeCloseTo(128 / 255)

      theme.value.colors.lightFontColor = '#abcdef'
      await nextTick()
      expect(framework.themes.value.light.colors['on-background']).toBe('#ABCDEF')
      expect(framework.themes.value.light.variables['high-emphasis-opacity']).toBe(1)
      expect(deserialize(serialize(theme.value)).colors.lightFontColor).toBe('#abcdef')
    } finally {
      scope.stop()
      vi.unstubAllGlobals()
    }
  })

  test('applies border color and opacity to both Vuetify themes', async () => {
    vi.stubGlobal('ref', ref)
    vi.stubGlobal('watch', watch)
    vi.stubGlobal('onMounted', vi.fn())
    const framework = createTheme({ defaultTheme: 'dark' })
    vi.mocked(useVuetifyTheme).mockReturnValueOnce(framework)
    const theme = ref(getDefaultTheme())
    theme.value.dark = true
    theme.value.colors.darkBorderColor = '#12345680'
    theme.value.colors.lightBorderColor = '#12345680'
    const scope = effectScope()
    try {
      scope.run(() => useTheme(theme))
      expect(framework.themes.value.dark.variables['border-color']).toBe('#123456')
      expect(framework.themes.value.dark.variables['border-opacity']).toBeCloseTo(128 / 255)
      theme.value.dark = false
      await nextTick()
      expect(framework.themes.value.light.variables['border-color']).toBe('#123456')
      expect(framework.themes.value.light.variables['border-opacity']).toBeCloseTo(128 / 255)
      theme.value.colors.lightBorderColor = '#ABCDEF00'
      await nextTick()
      expect(framework.themes.value.light.variables['border-color']).toBe('#ABCDEF')
      expect(framework.themes.value.light.variables['border-opacity']).toBe(0)
    } finally {
      scope.stop()
      vi.unstubAllGlobals()
    }
  })
})
