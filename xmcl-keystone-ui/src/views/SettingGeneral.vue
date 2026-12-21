<template>
  <SettingCard>
    <!-- Language Selection -->
    <SettingItemSelect
      v-model="selectedLocale"
      icon="language"
      :title="t('setting.language')"
      :description="t('setting.languageDescription')"
      :items="locales"
    />

    <!-- Data Directory -->
    <v-divider class="my-3" />
    <SettingLinkedDirectoriesCard
      :root="root"
      :error-text="errorText"
      @browse="browseRootDir"
      @show="showGameDirectory()"
      @migrate="onMigrateFromOther"
    />

    <!-- Process Sandbox -->
    <v-divider class="my-3" />
    <SettingItemSwitcher
      v-model="enableSandbox"
      :title="t('setting.enableSandbox')"
      :description="t('setting.enableSandboxDescription')"
      icon="security"
    />

    <v-divider class="my-3" />

    <SettingItemSelect
      :model-value="replaceNative === false ? '' : replaceNative"
      icon="swap_horiz"
      :title="t('setting.replaceNative')"
      :description="t('setting.replaceNativeDescription')"
      :items="replaceNativeItems"
      @update:model-value="replaceNative = !$event ? false : $event"
    />

    <!-- GPU Optimization (Windows/Linux only) -->
    <template v-if="env?.os === 'linux' || env?.os === 'windows'">
      <v-divider class="my-3" />
      <SettingItemSwitcher
        v-model="enableDedicatedGPUOptimization"
        :title="t('setting.enableDedicatedGPUOptimization')"
        :description="t('setting.enableDedicatedGPUOptimizationDescription')"
        icon="memory"
      />
    </template>

    <!-- Auto Big Picture Mode on launch -->
    <v-divider class="my-3" />
    <SettingItemSwitcher
      v-model="bigPictureDefaultLaunch"
      :title="t('bigPicture.launchByDefault')"
      :description="t('bigPicture.launchByDefaultHint')"
      icon="login"
    />

    <!-- Auto Big Picture Mode when a gamepad is connected -->
    <v-divider class="my-3" />
    <SettingItemSwitcher
      v-model="bigPictureAutoOnGamepad"
      :title="t('bigPicture.autoOnGamepad')"
      :description="t('bigPicture.autoOnGamepadHint')"
      icon="sports_esports"
    />

    <!-- Quick Action Shortcut -->
    <v-divider class="my-3" />
    <SettingItemHotkey
      v-model="quickActionShortcut"
      :title="t('commandPalette.open')"
      :description="quickActionShortcutHint"
      icon="search"
    />

    <!-- Developer Mode -->
    <v-divider class="my-3" />
    <SettingItemSwitcher
      v-model="developerMode"
      data-testid="developer-mode"
      :title="t('setting.developerMode')"
      :description="t('setting.developerModeDescription')"
      icon="code"
    >
      <v-chip v-if="developerMode" size="x-small" color="warning" class="ml-2">{{
        t('setting.devModeLabel')
      }}</v-chip>
    </SettingItemSwitcher>

    <!-- API Environment (visible only in Developer Mode) -->
    <template v-if="developerMode">
      <v-divider class="my-3" />
      <SettingItemSelect
        v-model="apiEnvironment"
        data-testid="api-environment-select"
        icon="cloud_sync"
        :title="t('setting.apiEnvironment')"
        :description="apiEnvironmentDescription"
        :items="apiEnvironmentItems"
        :disabled="apiEnvironmentOverridden"
      >
        <template #title>
          <v-icon start size="small" color="primary">cloud_sync</v-icon>
          {{ t('setting.apiEnvironment') }}
          <v-chip
            v-if="activeApiEnvironment === 'staging'"
            size="x-small"
            color="warning"
            class="ml-2"
          >
            {{ t('setting.apiEnvironmentStagingBadge') }}
          </v-chip>
        </template>
      </SettingItemSelect>
      <v-alert
        v-if="apiEnvironmentRestartRequired"
        type="warning"
        variant="tonal"
        density="compact"
        class="mx-4 mt-1 mb-2"
        data-testid="api-environment-restart-alert"
      >
        <div class="flex items-center justify-between gap-3">
          <span>{{ t('setting.apiEnvironmentRestartHint') }}</span>
          <v-btn
            size="small"
            color="warning"
            variant="flat"
            data-testid="api-environment-restart-btn"
            @click="onRelaunch"
          >
            {{ t('setting.apiEnvironmentRestartNow') }}
          </v-btn>
        </div>
      </v-alert>
    </template>

    <v-alert
      v-if="!developerMode && apiEnvironmentRestartRequired"
      type="warning"
      variant="tonal"
      density="compact"
      class="mx-4 mt-1 mb-2"
      data-testid="api-environment-restart-alert"
    >
      <div class="flex items-center justify-between gap-3">
        <span>{{ t('setting.apiEnvironmentRestartHint') }}</span>
        <v-btn
          size="small"
          color="warning"
          variant="flat"
          data-testid="api-environment-restart-btn"
          @click="onRelaunch"
        >
          {{ t('setting.apiEnvironmentRestartNow') }}
        </v-btn>
      </div>
    </v-alert>
  </SettingCard>
</template>

<script lang="ts" setup>
import {
  BaseServiceKey,
  resolveXmclApiEnvironment,
  XMCL_API_ENVIRONMENT_FLIGHT,
  XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT,
} from '@xmcl/runtime-api'
import SettingCard from '@/components/SettingCard.vue'
import SettingItem from '@/components/SettingItem.vue'
import SettingLinkedDirectoriesCard from '@/components/SettingLinkedDirectoriesCard.vue'
import SettingItemSelect from '@/components/SettingItemSelect.vue'
import SettingItemSwitcher from '@/components/SettingItemSwitcher.vue'
import SettingItemHotkey from '@/components/SettingItemHotkey.vue'
import { kCriticalStatus } from '@/composables/criticalStatus'
import { useGetDataDirErrorText } from '@/composables/dataRootErrors'
import { kEnvironment } from '@/composables/environment'
import { kFlights } from '@/composables/flights'
import { useService } from '@/composables/service'
import { injection } from '@/util/inject'
import { formatShortcutDisplay } from '@/util/shortcut'
import { useDialog } from '../composables/dialog'
import { useGameDirectory, useSettings } from '../composables/setting'
import { useBigPicture } from '@/composables/bigPicture'

const { defaultLaunch: bigPictureDefaultLaunch, autoOnGamepad: bigPictureAutoOnGamepad } =
  useBigPicture()

const { isNoEmptySpace, invalidGameDataPath } = injection(kCriticalStatus)
const getDirErroText = useGetDataDirErrorText()
const errorText = computed(() =>
  isNoEmptySpace.value
    ? t('errors.DiskIsFull')
    : invalidGameDataPath.value
      ? getDirErroText(invalidGameDataPath.value)
      : undefined,
)
const env = injection(kEnvironment)
const flights = inject(kFlights, {})
const { relaunch } = useService(BaseServiceKey)
const {
  developerMode,
  apiEnvironment,
  selectedLocale,
  replaceNative,
  quickActionShortcut,
  locales: rawLocales,
  enableDedicatedGPUOptimization,
  enableSandbox,
} = useSettings()
const { t } = useI18n()
const activeApiEnvironment = computed(() =>
  resolveXmclApiEnvironment(env.value?.apiEnvironment ?? flights[XMCL_API_ENVIRONMENT_FLIGHT]),
)
const apiEnvironmentOverridden = computed(() =>
  Boolean(env.value?.apiEnvironmentOverridden ?? flights[XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT]),
)
const effectiveConfiguredApiEnvironment = computed(() =>
  developerMode.value ? apiEnvironment.value : 'production',
)
const apiEnvironmentRestartRequired = computed(
  () =>
    !apiEnvironmentOverridden.value &&
    effectiveConfiguredApiEnvironment.value !== activeApiEnvironment.value,
)
const apiEnvironmentItems = computed(() => [
  {
    text: t('setting.apiEnvironmentProduction'),
    value: 'production',
  },
  {
    text: t('setting.apiEnvironmentStaging'),
    value: 'staging',
  },
])
const apiEnvironmentDescription = computed(() =>
  apiEnvironmentOverridden.value
    ? t('setting.apiEnvironmentOverriddenDescription')
    : t('setting.apiEnvironmentDescription'),
)
const onRelaunch = () => {
  void relaunch()
}
const quickActionShortcutHint = computed(() =>
  t('commandPalette.openHint', {
    shortcut: formatShortcutDisplay(quickActionShortcut.value || ''),
  }),
)
const locales = computed(() =>
  rawLocales.value.map(({ locale, name }) => ({ text: name, value: locale })),
)
const replaceNativeItems = computed(() => [
  {
    text: t('shared.disable'),
    value: '',
  },
  {
    text: t('setting.replaceNatives.legacy'),
    value: 'legacy-only',
  },
  {
    text: t('setting.replaceNatives.all'),
    value: 'all',
  },
])
const { show } = useDialog('migration')
const { root, showGameDirectory } = useGameDirectory()
async function browseRootDir() {
  show()
}

const { show: onMigrateFromOther } = useDialog('migrate-wizard')
</script>

<style scoped>
:deep(.transparent-list) {
  background: transparent !important;
}

.v-list-item {
  min-height: 64px;
}

.v-list-item__action {
  align-self: center;
}

.setting-item-input {
  min-width: 320px;
  max-width: 460px;
}
</style>
