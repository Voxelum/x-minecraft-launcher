<template>
  <SettingCard>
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
    />
  </SettingCard>
</template>

<script lang="ts" setup>
import { pollStatus } from './pollStatus'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AgentControlServiceKey, type AgentControlStatus } from '@xmcl/runtime-api'
import { useService } from '@/composables'
import { injection } from '@/util/inject'
import { kSettingsState } from '@/composables/setting'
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
onUnmounted(() => stopPolling?.())
</script>
