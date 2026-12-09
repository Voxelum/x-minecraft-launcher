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

    <v-divider class="my-3" />

    <!-- Data Directory -->
    <SettingItem :description="errorText || root" :title-class="`${errorText ? 'error--text' : ''}`" long-action>
      <template #title>
        <v-icon start size="small" :color="errorText ? 'error' : 'primary'">folder</v-icon>
        {{ t("setting.location") }}
      </template>
      <template #action>
        <div class="flex gap-2 justify-end">
          <v-btn color="primary" @click="onMigrateFromOther">
            <v-icon start size="small">local_shipping</v-icon>
            {{ t("setting.migrateFromOther") }}
          </v-btn>
          <v-btn color="primary" @click="browseRootDir">
            <v-icon start size="small">edit</v-icon>
            {{ t("setting.browseRoot") }}
          </v-btn>
          <v-btn color="primary" @click="showGameDirectory()">
            <v-icon start size="small">folder_open</v-icon>
            {{ t("setting.showRoot") }}
          </v-btn>
        </div>
      </template>
    </SettingItem>

    <v-divider class="my-3" />

    <!-- Privacy & Telemetry -->
    <SettingItemSwitcher
      v-model="disableTelemetry"
      :title="t('setting.disableTelemetry')"
      :description="t('setting.disableTelemetryDescription')"
      icon="privacy_tip"
    />

    <!-- Process Sandbox -->
    <v-divider class="my-3" />
    <SettingItemSwitcher
      v-model="enableSandbox"
      :title="t('setting.enableSandbox')"
      :description="t('setting.enableSandboxDescription')"
      icon="security"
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

    <!-- Discord Presence -->
    <v-divider class="my-3" />
    <SettingItemSwitcher
      v-model="enableDiscord"
      :title="t('setting.enableDiscord')"
      :description="t('setting.enableDiscordDescription')"
      icon="discord"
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
      <v-chip v-if="developerMode" size="x-small" color="warning" class="ml-2">{{ t('setting.devModeLabel') }}</v-chip>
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

    <!-- Streamer Mode -->
    <v-divider class="my-3" />
    <SettingItemSwitcher
      v-model="streamerMode"
      :title="t('setting.streamerMode')"
      :description="t('setting.streamerModeDescription')"
      icon="videocam"
    />

    <!-- Big Picture Mode (only visible when a gamepad is connected) -->
    <template v-if="gamepadConnected">
      <v-divider class="my-3" />
      <SettingItem :title="t('bigPicture.title')" :description="t('bigPicture.description')">
        <template #title>
          <v-icon start size="small" color="primary">tv</v-icon>
          {{ t('bigPicture.title') }}
        </template>
        <template #action>
          <v-btn
            color="primary"
            data-testid="enter-big-picture-btn"
            @click="enterBigPicture"
          >
            <v-icon start size="small">sports_esports</v-icon>
            {{ t('bigPicture.enter') }}
          </v-btn>
        </template>
      </SettingItem>

      <SettingItemSwitcher
        v-model="bigPictureDefaultLaunch"
        :title="t('bigPicture.launchByDefault')"
        :description="t('bigPicture.launchByDefaultHint')"
        icon="login"
      />

      <SettingItemSwitcher
        v-model="bigPictureAutoOnGamepad"
        :title="t('bigPicture.autoOnGamepad')"
        :description="t('bigPicture.autoOnGamepadHint')"
        icon="sports_esports"
      />
    </template>

    <!-- Quick Action Shortcut -->
    <v-divider class="my-3" />
    <SettingItemHotkey
      v-model="quickActionShortcut"
      :title="t('commandPalette.open')"
      :description="quickActionShortcutHint"
      icon="search"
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

    <v-divider class="my-3" />

    <SettingItem id="agent-settings" :title="t('setting.aiAgentApiKey')" :description="t('setting.aiAgentApiKeyDescription')">
        <template #title>
          <v-icon start size="small" color="primary">key</v-icon>
          {{ t('setting.aiAgentApiKey') }}
          <v-chip v-if="agentProviderMode === 'builtin'" size="x-small" class="ml-2">
            {{ t('setting.aiAgentBuiltin') }}
          </v-chip>
          <v-chip v-else-if="agentConfigured && !isLocalAgent" size="x-small" color="success" class="ml-2">
            <v-icon start size="x-small">check_circle</v-icon>
            {{ t('setting.aiAgentApiKeySaved') }}
          </v-chip>
        </template>
        <template #action>
          <v-text-field
            data-testid="agent-api-key"
            :model-value="agentApiKey"
            :type="showAgentApiKey ? 'text' : 'password'"
            variant="outlined"
            density="compact"
            class="setting-item-input"
            hide-details="auto"
            :disabled="agentProviderMode === 'builtin'"
            :error-messages="agentSettingsError"
            :placeholder="agentConfigured ? t('setting.aiAgentApiKeyStored') : t('setting.aiAgentApiKeyEmpty')"
            :loading="clearingAgentKey"
            @update:model-value="updateAgentApiKey($event ?? '')"
          >
            <template #append-inner>
              <!-- The stored key is never read back, so the toggle only has
                   something to reveal while the user is typing a new one. -->
              <v-btn v-if="agentApiKey" icon variant="text" size="small" @click="showAgentApiKey = !showAgentApiKey">
                <v-icon>{{ showAgentApiKey ? 'visibility_off' : 'visibility' }}</v-icon>
              </v-btn>
              <!-- Stands in for the built-in `clearable` affordance, which only
                   appears while the field holds text and so could never reach a
                   saved key (the field is empty once the key is stored). -->
              <v-btn
                v-if="agentProviderMode === 'custom' && (agentApiKey || agentConfigured)"
                data-testid="agent-api-key-clear"
                icon
                variant="text"
                size="small"
                :disabled="clearingAgentKey"
                :title="t('setting.aiAgentApiKeyClear')"
                @click="onClearAgentApiKey"
              >
                <v-icon>close</v-icon>
              </v-btn>
            </template>
          </v-text-field>
        </template>
    </SettingItem>

    <v-divider class="my-3" />

    <SettingItem :title="t('setting.aiAgentModel')" :description="t('setting.aiAgentModelDescription')">
        <template #title>
          <v-icon start size="small" color="primary">tune</v-icon>
          {{ t('setting.aiAgentModel') }}
        </template>
        <template #action>
          <v-text-field
            v-model="agentModel"
            variant="outlined"
            density="compact"
            class="setting-item-input"
            hide-details
            :placeholder="agentProviderMode === 'custom' ? t('setting.aiAgentModelPlaceholder') : agentResolvedModel"
          />
        </template>
    </SettingItem>

    <v-divider class="my-3" />

    <SettingItem :title="t('setting.aiAgentEndpoint')" :description="t('setting.aiAgentEndpointDescription')">
        <template #title>
          <v-icon start size="small" color="primary">link</v-icon>
          {{ t('setting.aiAgentEndpoint') }}
        </template>
        <template #action>
          <v-text-field
            v-model="agentEndpoint"
            variant="outlined"
            density="compact"
            class="setting-item-input"
            hide-details
            :placeholder="agentProviderMode === 'custom' ? t('setting.aiAgentEndpointPlaceholder') : agentResolvedEndpoint"
          />
        </template>
    </SettingItem>

    <v-divider class="my-3" />

    <SettingItem title="API Protocol">
        <template #title>
          <v-icon start size="small" color="primary">api</v-icon>
          API Protocol
        </template>
        <template #action>
          <v-select
            v-model="agentApi"
            :items="agentApiItems"
            item-title="title"
            item-value="value"
            variant="outlined"
            density="compact"
            class="setting-item-input"
            hide-details
            :disabled="agentProviderMode === 'builtin'"
          />
        </template>
    </SettingItem>
  </SettingCard>
</template>

<script lang="ts" setup>
import { BaseServiceKey, resolveXmclApiEnvironment, XMCL_API_ENVIRONMENT_FLIGHT, XMCL_API_ENVIRONMENT_OVERRIDE_FLIGHT } from '@xmcl/runtime-api'
import SettingCard from '@/components/SettingCard.vue'
import SettingItem from '@/components/SettingItem.vue'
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
import { useAgentSettings } from '../composables/agent/settings'
import { useGameDirectory, useSettings } from '../composables/setting'
import { useBigPicture } from '@/composables/bigPicture'
import { useGamepad } from '@/composables/gamepad'
import { isLocalAgentEndpoint, type AgentProviderApi } from '@xmcl/runtime-api'

const {
  enterBigPicture,
  defaultLaunch: bigPictureDefaultLaunch,
  autoOnGamepad: bigPictureAutoOnGamepad,
} = useBigPicture()
const { hasEverConnectedGamepad, connected: gamepadConnected } = useGamepad()

const { isNoEmptySpace, invalidGameDataPath } = injection(kCriticalStatus)
const getDirErroText = useGetDataDirErrorText()
const errorText = computed(() => isNoEmptySpace.value ? t('errors.DiskIsFull') : invalidGameDataPath.value ? getDirErroText(invalidGameDataPath.value) : undefined)
const env = injection(kEnvironment)
const flights = inject(kFlights, {})
const { relaunch } = useService(BaseServiceKey)
const {
  streamerMode,
  developerMode,
  apiEnvironment,
  selectedLocale,
  replaceNative,
  disableTelemetry,
  enableDiscord,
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
const apiEnvironmentRestartRequired = computed(() =>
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
const quickActionShortcutHint = computed(() => t('commandPalette.openHint', { shortcut: formatShortcutDisplay(quickActionShortcut.value || '') }))
const locales = computed(() => rawLocales.value.map(({ locale, name }) => ({ text: name, value: locale })))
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
const {
  apiKey: agentApiKey,
  endpoint: agentEndpoint,
  model: agentModel,
  api: agentApi,
  configured: agentConfigured,
  mode: agentProviderMode,
  error: agentSettingsError,
  resolvedEndpoint: agentResolvedEndpoint,
  resolvedModel: agentResolvedModel,
  updateApiKey: updateAgentApiKey,
  clearApiKey: clearAgentApiKey,
} = useAgentSettings()
const isLocalAgent = computed(() => isLocalAgentEndpoint(agentEndpoint.value))
const agentApiItems: Array<{ title: string; value: AgentProviderApi }> = [
  { title: 'OpenAI Chat Completions', value: 'openai-completions' },
  { title: 'OpenAI Responses', value: 'openai-responses' },
  { title: 'Anthropic Messages', value: 'anthropic-messages' },
  { title: 'Google Generative AI', value: 'google-generative-ai' },
]
const showAgentApiKey = ref(false)
// Re-hide the key when the field empties (provider switch, or the user cleared it)
// so the next key typed does not start out visible.
watch(agentApiKey, value => {
  if (!value) showAgentApiKey.value = false
})

const clearingAgentKey = ref(false)
/** Clear the field and forget whatever key is stored for the current provider. */
async function onClearAgentApiKey() {
  clearingAgentKey.value = true
  try {
    await clearAgentApiKey()
  } finally {
    clearingAgentKey.value = false
  }
}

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
