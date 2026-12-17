import { clearLegacyThemeStorage, loadV1Theme } from '@/util/theme.v0'
import { areColorsEqual, parseColorString, rgbToHex } from '@/util/colors'
import { deserialize, deserialize as deserializeV0, serialize } from '@/util/theme.v1'
import { usePreferredDark, useStyleTag } from '@vueuse/core'
import { CommunityTheme, InstanceThemeServiceKey, MediaData, StoredTheme, ThemeService, ThemeServiceKey } from '@xmcl/runtime-api'
import { useDebounceFn } from '@vueuse/core'
import { InjectionKey, Ref, computed } from 'vue'
import { useTheme as useVuetifyTheme } from 'vuetify'
import { useService } from './service'

export const kTheme: InjectionKey<ReturnType<typeof useTheme>> = Symbol('theme')

export enum ParticleMode {
  PUSH = 'push',
  REMOVE = 'remove',
  REPULSE = 'repulse',
  BUBBLE = 'bubble',
}

export enum BackgroundType {
  NONE = 'none',
  PARTICLE = 'particle',
  HALO = 'halo',
  IMAGE = 'image',
  VIDEO = 'video',
}

export interface UIThemeDataV1 {
  dark: boolean | 'system'
  colors: {
    darkAppBarColor: string
    darkSideBarColor: string
    darkPrimaryColor: string
    darkBackground: string
    darkInfoColor: string
    darkErrorColor: string
    darkWarningColor: string
    darkSuccessColor: string
    darkAccentColor: string
    darkCardColor: string
    darkDialogColor: string
    darkFontColor: string
    darkBorderColor: string

    lightAppBarColor: string
    lightSideBarColor: string
    lightPrimaryColor: string
    lightBackground: string
    lightInfoColor: string
    lightErrorColor: string
    lightWarningColor: string
    lightSuccessColor: string
    lightAccentColor: string
    lightCardColor: string
    lightDialogColor: string
    lightFontColor: string
    lightBorderColor: string
  }

  blur: {
    appBar?: number
    sideBar?: number
    background?: number
    card?: number
    dialog?: number
  }

  backgroundMusic: MediaData[]
  backgroundMusicPlayOrder?: 'sequential' | 'shuffle'
  backgroundImage?: MediaData // image or video
  backgroundImageDark?: MediaData // image or video for dark theme
  backgroundColorOverlay?: boolean
  backgroundType?: BackgroundType
  backgroundVolume?: number
  backgroundImageFit: 'cover' | 'contain'

  font?: MediaData
  fontSize?: number
  /**
   * Whether shared surface/card radii are enabled.
   */
  borderRadiusEnabled?: boolean
  particleMode?: ParticleMode
  /**
   * Whether the theme's custom CSS is applied. The CSS content itself is stored
   * in a single file managed by ThemeService and bundled into the theme zip.
   */
  customCssEnabled?: boolean
}

export function getDefaultTheme(): UIThemeDataV1 &
  Required<
    Pick<
      UIThemeDataV1,
      | 'backgroundType'
      | 'backgroundColorOverlay'
      | 'backgroundVolume'
      | 'fontSize'
      | 'borderRadiusEnabled'
      | 'customCssEnabled'
    >
  > & {
    blur: Required<UIThemeDataV1['blur']>
  } {
  return {
    dark: 'system',
    backgroundMusic: [],
    backgroundMusicPlayOrder: 'sequential',
    colors: {
      darkAppBarColor: '#0c0c0ccc',
      darkSideBarColor: '#0c0c0ccc',
      darkPrimaryColor: '#4caf50',
      darkBackground: '#12121280',
      darkInfoColor: '#2196F3',
      darkErrorColor: '#FF5252',
      darkWarningColor: '#FB8C00',
      darkSuccessColor: '#4CAF50',
      darkAccentColor: '#00e676',
      darkCardColor: '#0c0c0ccc',
      darkDialogColor: '#0c0c0ccc',
      darkFontColor: '#ffffffe0',
      darkBorderColor: '#ffffff1f',

      lightAppBarColor: '#f3f3f3cc',
      lightSideBarColor: '#f3f3f3cc',
      lightPrimaryColor: '#2e7d32',
      lightBackground: '#dedede80',
      lightInfoColor: '#2196F3',
      lightErrorColor: '#FF5252',
      lightWarningColor: '#FB8C00',
      lightSuccessColor: '#4CAF50',
      lightAccentColor: '#008447',
      lightCardColor: '#f3f3f3cc',
      lightDialogColor: '#f3f3f3cc',
      lightFontColor: '#000000de',
      lightBorderColor: '#0000001f',
    },
    backgroundColorOverlay: true,
    backgroundVolume: 1,
    backgroundImage: undefined,
    backgroundImageDark: undefined,
    backgroundImageFit: 'cover',
    backgroundType: BackgroundType.NONE,
    font: undefined,
    fontSize: 16,
    borderRadiusEnabled: true,
    customCssEnabled: false,
    blur: {
      appBar: 10,
      background: 0,
      card: 10,
      dialog: 15,
      sideBar: 10,
    },
  }
}

function themeColorKeys(isDark: boolean): Array<keyof UIThemeDataV1['colors']> {
  const keys = Object.keys(getDefaultTheme().colors) as Array<keyof UIThemeDataV1['colors']>
  return keys.filter(key => key.startsWith(isDark ? 'dark' : 'light'))
}

function resetThemeColors(theme: UIThemeDataV1, isDark: boolean) {
  const defaults = getDefaultTheme().colors
  for (const key of themeColorKeys(isDark)) {
    theme.colors[key] = defaults[key]
  }
}

export function areThemeColorsAndBlurDefault(theme: UIThemeDataV1, isDark: boolean): boolean {
  const defaults = getDefaultTheme()
  const blurKeys = Object.keys(defaults.blur) as Array<keyof UIThemeDataV1['blur']>
  return themeColorKeys(isDark).every(key => areColorsEqual(theme.colors[key], defaults.colors[key])) &&
    blurKeys.every(key => (theme.blur[key] ?? defaults.blur[key]) === defaults.blur[key])
}

export function useStoredThemes() {
  const { getStoredThemes } = useService(ThemeServiceKey)
  const storedThemes = ref<StoredTheme[]>([])

  async function refresh() {
    storedThemes.value = await getStoredThemes()
  }

  onMounted(refresh)

  return {
    storedThemes,
    refresh,
  }
}

export interface UIThemeData {
  name: string

  colors: {
    darkAppBarColor: string
    darkSideBarColor: string
    darkPrimaryColor: string
    darkBackground: string
    darkInfoColor: string
    darkErrorColor: string
    darkWarningColor: string
    darkSuccessColor: string
    darkAccentColor: string
    darkCardColor: string

    lightAppBarColor: string
    lightSideBarColor: string
    lightPrimaryColor: string
    lightBackground: string
    lightInfoColor: string
    lightErrorColor: string
    lightWarningColor: string
    lightSuccessColor: string
    lightAccentColor: string
    lightCardColor: string
  }
  backgroundMusic: MediaData[]
  backgroundMusicPlayOrder?: 'sequential' | 'shuffle'
  backgroundImage?: MediaData // image or video
  backgroundImageDark?: MediaData // image or video for dark theme
  backgroundColorOverlay?: boolean
  backgroundType?: BackgroundType
  backgroundVolume?: number
  backgroundImageFit: 'cover' | 'contain'
  font?: MediaData
  fontSize?: number
  particleMode?: ParticleMode
  blur: number
  blurSidebar?: number
  blurAppBar?: number
}

export interface ShimedUIThemeData {
  dark: boolean
  colors: {
    appBarColor: string
    sideBarColor: string
    primaryColor: string
    background: string
    infoColor: string
    errorColor: string
    warningColor: string
    successColor: string
    accentColor: string
    cardColor: string
  }
}

/**
 * Resolve media data from an HTTP URL by querying the content-type header
 */
async function resolveMediaFromUrl(
  url: string,
  expectedType: 'audio' | 'video' | 'image' | 'font',
): Promise<MediaData> {
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    throw new Error('Invalid URL: must be an HTTP or HTTPS URL')
  }

  let mimeType: string | undefined

  try {
    // Try to get the content-type from the server using HEAD request
    const response = await fetch(url, { method: 'HEAD' })
    const contentType = response.headers.get('content-type')
    if (contentType) {
      // Extract mime type (remove charset and other params)
      mimeType = contentType.split(';')[0].trim()
    }
  } catch {
    // If HEAD request fails, fall back to extension-based detection
  }

  // If we couldn't get mime type from headers, fall back to extension-based detection
  if (!mimeType) {
    const extension = url.split('?')[0].split('.').pop()?.toLowerCase() || ''
    switch (expectedType) {
      case 'image':
        mimeType =
          extension === 'png'
            ? 'image/png'
            : extension === 'jpg' || extension === 'jpeg'
              ? 'image/jpeg'
              : extension === 'gif'
                ? 'image/gif'
                : extension === 'webp'
                  ? 'image/webp'
                  : extension === 'svg'
                    ? 'image/svg+xml'
                    : 'image/png'
        break
      case 'video':
        mimeType =
          extension === 'mp4'
            ? 'video/mp4'
            : extension === 'webm'
              ? 'video/webm'
              : extension === 'ogg'
                ? 'video/ogg'
                : 'video/mp4'
        break
      case 'audio':
        mimeType =
          extension === 'mp3'
            ? 'audio/mpeg'
            : extension === 'ogg'
              ? 'audio/ogg'
              : extension === 'wav'
                ? 'audio/wav'
                : extension === 'flac'
                  ? 'audio/flac'
                  : 'audio/mpeg'
        break
      case 'font':
        mimeType =
          extension === 'ttf'
            ? 'font/ttf'
            : extension === 'otf'
              ? 'font/otf'
              : extension === 'woff'
                ? 'font/woff'
                : extension === 'woff2'
                  ? 'font/woff2'
                  : 'font/ttf'
        break
    }
  }

  // Determine the actual type from the mime type
  let type: 'audio' | 'video' | 'image' | 'font' = expectedType
  if (mimeType.startsWith('audio/')) type = 'audio'
  else if (mimeType.startsWith('video/')) type = 'video'
  else if (mimeType.startsWith('image/')) type = 'image'
  else if (
    mimeType.startsWith('font/') ||
    mimeType === 'application/font-woff' ||
    mimeType === 'application/font-woff2'
  )
    type = 'font'

  return {
    url,
    type,
    mimeType,
  }
}

export interface ThemeWritterOptions {
  /**
   * If provided, media files will be stored under the instance's theme folder.
   * This keeps instance theme media separate from global theme media.
   */
  instancePath?: string
}

function useIsDark(currentTheme: Ref<UIThemeDataV1>) {
  const preferred = usePreferredDark()
  const isDark = computed(() =>
    currentTheme.value.dark === 'system' ? preferred.value : currentTheme.value.dark,
  )
  return isDark
}

export function useThemeWritter(
  currentTheme: Ref<UIThemeDataV1>,
  save: () => void,
  options: ThemeWritterOptions = {},
) {
  const { addMedia, removeMedia, exportTheme, importTheme, getDesktopWallpaper } =
    useService(ThemeServiceKey)
  const instanceThemeService = useService(InstanceThemeServiceKey)
  const { instancePath } = options
  const defaults = getDefaultTheme()
  const defaultBlur = defaults.blur

  // Use instance-specific methods when instancePath is provided
  const _addMedia = (filePath: string) =>
    instancePath ? instanceThemeService.addMedia(instancePath, filePath) : addMedia(filePath)
  const _removeMedia = (url: string) =>
    instancePath ? instanceThemeService.removeMedia(instancePath, url) : removeMedia(url)

  const writeTheme = useDebounceFn(() => {
    save()
  }, 800)

  const isDark = useIsDark(currentTheme)
  const dark = computed({
    get: () => currentTheme.value.dark,
    set: (v: boolean | 'system') => {
      currentTheme.value.dark = v
      writeTheme()
    },
  })
  const backgroundType = computed({
    get() {
      return currentTheme.value.backgroundType ?? defaults.backgroundType
    },
    set(v: BackgroundType) {
      currentTheme.value.backgroundType = v
      writeTheme()
    },
  })
  const blur = computed({
    get() {
      return currentTheme.value.blur?.background ?? defaultBlur.background
    },
    set(v: number) {
      if (!currentTheme.value.blur) currentTheme.value.blur = {}
      currentTheme.value.blur.background = v
      writeTheme()
    },
  })
  const blurCard = computed({
    get() {
      return currentTheme.value.blur?.card ?? defaultBlur.card
    },
    set(v: number) {
      if (!currentTheme.value.blur) currentTheme.value.blur = {}
      currentTheme.value.blur.card = v
      writeTheme()
    },
  })
  const blurDialog = computed({
    get: () => currentTheme.value.blur?.dialog ?? defaultBlur.dialog,
    set: (v: number) => {
      if (!currentTheme.value.blur) currentTheme.value.blur = {}
      currentTheme.value.blur.dialog = v
      writeTheme()
    },
  })
  const backgroundImage = computed(() =>
    isDark.value
      ? (currentTheme.value.backgroundImageDark ?? currentTheme.value.backgroundImage)
      : currentTheme.value.backgroundImage,
  )
  const backgroundColorOverlay = computed({
    get() {
      return currentTheme.value.backgroundColorOverlay ?? defaults.backgroundColorOverlay
    },
    set(v: boolean) {
      currentTheme.value.backgroundColorOverlay = v
      writeTheme()
    },
  })
  const backgroundMusic = computed(() => currentTheme.value.backgroundMusic ?? [])
  const backgroundImageFit = computed({
    get() {
      return currentTheme.value.backgroundImageFit
    },
    set(v: 'cover' | 'contain') {
      currentTheme.value.backgroundImageFit = v
      writeTheme()
    },
  })
  const particleMode = computed({
    get() {
      return currentTheme.value.particleMode ?? ParticleMode.PUSH
    },
    set(v: ParticleMode) {
      currentTheme.value.particleMode = v
      writeTheme()
    },
  })
  const blurSidebar = computed({
    get() {
      return currentTheme.value.blur?.sideBar ?? defaultBlur.sideBar
    },
    set(v: number) {
      if (!currentTheme.value) return
      if (!currentTheme.value.blur) currentTheme.value.blur = {}
      currentTheme.value.blur.sideBar = v
      writeTheme()
    },
  })
  const blurAppBar = computed({
    get() {
      return currentTheme.value.blur?.appBar ?? defaultBlur.appBar
    },
    set(v: number) {
      if (!currentTheme.value) return
      if (!currentTheme.value.blur) currentTheme.value.blur = {}
      currentTheme.value.blur.appBar = v
      writeTheme()
    },
  })
  const volume = computed({
    get() {
      return currentTheme.value.backgroundVolume ?? defaults.backgroundVolume
    },
    set(v: number) {
      if (!currentTheme.value) return
      currentTheme.value.backgroundVolume = v
      writeTheme()
    },
  })
  const appBarColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkAppBarColor
        : currentTheme.value.colors.lightAppBarColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkAppBarColor = v
      } else {
        currentTheme.value.colors.lightAppBarColor = v
      }
      writeTheme()
    },
  })
  const sideBarColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkSideBarColor
        : currentTheme.value.colors.lightSideBarColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkSideBarColor = v
      } else {
        currentTheme.value.colors.lightSideBarColor = v
      }
      writeTheme()
    },
  })
  const primaryColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkPrimaryColor
        : currentTheme.value.colors.lightPrimaryColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkPrimaryColor = v
      } else {
        currentTheme.value.colors.lightPrimaryColor = v
      }
      writeTheme()
    },
  })
  const backgroundColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkBackground
        : currentTheme.value.colors.lightBackground,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkBackground = v
      } else {
        currentTheme.value.colors.lightBackground = v
      }
      writeTheme()
    },
  })
  const infoColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkInfoColor
        : currentTheme.value.colors.lightInfoColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkInfoColor = v
      } else {
        currentTheme.value.colors.lightInfoColor = v
      }
      writeTheme()
    },
  })
  const errorColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkErrorColor
        : currentTheme.value.colors.lightErrorColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkErrorColor = v
      } else {
        currentTheme.value.colors.lightErrorColor = v
      }
      writeTheme()
    },
  })
  const warningColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkWarningColor
        : currentTheme.value.colors.lightWarningColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkWarningColor = v
      } else {
        currentTheme.value.colors.lightWarningColor = v
      }
      writeTheme()
    },
  })
  const successColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkSuccessColor
        : currentTheme.value.colors.lightSuccessColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkSuccessColor = v
      } else {
        currentTheme.value.colors.lightSuccessColor = v
      }
      writeTheme()
    },
  })
  const accentColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkAccentColor
        : currentTheme.value.colors.lightAccentColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkAccentColor = v
      } else {
        currentTheme.value.colors.lightAccentColor = v
      }
      writeTheme()
    },
  })
  const cardColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkCardColor
        : currentTheme.value.colors.lightCardColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkCardColor = v
      } else {
        currentTheme.value.colors.lightCardColor = v
      }
      writeTheme()
    },
  })
  const dialogColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkDialogColor
        : currentTheme.value.colors.lightDialogColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkDialogColor = v
      } else {
        currentTheme.value.colors.lightDialogColor = v
      }
      writeTheme()
    },
  })
  const fontColor = computed({
    get: () =>
      isDark.value
        ? currentTheme.value.colors.darkFontColor
        : currentTheme.value.colors.lightFontColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkFontColor = v
      } else {
        currentTheme.value.colors.lightFontColor = v
      }
      writeTheme()
    },
  })
  const borderColor = computed({
    get: () => isDark.value
      ? currentTheme.value.colors.darkBorderColor
      : currentTheme.value.colors.lightBorderColor,
    set: (v: string) => {
      if (isDark.value) {
        currentTheme.value.colors.darkBorderColor = v
      } else {
        currentTheme.value.colors.lightBorderColor = v
      }
      writeTheme()
    },
  })
  const font = computed(() => currentTheme.value.font)
  const fontSize = computed({
    get() {
      return currentTheme.value.fontSize ?? defaults.fontSize
    },
    set(v: number) {
      currentTheme.value.fontSize = v
      writeTheme()
    },
  })
  const borderRadiusEnabled = computed({
    get() {
      return currentTheme.value.borderRadiusEnabled ?? defaults.borderRadiusEnabled
    },
    set(v: boolean) {
      currentTheme.value.borderRadiusEnabled = v
      writeTheme()
    },
  })

  function resetDarkToDefault() {
    resetThemeColors(currentTheme.value, true)
    writeTheme()
  }

  function resetLightToDefault() {
    resetThemeColors(currentTheme.value, false)
    writeTheme()
  }

  function resetToDefault() {
    if (isDark.value) {
      resetDarkToDefault()
    } else {
      resetLightToDefault()
    }
  }

  async function addMusic(filePath: string) {
    const media = await _addMedia(filePath)
    const theme = currentTheme.value
    if (!theme) return
    theme.backgroundMusic.push(media)
    writeTheme()
  }

  async function removeMusic(index: number) {
    const theme = currentTheme.value
    if (!theme) return
    const m = theme.backgroundMusic.splice(index, 1)
    if (m) {
      await _removeMedia(m[0].url).catch(() => {})
    }
    writeTheme()
  }

  async function setBackgroundImage(path: string) {
    const media = await _addMedia(path)
    if (media.type !== 'image' && media.type !== 'video') return
    const theme = currentTheme.value
    if (!theme) return
    const old = isDark.value ? theme.backgroundImageDark : theme.backgroundImage
    if (old && old.url.startsWith('http://launcher/')) {
      await _removeMedia(old.url).catch(() => {})
    }
    theme[isDark.value ? 'backgroundImageDark' : 'backgroundImage'] = media
    writeTheme()
  }

  async function setBackgroundToDesktop() {
    const path = await getDesktopWallpaper()
    if (!path) return false
    await setBackgroundImage(path)
    return true
  }

  async function setBackgroundImageUrl(url: string, type: 'image' | 'video') {
    const media = await resolveMediaFromUrl(url, type)
    const theme = currentTheme.value
    if (!theme) return
    const old = isDark.value ? theme.backgroundImageDark : theme.backgroundImage
    if (old && old.url.startsWith('http://launcher/')) {
      await _removeMedia(old.url).catch(() => {})
    }
    theme[isDark.value ? 'backgroundImageDark' : 'backgroundImage'] = media
    writeTheme()
  }

  async function clearBackgroundImage() {
    const theme = currentTheme.value
    if (!theme) return
    const currentImage = isDark.value ? theme.backgroundImageDark : theme.backgroundImage
    if (currentImage) {
      // Only remove local media files
      if (currentImage.url.startsWith('http://launcher/')) {
        await _removeMedia(currentImage.url).catch(() => {})
      }
      if (isDark.value) {
        theme.backgroundImageDark = undefined
      } else {
        theme.backgroundImage = undefined
      }
      writeTheme()
    }
  }

  async function setFont(path: string) {
    const media = await _addMedia(path)
    console.log(media)
    if (media.type !== 'font') return
    const theme = currentTheme.value
    if (!theme) return
    theme.font = media
    writeTheme()
  }

  async function setFontUrl(url: string) {
    const media = await resolveMediaFromUrl(url, 'font')
    const theme = currentTheme.value
    if (!theme) return
    theme.font = media
    writeTheme()
  }

  async function resetFont() {
    const theme = currentTheme.value
    if (!theme) return
    if (theme.font) {
      // Only remove local media files
      if (theme.font.url.startsWith('http://launcher/')) {
        await _removeMedia(theme.font.url).catch(() => {})
      }
      theme.font = undefined
      theme.fontSize = 16
      writeTheme()
    }
  }

  async function addMusicUrl(url: string) {
    const media = await resolveMediaFromUrl(url, 'audio')
    const theme = currentTheme.value
    if (!theme) return
    theme.backgroundMusic.push(media)
    writeTheme()
  }

  function _exportTheme(filePath: string) {
    return exportTheme(filePath)
  }

  async function _importTheme(filePath: string) {
    const data = await importTheme(filePath)
    if (data.ui !== 'keystone') {
      throw new Error('Invalid theme file')
    }
    if (data.version === 0) {
      const themeV1 = deserializeV0(data)
      Object.assign(currentTheme.value, themeV1)
    } else if (data.version === 1) {
      const themeV1 = deserialize(data)
      Object.assign(currentTheme.value, themeV1)
    }
  }

  return {
    dark,
    isDark,
    backgroundImage,
    backgroundImageFit,
    backgroundMusic,
    backgroundType,
    particleMode,
    blurSidebar,
    blurAppBar,
    blurCard,
    blurDialog,
    volume,
    blur,
    backgroundColorOverlay,
    appBarColor,
    sideBarColor,
    primaryColor,
    backgroundColor,
    infoColor,
    errorColor,
    warningColor,
    successColor,
    accentColor,
    cardColor,
    dialogColor,
    fontColor,
    borderColor,
    font,
    fontSize,
    borderRadiusEnabled,
    resetDarkToDefault,
    resetLightToDefault,
    resetToDefault,
    addMusic,
    addMusicUrl,
    removeMusic,
    setBackgroundImage,
    setBackgroundImageUrl,
    setBackgroundToDesktop,
    clearBackgroundImage,
    setFont,
    setFontUrl,
    resetFont,
    exportTheme: _exportTheme,
    importTheme: _importTheme,
  }
}

/**
 * Normalize 6-digit hex colors to 8-digit (append opaque alpha) so the
 * alpha-aware CSS variables render consistently. Mutates and returns `theme`.
 */
function normalizeThemeColors(theme: UIThemeDataV1) {
  const ensureRGBAHex = (color: string) => (color.length === 7 ? color + 'FF' : color)
  const c = theme.colors
  c.darkAppBarColor = ensureRGBAHex(c.darkAppBarColor)
  c.darkSideBarColor = ensureRGBAHex(c.darkSideBarColor)
  c.darkBackground = ensureRGBAHex(c.darkBackground)
  c.darkCardColor = ensureRGBAHex(c.darkCardColor)
  c.darkDialogColor = ensureRGBAHex(c.darkDialogColor)
  c.darkFontColor = ensureRGBAHex(c.darkFontColor)
  c.darkBorderColor = ensureRGBAHex(c.darkBorderColor)
  c.lightAppBarColor = ensureRGBAHex(c.lightAppBarColor)
  c.lightSideBarColor = ensureRGBAHex(c.lightSideBarColor)
  c.lightBackground = ensureRGBAHex(c.lightBackground)
  c.lightCardColor = ensureRGBAHex(c.lightCardColor)
  c.lightDialogColor = ensureRGBAHex(c.lightDialogColor)
  c.lightFontColor = ensureRGBAHex(c.lightFontColor)
  c.lightBorderColor = ensureRGBAHex(c.lightBorderColor)
  return theme
}

export function useTheme(
  override: Ref<UIThemeDataV1 | undefined>,
  {
    getCurrentTheme,
    setCurrentTheme,
    saveThemeToStore,
    loadThemeFromStore,
    getStoredThemes,
    deleteStoredTheme,
    getCommunityThemes,
    getCommunityThemeDownloads,
    installCommunityTheme,
  }: Pick<ThemeService, 'getCurrentTheme' | 'setCurrentTheme' | 'saveThemeToStore' | 'loadThemeFromStore' | 'getStoredThemes' | 'deleteStoredTheme'> & Partial<Pick<ThemeService, 'getCommunityThemes' | 'getCommunityThemeDownloads' | 'installCommunityTheme'>> = useService(ThemeServiceKey),
) {
  const framework = useVuetifyTheme()
  const currentTheme = ref<UIThemeDataV1>(getDefaultTheme())
  const currentThemeIsDark = useIsDark(currentTheme)
  const themeColorsAndBlurDefault = computed(() => areThemeColorsAndBlurDefault(currentTheme.value, currentThemeIsDark.value))
  const storedThemes = ref<StoredTheme[]>([])

  async function refreshStoredThemes() {
    storedThemes.value = await getStoredThemes()
  }

  async function loadCurrentTheme() {
    // Try to load from localStorage first (v0 migration)
    let theme = loadV1Theme()
    let migratedFromLegacy = false
    if (!theme) {
      // Load from backend
      const themeData = await getCurrentTheme()
      if (themeData) {
        theme = deserializeV0(themeData)
      }
    } else {
      // Legacy localStorage theme is a one-shot migration source; otherwise it
      // would shadow any later backend updates and the UI would appear to
      // "revert" on reload because saveCurrentTheme only persists to backend.
      migratedFromLegacy = true
    }
    if (!theme) {
      theme = getDefaultTheme()
    }

    normalizeThemeColors(theme)

    currentTheme.value = theme

    if (migratedFromLegacy) {
      // Persist the migrated theme to the backend, then clear the legacy
      // localStorage entries so future loads come from the backend.
      try {
        await saveCurrentTheme()
        clearLegacyThemeStorage()
      } catch (e) {
        console.error('Failed to migrate legacy theme to backend', e)
      }
    }
  }

  async function saveCurrentTheme() {
    const serialized = serialize(currentTheme.value)
    // Strip Vue reactive proxies so the data can be structured-cloned over IPC.
    const cloned = JSON.parse(JSON.stringify(serialized))
    await setCurrentTheme(cloned)
  }

  async function resetThemeColorsAndBlur() {
    const defaults = getDefaultTheme()
    const theme = { ...currentTheme.value, colors: { ...currentTheme.value.colors }, blur: defaults.blur }
    resetThemeColors(theme, currentThemeIsDark.value)
    currentTheme.value = theme
    await saveCurrentTheme()
  }

  async function saveToStore(name: string) {
    // First save current theme
    await saveCurrentTheme()
    // Then save to store
    await saveThemeToStore(name)
    await refreshStoredThemes()
  }

  async function loadFromStore(name: string) {
    const themeData = await loadThemeFromStore(name)
    if (themeData) {
      const theme = deserializeV0(themeData)
      if (theme) {
        // Full replace (not Object.assign) so assets absent from the loaded
        // theme - e.g. background image/font - are cleared instead of lingering
        // from the previous theme and pointing at now-deleted media files.
        normalizeThemeColors(theme)
        currentTheme.value = theme
      }
    }
  }

  async function deleteFromStore(name: string) {
    await deleteStoredTheme(name)
    await refreshStoredThemes()
  }

  async function installFromCommunity(theme: CommunityTheme) {
    if (!installCommunityTheme) return
    const themeData = await installCommunityTheme(theme)
    if (themeData) {
      const parsed = deserializeV0(themeData)
      if (parsed) {
        normalizeThemeColors(parsed)
        currentTheme.value = parsed
      }
    }
    await refreshStoredThemes()
  }

  onMounted(() => {
    loadCurrentTheme()
    refreshStoredThemes()
  })

  const suppressed = ref(false)

  const targetTheme = computed(() =>
    override.value && !suppressed.value ? override.value : currentTheme.value,
  )

  const defaults = getDefaultTheme()
  const defaultBlur = defaults.blur
  const isDark = useIsDark(targetTheme)
  const dark = computed(() => targetTheme.value.dark)
  const backgroundType = computed(() => targetTheme.value.backgroundType ?? defaults.backgroundType)
  const blur = computed(() => targetTheme.value.blur?.background ?? defaultBlur.background)
  const blurCard = computed(() => targetTheme.value.blur?.card ?? defaultBlur.card)
  const blurDialog = computed(() => targetTheme.value.blur?.dialog ?? defaultBlur.dialog)
  const backgroundImage = computed(() =>
    isDark.value
      ? (targetTheme.value.backgroundImageDark ?? targetTheme.value.backgroundImage)
      : targetTheme.value.backgroundImage,
  )
  const backgroundColorOverlay = computed(
    () => targetTheme.value.backgroundColorOverlay ?? defaults.backgroundColorOverlay,
  )
  const backgroundMusic = computed(() => targetTheme.value.backgroundMusic ?? [])
  const backgroundImageFit = computed(() => targetTheme.value.backgroundImageFit)
  const particleMode = computed(() => targetTheme.value.particleMode ?? ParticleMode.PUSH)
  const blurSidebar = computed(() => targetTheme.value.blur?.sideBar ?? defaultBlur.sideBar)
  const blurAppBar = computed(() => targetTheme.value.blur?.appBar ?? defaultBlur.appBar)
  const volume = computed(() => targetTheme.value.backgroundVolume ?? defaults.backgroundVolume)
  const colors = computed(() => targetTheme.value.colors)
  const appBarColor = computed(() =>
    isDark.value ? colors.value.darkAppBarColor : colors.value.lightAppBarColor,
  )
  const sideBarColor = computed(() =>
    isDark.value ? colors.value.darkSideBarColor : colors.value.lightSideBarColor,
  )
  const primaryColor = computed(() =>
    isDark.value ? colors.value.darkPrimaryColor : colors.value.lightPrimaryColor,
  )
  const backgroundColor = computed(() =>
    isDark.value ? colors.value.darkBackground : colors.value.lightBackground,
  )
  const infoColor = computed(() =>
    isDark.value ? colors.value.darkInfoColor : colors.value.lightInfoColor,
  )
  const errorColor = computed(() =>
    isDark.value ? colors.value.darkErrorColor : colors.value.lightErrorColor,
  )
  const warningColor = computed(() =>
    isDark.value ? colors.value.darkWarningColor : colors.value.lightWarningColor,
  )
  const successColor = computed(() =>
    isDark.value ? colors.value.darkSuccessColor : colors.value.lightSuccessColor,
  )
  const accentColor = computed(() =>
    isDark.value ? colors.value.darkAccentColor : colors.value.lightAccentColor,
  )
  const cardColor = computed(() =>
    isDark.value ? colors.value.darkCardColor : colors.value.lightCardColor,
  )
  const dialogColor = computed(() =>
    isDark.value ? colors.value.darkDialogColor : colors.value.lightDialogColor,
  )
  const fontColor = computed(() =>
    isDark.value ? colors.value.darkFontColor : colors.value.lightFontColor,
  )
  const borderColor = computed(() =>
    isDark.value ? colors.value.darkBorderColor : colors.value.lightBorderColor,
  )
  const font = computed(() => targetTheme.value.font)
  const fontSize = computed(() => targetTheme.value.fontSize ?? defaults.fontSize)
  const borderRadiusEnabled = computed(
    () => targetTheme.value.borderRadiusEnabled ?? defaults.borderRadiusEnabled,
  )
  const customCssEnabled = computed({
    get: () => currentTheme.value.customCssEnabled ?? defaults.customCssEnabled,
    set: (v: boolean) => {
      currentTheme.value.customCssEnabled = v
      saveCurrentTheme()
    },
  })
  watch(
    isDark,
    (dark) => {
      framework.change(dark ? 'dark' : 'light')
    },
    { immediate: true },
  )

  watch(
    [primaryColor, () => framework.global.name.value],
    ([newColor, themeName]) => {
      framework.themes.value[themeName].colors.primary = newColor
    },
    { immediate: true },
  )
  watch(
    [fontColor, () => framework.global.name.value],
    ([newColor, themeName]) => {
      const parsed = parseColorString(newColor)
      if (!parsed) return
      const theme = framework.themes.value[themeName]
      const rgb = rgbToHex({ r: parsed.r, g: parsed.g, b: parsed.b })
      theme.colors['on-surface'] = rgb
      theme.colors['on-background'] = rgb
      theme.variables['high-emphasis-opacity'] = parsed.a ?? 1
    },
    { immediate: true },
  )
  watch(
    [borderColor, () => framework.global.name.value],
    ([newColor, themeName]) => {
      const parsed = parseColorString(newColor)
      if (!parsed) return
      const variables = framework.themes.value[themeName].variables
      variables['border-color'] = rgbToHex({ r: parsed.r, g: parsed.g, b: parsed.b })
      variables['border-opacity'] = parsed.a ?? 1
    },
    { immediate: true },
  )
  watch(
    [accentColor, () => framework.global.name.value],
    ([newColor, themeName]) => {
      ;(framework.themes.value[themeName].colors as any).accent = newColor
    },
    { immediate: true },
  )
  watch(
    [infoColor, () => framework.global.name.value],
    ([newColor, themeName]) => {
      framework.themes.value[themeName].colors.info = newColor
    },
    { immediate: true },
  )
  watch(
    [errorColor, () => framework.global.name.value],
    ([newColor, themeName]) => {
      framework.themes.value[themeName].colors.error = newColor
    },
    { immediate: true },
  )
  watch(
    [successColor, () => framework.global.name.value],
    ([newColor, themeName]) => {
      framework.themes.value[themeName].colors.success = newColor
    },
    { immediate: true },
  )
  watch(
    [warningColor, () => framework.global.name.value],
    ([newColor, themeName]) => {
      framework.themes.value[themeName].colors.warning = newColor
    },
    { immediate: true },
  )

  const fontFace = computed(() =>
    font.value?.url
      ? `@font-face {
    font-family: 'custom';
    src: url('${font.value?.url}');
  }`
      : '',
  )
  useStyleTag(
    computed(
      () => `
  ${fontFace.value}
  html {
    font-size: ${fontSize.value}px;
  }
  .v-application {
    font-family: 'custom', 'Roboto', sans-serif;
  }
  `,
    ),
    {
      immediate: true,
      id: 'font-style',
    },
  )

  useStyleTag(
    computed(
      () => `
  :root {
    --color-primary: ${primaryColor.value};
    --color-accent: ${accentColor.value};
    --color-info: ${infoColor.value};
    --color-error: ${errorColor.value};
    --color-success: ${successColor.value};
    --color-warning: ${warningColor.value};
    --color-border: ${borderColor.value};
    --color-highlight-bg: ${isDark.value ? 'hsla(0, 0%, 100%, .12)' : 'hsla(0, 0%, 0%, .08)'};
    --color-secondary-text: ${isDark.value ? 'rgba(156, 163, 175, 1)' : 'rgba(75, 85, 99, 1)'};
    --color-sidebar-bg: ${sideBarColor.value};
    --color-appbar-bg: ${appBarColor.value};
    --color-card-bg: ${cardColor.value};
    --color-dialog-bg: ${dialogColor.value};
    --color-bg: ${backgroundColor.value};
    --blur-appbar: ${blurAppBar.value}px;
    --blur-card: ${blurCard.value}px;
    --blur-dialog: ${blurDialog.value}px;
    --blur-sidebar: ${blurSidebar.value}px;
  }

  html, body {
    background-color: var(--color-bg);
  }

  .v-application {
    background-color: transparent;
  }
  .v-application.dark {
    background-color: transparent;
  }
  .theme--light.v-application{
    background-color: transparent;
  }
  `,
    ),
  )

  return {
    suppressed,
    storedThemes,
    isDark,
    dark,
    currentTheme,
    backgroundImage,
    backgroundImageFit,
    backgroundMusic,
    backgroundType,
    particleMode,
    blurSidebar,
    blurAppBar,
    blurCard,
    blurDialog,
    volume,
    blur,
    backgroundColorOverlay,
    appBarColor,
    sideBarColor,
    primaryColor,
    backgroundColor,
    infoColor,
    errorColor,
    warningColor,
    successColor,
    accentColor,
    cardColor,
    dialogColor,
    fontColor,
    borderColor,
    font,
    fontSize,
    borderRadiusEnabled,
    customCssEnabled,
    saveCurrentTheme,
    resetThemeColorsAndBlur,
    themeColorsAndBlurDefault,
    saveToStore,
    loadFromStore,
    deleteFromStore,
    refreshStoredThemes,
    getCommunityThemes: () => getCommunityThemes ? getCommunityThemes() : Promise.resolve([]),
    getCommunityThemeDownloads: (ids: string[]) => getCommunityThemeDownloads ? getCommunityThemeDownloads(ids) : Promise.resolve({}),
    installFromCommunity,
    serialize,
  }
}
