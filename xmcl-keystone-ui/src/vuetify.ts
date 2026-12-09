import CurseforgeIcon from '@/components/CurseforgeIcon.vue'
import FTBIcon from '@/components/FTBIcon.vue'
import ImageIcon from '@/components/ImageIcon.vue'
import JarFileIcon from '@/components/JarFileIcon.vue'
import ModrinthIcon from '@/components/ModrinthIcon.vue'
import MicrosoftIcon from '@/components/MicrosoftIcon.vue'
import GoogleIcon from '@/components/GoogleIcon.vue'
import DiscordIcon from '@/components/DiscordIcon.vue'
import RedditIcon from '@/components/RedditIcon.vue'
import PackageFileIcon from '@/components/PackageFileIcon.vue'
import ZipFileIcon from '@/components/ZipFileIcon.vue'
import GithubIcon from '@/components/GithubIcon.vue'
import TechnicIcon from '@/components/TechnicIcon.vue'
import { h } from 'vue'
import { IconProps, IconSet, createVuetify } from 'vuetify'
import { aliases, md } from 'vuetify/iconsets/md'
import { ar, ru, zhHans } from 'vuetify/locale'
import 'vuetify/styles'
import { BuiltinImages } from './constant'
import { DEFAULT_SURFACE_BUTTON_RADIUS } from './composables/surfaceTokens'

const xmcl: IconSet = {
  component: (props: IconProps) => {
    switch (props.icon) {
      case 'ftb': return h(FTBIcon)
      case 'curseforge': return h(CurseforgeIcon)
      case 'zip': return h(ZipFileIcon)
      case 'jar': return h(JarFileIcon)
      case 'package': return h(PackageFileIcon)
      case 'modrinth': return h(ModrinthIcon)
      case 'microsoft': return h(MicrosoftIcon)
      case 'google': return h(GoogleIcon)
      case 'discord': return h(DiscordIcon)
      case 'github': return h(GithubIcon)
      case 'reddit': return h(RedditIcon)
      case 'technic': return h(TechnicIcon)
      case 'forge': return h(ImageIcon, { src: BuiltinImages.forge })
      case 'fabric': return h(ImageIcon, { src: BuiltinImages.fabric })
      case 'quilt': return h(ImageIcon, { src: BuiltinImages.quilt })
      case 'minecraft': return h(ImageIcon, { src: BuiltinImages.minecraft })
      case 'prism': return h(ImageIcon, { src: BuiltinImages.prism })
      case 'neoForged': return h(ImageIcon, { src: BuiltinImages.neoForged })
      case 'optifine': return h(ImageIcon, { src: BuiltinImages.optifine })
      case 'iris': return h(ImageIcon, { src: BuiltinImages.iris })
      case 'oculus': return h(ImageIcon, { src: BuiltinImages.oculus })
      case 'mmc': return h(ImageIcon, { src: BuiltinImages.mmc })
      case 'craftingTable': return h(ImageIcon, { src: BuiltinImages.craftingTable })
      case 'bedrock': return h(ImageIcon, { src: BuiltinImages.bedrock })
      default: return null
    }
  },
}

export const vuetify = createVuetify({
  locale: {
    locale: 'en',
    fallback: 'en',
    messages: { zhHans, ru, ar },
    rtl: {
      ar: true,
    },
  },
  icons: {
    defaultSet: 'md',
    aliases,
    sets: { md, xmcl },
  },
  defaults: {
    VSwitch: {
      inset: true,
      color: 'primary',
    },
    VBtn: {
      rounded: DEFAULT_SURFACE_BUTTON_RADIUS,
    },
    VBtnGroup: {
      rounded: DEFAULT_SURFACE_BUTTON_RADIUS,
      VBtn: {
        rounded: null,
      },
    },
    VBtnToggle: {
      rounded: DEFAULT_SURFACE_BUTTON_RADIUS,
    },
    VTextField: {
      rounded: DEFAULT_SURFACE_BUTTON_RADIUS,
    },
    VMenu: {
      offset: 8,
    },
    VDialog: {
      VCardActions: {
        VBtn: {
          rounded: 'pill',
        },
      },
    },
    VSelect: {
      rounded: DEFAULT_SURFACE_BUTTON_RADIUS,
    },
    VChip: {
      rounded: DEFAULT_SURFACE_BUTTON_RADIUS,
    },
    VAvatar: {
      color: 'transparent'
    }
  },
  theme: {
    defaultTheme: 'dark',
    themes: {
      light: {},
      system: {},
      dark: {
        dark: true,
        colors: {
          primary: '#4caf50',
          accent: '#00e676',
        },
      },
    },
  },
})
