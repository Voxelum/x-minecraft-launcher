<template>
  <div class="flex flex-col gap-4">
    <!-- LLM provider credentials for the built-in agent -->
    <SettingCard :title="t('setting.aiAgentProviderTitle')" icon="smart_toy">
      <SettingItem
        :title="t('setting.aiAgentApiKey')"
        :description="t('setting.aiAgentApiKeyDescription')"
      >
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
            :placeholder="
              agentConfigured ? t('setting.aiAgentApiKeyStored') : t('setting.aiAgentApiKeyEmpty')
            "
            :loading="clearingAgentKey"
            @update:model-value="updateAgentApiKey($event ?? '')"
          >
            <template #append-inner>
              <!-- The stored key is never read back, so the toggle only has
                      something to reveal while the user is typing a new one. -->
              <v-btn
                v-if="agentApiKey"
                icon
                variant="text"
                size="small"
                @click="showAgentApiKey = !showAgentApiKey"
              >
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

      <SettingItem
        :title="t('setting.aiAgentModel')"
        :description="t('setting.aiAgentModelDescription')"
      >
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
            :placeholder="
              agentProviderMode === 'custom'
                ? t('setting.aiAgentModelPlaceholder')
                : agentResolvedModel
            "
          />
        </template>
      </SettingItem>

      <v-divider class="my-3" />

      <SettingItem
        :title="t('setting.aiAgentEndpoint')"
        :description="t('setting.aiAgentEndpointDescription')"
      >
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
            :placeholder="
              agentProviderMode === 'custom'
                ? t('setting.aiAgentEndpointPlaceholder')
                : agentResolvedEndpoint
            "
          />
        </template>
      </SettingItem>

      <v-divider class="my-3" />

      <SettingItem :title="t('setting.aiAgentApiProtocol')" :description="t('setting.aiAgentApiProtocolDescription')">
        <template #title>
          <v-icon start size="small" color="primary">api</v-icon>
          {{ t('setting.aiAgentApiProtocol') }}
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

    <!-- Loopback MCP server exposure -->
    <SettingCard :title="t('setting.agentControlServerTitle')" icon="dns">
      <SettingItemSwitcher
        v-model="enabled"
        data-testid="agent-control-enabled"
        :disabled="status?.enabledSource === 'env' || settling"
        :title="t('setting.agentControlEnabled')"
        :description="enabledDescription"
        icon="power_settings_new"
      />
      <v-divider class="my-3" />
      <SettingItem :title="t('setting.agentControlPort')" :description="portDescription">
        <template #title>
          <v-icon start size="small" color="primary">cable</v-icon>
          {{ t('setting.agentControlPort') }}
        </template>
        <template #action>
          <v-text-field
            v-model.number="port"
            data-testid="agent-control-port"
            type="number"
            min="0"
            max="65535"
            :label="t('setting.agentControlPort')"
            density="compact"
            variant="outlined"
            hide-details
            style="max-width: 140px"
            :disabled="status?.portSource === 'env'"
            @update:model-value="onPort"
          />
        </template>
      </SettingItem>
      <v-divider class="my-3" />
      <SettingItem
        :title="t('setting.agentControlEndpoint')"
        :description="status?.endpoint || t('setting.agentControlEndpointOff')"
      >
        <template #title>
          <v-icon start size="small" color="primary">lan</v-icon>
          {{ t('setting.agentControlEndpoint') }}
        </template>
      </SettingItem>
    </SettingCard>
  </div>
</template>

<script lang="ts" setup>
import { pollStatus } from './pollStatus'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AgentControlServiceKey, isLocalAgentEndpoint, type AgentControlStatus, type AgentProviderApi } from '@xmcl/runtime-api'
import { useService } from '@/composables'
import { injection } from '@/util/inject'
import { kSettingsState } from '@/composables/setting'
import { useAgentSettings } from '@/composables/agent/settings'
import SettingCard from '@/components/SettingCard.vue'
import SettingItem from '@/components/SettingItem.vue'
import SettingItemSwitcher from '@/components/SettingItemSwitcher.vue'

const { t } = useI18n()
const { state } = injection(kSettingsState)
const { getStatus } = useService(AgentControlServiceKey)
const status = ref<AgentControlStatus>()

const enabled = computed({
  get: () => state.value?.agentControlEnabled ?? true,
  set: (value: boolean) => state.value?.agentControlEnabledSet(value),
})
const port = computed({
  get: () => state.value?.agentControlPort ?? 0,
  set: (value: number) => state.value?.agentControlPortSet(value),
})

const enabledDescription = computed(() =>
  status.value?.enabledSource === 'env'
    ? t('setting.agentControlEnabledEnv')
    : t('setting.agentControlEnabledDescription'),
)
const portDescription = computed(() =>
  status.value?.portSource === 'env'
    ? t('setting.agentControlPortEnv', { port: status.value.port })
    : t('setting.agentControlPortDescription'),
)

function onPort(value: number | string) {
  const parsed = Number(value)
  if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535)
    state.value?.agentControlPortSet(parsed)
}

async function refresh() {
  // Out-of-order responses would resurrect a stale status; keep only the latest.
  const seq = ++refreshSeq
  try {
    const next = await getStatus()
    if (seq !== refreshSeq) return
    status.value = next
  } catch {
    if (seq !== refreshSeq) return
    status.value = undefined
  }
}

// The server needs a moment to stop/relisten after the switch flips. Disable
// the switch until the actual state catches up so rapid clicks cannot queue
// transitions and the card cannot show a stale listening state.
const settling = ref(false)
let refreshSeq = 0
let stopPolling: (() => void) | undefined

watch(() => [state.value?.agentControlEnabled, state.value?.agentControlPort] as const, ([enabled], [previous]) => {
  const poll = settling.value || (previous !== undefined && enabled !== previous && status.value?.enabledSource !== 'env')
  stopPolling?.()
  if (!poll) {
    void refresh()
    return
  }
  settling.value = true
  stopPolling = pollStatus(refresh, () => status.value?.listening === (enabled ?? true), () => { settling.value = false })
})

onMounted(refresh)

// LLM provider configuration for the built-in agent (moved here from the
// General card so all agent-related settings live in one section).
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
watch(agentApiKey, (value) => {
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

onUnmounted(() => stopPolling?.())
</script>

<style scoped>
.setting-item-input {
  min-width: 320px;
  max-width: 460px;
}
</style>
