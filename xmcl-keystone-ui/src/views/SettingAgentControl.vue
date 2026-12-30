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
let settleTimer: ReturnType<typeof setInterval> | undefined
let settleDeadline = 0
let refreshSeq = 0

function stopSettling() {
  settling.value = false
  if (settleTimer !== undefined) clearInterval(settleTimer)
  settleTimer = undefined
}

async function settleTick() {
  await refresh()
  const expected = state.value?.agentControlEnabled ?? true
  if (status.value?.listening === expected) {
    stopSettling()
    return
  }
  if (Date.now() >= settleDeadline) stopSettling()
}

watch(() => state.value?.agentControlEnabled, (enabled, previous) => {
  if (previous === undefined || enabled === previous) return
  if (status.value?.enabledSource === 'env') return
  settling.value = true
  settleDeadline = Date.now() + 8000
  if (settleTimer !== undefined) clearInterval(settleTimer)
  settleTimer = setInterval(() => void settleTick(), 400)
  void settleTick()
})

onMounted(refresh)
watch(() => [state.value?.agentControlEnabled, state.value?.agentControlPort], refresh)
onUnmounted(stopSettling)
</script>
