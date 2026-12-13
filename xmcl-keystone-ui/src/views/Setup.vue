<template>
  <AppMoodBackground
    v-if="!data.fetching"
    variant="ambient"
    data-testid="setup-root"
    class="setup flex h-full w-full flex-col overflow-hidden select-none"
  >
    <!-- Minimalist 5-act progress header -->
    <div class="setup-story-header flex items-center justify-between px-6 py-3">
      <div class="flex items-center gap-2">
        <button
          v-for="s in 5"
          :key="s"
          type="button"
          class="story-dot h-2 rounded-full transition-all duration-300"
          :class="{
            'story-dot--active w-8': data.step === s,
            'story-dot--done w-2.5': data.step > s,
            'story-dot--todo w-2': data.step < s,
          }"
          :disabled="s > data.step"
          @click="s < data.step && (data.step = s)"
        />
      </div>
      <div class="text-xs font-medium opacity-60">
        {{ data.step }} / 5 · {{ stepTitle }}
      </div>
    </div>

    <div class="setup-stage relative flex min-h-0 flex-1 flex-col overflow-hidden px-5 pb-3 pt-1">
      <transition
        :name="transitionName"
        mode="out-in"
      >
        <div
          :key="data.step"
          class="setup-pane-wrap h-full w-full"
        >
          <AppMoodSurface fill class="h-full">
            <SetupWelcome
              v-if="data.step === 1"
              :locale-value="localeRef"
              :theme-value="data.theme"
              @update:locale-value="localeRef = $event"
              @update:theme-value="data.theme = $event"
            />
            <SetupSource
              v-else-if="data.step === 2"
              v-model="data.sourceLauncher"
              v-model:source-folder="data.sourceFolder"
            />
            <SetupIntent
              v-else-if="data.step === 3"
              v-model="data.intents"
            />
            <SetupLayoutPreview
              v-else-if="data.step === 4"
              v-model="data.layoutId"
              :recommended-id="recommendedLayout"
            />
            <SetupAccount
              v-else
              v-model:data-path="data.path"
              :loading="data.loading"
              :default-path="data.defaultPath"
              :path-error="data.pathError"
              :drives="data.drives"
              @skip="onAccountSkip"
            />
          </AppMoodSurface>
        </div>
      </transition>
    </div>

    <slot name="actions">
      <SetupFooter
        :prev="data.step !== 1"
        next
        :disabled="data.step === 5 && hasError"
        :loading="data.loading"
        :finish="data.step === 5"
        @prev="prev"
        @next="data.step === 5 ? setup() : next()"
      />
    </slot>
  </AppMoodBackground>
  <v-card
    v-else
    class="flex h-full w-full items-center justify-center"
  >
    <v-img
      class="max-w-50"
      src="http://launcher/icons/logoDark"
    />
  </v-card>
</template>

<script lang="ts" setup>
import AppMoodBackground from '@/components/AppMoodBackground.vue'
import AppMoodSurface from '@/components/AppMoodSurface.vue'
import { useService } from '@/composables'
import { kSettingsState } from '@/composables/setting'
import {
  applySetupLayout,
  inferRecommendedLayout,
  saveUserOnboardingProfile,
  type RecommendedLayoutId,
  type UserIntent,
  type UserSourceLauncher,
} from '@/composables/setupPresets'
import { kSidebarSettings } from '@/composables/sidebarSettings'
import { BackgroundType, kTheme } from '@/composables/theme'
import { useInstanceLayoutPreferences, useModrinthInstanceLayout } from '@/composables/uiLayout'
import { kUserContext } from '@/composables/user'
import { trackRendererEvent } from '@/telemetry'
import { classifyRendererErrorReason } from '@/funnelTelemetry'
import { uiJourney } from '@/uiJourney'
import { injection } from '@/util/inject'
import { BaseServiceKey, Drive, InstanceIOServiceKey, InvalidDirectoryErrorCode, type InstanceType } from '@xmcl/runtime-api'
import SetupAccount from './SetupAccount.vue'
import SetupFooter from './SetupFooter.vue'
import SetupIntent from './SetupIntent.vue'
import SetupLayoutPreview from './SetupLayoutPreview.vue'
import SetupSource from './SetupSource.vue'
import SetupWelcome from './SetupWelcome.vue'

const emit = defineEmits(['ready'])
const { validateDataDictionary, getEnvironment } = useService(BaseServiceKey)
const { parseLauncherData, importLauncherData } = useService(InstanceIOServiceKey)
const sidebarSettings = injection(kSidebarSettings)
const { defaultExpanded } = useInstanceLayoutPreferences()
const modrinthLayout = useModrinthInstanceLayout()
const { users } = injection(kUserContext)

const STEP_NAMES: Record<number, string> = {
  1: 'welcome',
  2: 'source',
  3: 'intent',
  4: 'layout',
  5: 'account',
}

const transitionName = ref('setup-step-forward')
const wizardStartTime = Date.now()
let stepEnterTime = Date.now()
let setupCompleted = false

const onSetupBeforeUnload = () => {
  if (setupCompleted) return
  void trackRendererEvent(
    'setup-wizard-abandon',
    {
      step: STEP_NAMES[Number(data.step)] ?? String(data.step),
      sourceLauncher: data.sourceLauncher,
      hasAccount: users.value.length > 0,
    },
    {
      totalDurationMs: Math.max(0, Date.now() - wizardStartTime),
      stepDurationMs: Math.max(0, Date.now() - stepEnterTime),
    },
  )
}
window.addEventListener('beforeunload', onSetupBeforeUnload)
onUnmounted(() => {
  window.removeEventListener('beforeunload', onSetupBeforeUnload)
})

const { locale, t } = useI18n()
const { state } = injection(kSettingsState)

const localeRef = computed({
  get: () => state.value?.locale ?? locale.value,
  set: (v) => {
    locale.value = v ?? locale.value
    state.value?.localeSet(v ?? locale.value)
  },
})

const data = reactive({
  step: 1,
  fetching: true,
  minecraftPath: '',
  instancePath: '',
  path: '',
  pathError: '' as InvalidDirectoryErrorCode,
  defaultPath: '',
  loading: false,
  drives: [] as Drive[],
  theme: 'system',
  sourceLauncher: 'new_player' as UserSourceLauncher,
  sourceFolder: '',
  intents: [] as UserIntent[],
  layoutId: 'multi_instance' as RecommendedLayoutId,
  layoutManuallyPicked: false,
  skippedAccount: false,
})
provide('setup', data)

const recommendedLayout = computed(() =>
  inferRecommendedLayout(data.sourceLauncher, data.intents),
)

watch(recommendedLayout, (nextRec) => {
  if (!data.layoutManuallyPicked) {
    data.layoutId = nextRec
  }
}, { immediate: true })

watch(() => data.layoutId, (val) => {
  if (val !== recommendedLayout.value) {
    data.layoutManuallyPicked = true
  }
})

const stepTitle = computed(() => {
  switch (data.step) {
    case 1: return t('setup.welcome.name')
    case 2: return t('setup.source.name')
    case 3: return t('setup.intent.name')
    case 4: return t('setup.layout.name')
    default: return t('setup.account.name')
  }
})

const trackStepAction = (action: 'next' | 'back' | 'skip') => {
  const now = Date.now()
  void trackRendererEvent(
    'setup-wizard-step',
    {
      step: STEP_NAMES[Number(data.step)] ?? String(data.step),
      action,
    },
    {
      durationMs: Math.max(0, now - stepEnterTime),
    },
  )
  stepEnterTime = now
}

const next = () => {
  transitionName.value = 'setup-step-forward'
  if (Number(data.step) === 2) {
    void trackRendererEvent('setup-wizard-source-select', {
      sourceLauncher: data.sourceLauncher,
      hasSourceFolder: Boolean(data.sourceFolder),
    })
  } else if (Number(data.step) === 3) {
    void trackRendererEvent('setup-wizard-intent-select', {
      intents: data.intents.join(','),
      intentCount: data.intents.length,
    })
  } else if (Number(data.step) === 4) {
    void trackRendererEvent('setup-wizard-layout-select', {
      layoutId: data.layoutId,
      recommendedLayout: recommendedLayout.value,
      followedRecommendation: data.layoutId === recommendedLayout.value,
    })
  }
  trackStepAction('next')
  data.step = Number(data.step) + 1
}

const prev = () => {
  transitionName.value = 'setup-step-back'
  trackStepAction('back')
  data.step = Number(data.step) - 1
}

const onAccountSkip = () => {
  data.skippedAccount = true
  trackStepAction('skip')
  void setup()
}

function mapSourceToParserType(source: UserSourceLauncher): InstanceType | undefined {
  if (source === 'vanilla') return 'vanilla'
  if (source === 'prism_mmc') return 'mmc'
  if (source === 'curseforge') return 'curseforge'
  if (source === 'modrinth') return 'modrinth'
  return undefined
}

async function importSelectedSourceFolder(folder: string, source: UserSourceLauncher) {
  if (!folder) return
  const startedAt = Date.now()
  try {
    const manifest = await parseLauncherData(folder, mapSourceToParserType(source))
    await importLauncherData(manifest)
    void trackRendererEvent(
      'setup-wizard-import-result',
      {
        sourceLauncher: source,
        outcome: 'success',
      },
      {
        durationMs: Math.max(0, Date.now() - startedAt),
      },
    )
  } catch (err) {
    console.warn('Failed to import selected launcher folder after setup', err)
    void trackRendererEvent(
      'setup-wizard-import-result',
      {
        sourceLauncher: source,
        outcome: 'failed',
        reason: classifyRendererErrorReason(err),
      },
      {
        durationMs: Math.max(0, Date.now() - startedAt),
      },
    )
  }
}

bootstrap.preset().then(({ minecraftPath, defaultPath, locale: locale_, drives }) => {
  data.fetching = false
  if (locale_.startsWith('en')) {
    locale_ = 'en'
  }
  locale.value = locale_
  data.minecraftPath = minecraftPath
  data.instancePath = minecraftPath
  data.path = defaultPath
  data.defaultPath = defaultPath
  data.drives = drives
  stepEnterTime = Date.now()
  void trackRendererEvent('setup-wizard-start', {
    locale: locale_,
  })
})

const hasError = computed(() => !!data.pathError && data.pathError !== 'exists')
watch(() => data.path, (newPath) => {
  data.loading = true
  data.pathError = undefined
  validateDataDictionary(newPath).then((reason) => {
    data.loading = false
    if (!reason) {
      data.path = newPath
    } else {
      data.pathError = reason
    }
  })
})

const { isDark, currentTheme, saveCurrentTheme } = injection(kTheme)

const updateTheme = (theme: 'dark' | 'system' | 'light') => {
  if (theme === 'system') {
    currentTheme.value.dark = window.matchMedia('(prefers-color-scheme: dark)').matches
  } else if (theme === 'dark') {
    currentTheme.value.dark = true
  } else {
    currentTheme.value.dark = false
  }
}

updateTheme(data.theme as any)

watch(() => data.theme, () => {
  updateTheme(data.theme as any)
})

async function persistInitialTheme() {
  try {
    const e = await getEnvironment()
    if (e.gpu && isDark.value) {
      currentTheme.value.backgroundType = BackgroundType.HALO
    }
  } catch (err) {
    console.error('Failed to detect environment during setup', err)
  }
  try {
    await saveCurrentTheme()
  } catch (err) {
    console.error('Failed to persist initial theme during setup', err)
  }
}

async function setup() {
  if (data.loading) return
  data.loading = true
  try {
    await bootstrap.bootstrap(data.path)
  } catch (err) {
    data.loading = false
    throw err
  }
  setupCompleted = true
  saveUserOnboardingProfile(data.sourceLauncher, data.intents)
  applySetupLayout(data.layoutId, sidebarSettings, defaultExpanded, modrinthLayout)
  uiJourney.recordRoute('/')
  void trackRendererEvent(
    'setup-wizard-complete',
    {
      sourceLauncher: data.sourceLauncher,
      hasSourceFolder: Boolean(data.sourceFolder),
      intents: data.intents.join(','),
      intentCount: data.intents.length,
      layoutId: data.layoutId,
      recommendedLayout: recommendedLayout.value,
      skippedAccount: data.skippedAccount,
      hasAccount: users.value.length > 0,
    },
    {
      totalDurationMs: Math.max(0, Date.now() - wizardStartTime),
    },
  )
  emit('ready', data)
  if (data.sourceFolder) {
    void importSelectedSourceFolder(data.sourceFolder, data.sourceLauncher)
  }
  if (state.value) {
    state.value.localeSet(locale.value)
  } else {
    const dismiss = watch(state, (s) => {
      if (s) {
        s.localeSet(locale.value)
        dismiss()
      }
    })
  }
  void persistInitialTheme()
}
</script>

<style>
.setup-story-header {
  flex: 0 0 auto;
}

.story-dot {
  cursor: pointer;
}

.story-dot:disabled {
  cursor: default;
}

.story-dot--active {
  background: rgb(var(--v-theme-primary));
  box-shadow: 0 0 10px rgba(var(--v-theme-primary), 0.55);
}

.story-dot--done {
  background: rgba(var(--v-theme-primary), 0.55);
}

.story-dot--todo {
  background: rgba(var(--v-theme-on-surface), 0.22);
}

.setup-pane-wrap {
  min-height: 0;
  overflow-y: auto;
}

.setup-step-forward-enter-active,
.setup-step-forward-leave-active,
.setup-step-back-enter-active,
.setup-step-back-leave-active {
  transition:
    opacity 0.26s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.26s cubic-bezier(0.22, 1, 0.36, 1);
}

.setup-step-forward-enter-from {
  opacity: 0;
  transform: translateX(22px) scale(0.99);
}

.setup-step-forward-leave-to {
  opacity: 0;
  transform: translateX(-22px) scale(0.99);
}

.setup-step-back-enter-from {
  opacity: 0;
  transform: translateX(-22px) scale(0.99);
}

.setup-step-back-leave-to {
  opacity: 0;
  transform: translateX(22px) scale(0.99);
}
</style>
