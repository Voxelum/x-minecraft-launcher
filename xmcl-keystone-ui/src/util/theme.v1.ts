import { BackgroundType, UIThemeDataV1, getDefaultTheme } from '@/composables/theme'
import { MediaData, ThemeData } from '@xmcl/runtime-api'

export function serialize(theme: UIThemeDataV1) {
  const assets: Record<string, MediaData | MediaData[]> = {}
  if (theme.backgroundImage) {
    assets.backgroundImage = theme.backgroundImage
  }
  if (theme.backgroundImageDark) {
    assets.backgroundImageDark = theme.backgroundImageDark
  }
  if (theme.backgroundMusic) {
    assets.backgroundMusic = theme.backgroundMusic
  }
  if (theme.font) {
    assets.font = theme.font
  }
  const settings: ThemeData['settings'] = {}
  if (theme.backgroundType) {
    settings.backgroundType = theme.backgroundType
  }
  if (theme.backgroundImageFit) {
    settings.backgroundImageFit = theme.backgroundImageFit
  }
  if (theme.backgroundMusicPlayOrder) {
    settings.backgroundMusicPlayOrder = theme.backgroundMusicPlayOrder
  }
  if (theme.backgroundVolume !== undefined) {
    settings.backgroundVolume = theme.backgroundVolume
  }
  if (theme.particleMode) {
    settings.particleMode = theme.particleMode
  }
  if (theme.blur) {
    if (theme.blur.background !== undefined) {
      settings.blur = theme.blur.background // Assuming ThemeData.settings.blur is for background
    }
    if (theme.blur.sideBar !== undefined) {
      settings.blurSidebar = theme.blur.sideBar // Assuming ThemeData.settings.blurSidebar exists
    }
    if (theme.blur.appBar !== undefined) {
      settings.blurAppBar = theme.blur.appBar // Assuming ThemeData.settings.blurAppBar exists
    }
    if (theme.blur.card !== undefined) {
      settings.blurCard = theme.blur.card
    }
    if (theme.blur.dialog !== undefined) {
      settings.blurDialog = theme.blur.dialog
    }
  }
  if (theme.backgroundColorOverlay !== undefined) {
    settings.backgroundColorOverlay = theme.backgroundColorOverlay
  }
  if (theme.fontSize) {
    settings.fontSize = theme.fontSize
  }
  if (theme.borderRadiusEnabled !== undefined) {
    settings.borderRadiusEnabled = theme.borderRadiusEnabled
  }
  if (theme.customCssEnabled) {
    settings.customCssEnabled = true
  }
  settings.dark = theme.dark
  const serialized: ThemeData = {
    ui: 'keystone',
    version: 1,
    assets,
    colors: theme.colors,
    settings,
  }
  return serialized
}

export function deserialize(data: ThemeData): UIThemeDataV1 {
  const defaultColors = getDefaultTheme().colors
  const theme: UIThemeDataV1 = {
    dark: data.settings?.dark === 'system' ? 'system' : !!data.settings?.dark,
    colors: {
      lightAppBarColor: data.colors?.lightAppBarColor ?? defaultColors.lightAppBarColor,
      lightSideBarColor: data.colors?.lightSideBarColor ?? defaultColors.lightSideBarColor,
      darkAppBarColor: data.colors?.darkAppBarColor ?? defaultColors.darkAppBarColor,
      darkSideBarColor: data.colors?.darkSideBarColor ?? defaultColors.darkSideBarColor,
      darkPrimaryColor: data.colors?.darkPrimaryColor ?? defaultColors.darkPrimaryColor,
      darkBackground: data.colors?.darkBackground ?? defaultColors.darkBackground,
      darkInfoColor: data.colors?.darkInfoColor ?? defaultColors.darkInfoColor,
      darkErrorColor: data.colors?.darkErrorColor ?? defaultColors.darkErrorColor,
      darkWarningColor: data.colors?.darkWarningColor ?? defaultColors.darkWarningColor,
      darkSuccessColor: data.colors?.darkSuccessColor ?? defaultColors.darkSuccessColor,
      darkAccentColor: data.colors?.darkAccentColor ?? defaultColors.darkAccentColor,
      darkCardColor: data.colors?.darkCardColor ?? defaultColors.darkCardColor,
      darkDialogColor: data.colors?.darkDialogColor || defaultColors.darkDialogColor,
      darkFontColor: data.colors?.darkFontColor ?? defaultColors.darkFontColor,
      darkBorderColor: data.colors?.darkBorderColor ?? defaultColors.darkBorderColor,
      lightPrimaryColor: data.colors?.lightPrimaryColor ?? defaultColors.lightPrimaryColor,
      lightBackground: data.colors?.lightBackground ?? defaultColors.lightBackground,
      lightInfoColor: data.colors?.lightInfoColor ?? defaultColors.lightInfoColor,
      lightErrorColor: data.colors?.lightErrorColor ?? defaultColors.lightErrorColor,
      lightWarningColor: data.colors?.lightWarningColor ?? defaultColors.lightWarningColor,
      lightSuccessColor: data.colors?.lightSuccessColor ?? defaultColors.lightSuccessColor,
      lightAccentColor: data.colors?.lightAccentColor ?? defaultColors.lightAccentColor,
      lightCardColor: data.colors?.lightCardColor ?? defaultColors.lightCardColor,
      lightDialogColor: data.colors?.lightDialogColor || defaultColors.lightDialogColor,
      lightFontColor: data.colors?.lightFontColor ?? defaultColors.lightFontColor,
      lightBorderColor: data.colors?.lightBorderColor ?? defaultColors.lightBorderColor,
    },
    backgroundMusic: [],
    backgroundMusicPlayOrder: 'sequential',
    backgroundImageFit: 'cover',
    backgroundType: BackgroundType.NONE,
    backgroundVolume: 1,
    blur: {},
    customCssEnabled: false,
  }
  if (data.assets.backgroundImage) {
    theme.backgroundImage = data.assets.backgroundImage as MediaData
  }
  if (data.assets.backgroundImageDark) {
    theme.backgroundImageDark = data.assets.backgroundImageDark as MediaData
  }
  if (data.assets.backgroundMusic) {
    theme.backgroundMusic = data.assets.backgroundMusic as MediaData[]
  }
  if (data.assets.font) {
    theme.font = data.assets.font as MediaData
  }
  if (data.settings) {
    if (data.settings.backgroundVolume !== undefined) {
      theme.backgroundVolume = data.settings.backgroundVolume as number
    }
    if (data.settings.backgroundMusicPlayOrder) {
      theme.backgroundMusicPlayOrder = data.settings.backgroundMusicPlayOrder as any
    }
    if (data.settings.backgroundColorOverlay !== undefined) {
      theme.backgroundColorOverlay = data.settings.backgroundColorOverlay as any
    }
    if (data.settings.fontSize) {
      theme.fontSize = data.settings.fontSize as number
    }
    if (data.settings.borderRadiusEnabled !== undefined) {
      theme.borderRadiusEnabled = data.settings.borderRadiusEnabled as boolean
    } else if (data.settings.borderRadiusScale !== undefined) {
      theme.borderRadiusEnabled = Number(data.settings.borderRadiusScale) > 0
    }
    if (data.settings.backgroundType) {
      theme.backgroundType = data.settings.backgroundType as any
    }
    if (data.settings.backgroundImageFit) {
      theme.backgroundImageFit = data.settings.backgroundImageFit as any
    }
    if (data.settings.particleMode) {
      theme.particleMode = data.settings.particleMode as any
    }
    if (data.settings.blur !== undefined) {
      theme.blur.background = data.settings.blur as any
    }
    if (data.settings.blurSidebar !== undefined) {
      theme.blur.sideBar = data.settings.blurSidebar as any
    }
    if (data.settings.blurAppBar !== undefined) {
      theme.blur.appBar = data.settings.blurAppBar as any
    }
    if (data.settings.blurCard !== undefined) {
      theme.blur.card = data.settings.blurCard as any
    }
    if (data.settings.blurDialog !== undefined) {
      theme.blur.dialog = data.settings.blurDialog as any
    }
    if (data.settings.customCssEnabled) {
      theme.customCssEnabled = data.settings.customCssEnabled as boolean
    }
  }
  return theme
}
