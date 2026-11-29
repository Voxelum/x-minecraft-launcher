<template>
  <SettingCard :title="t('setting.agentControl')" :subtitle="t('setting.agentControlDescription')" icon="hub">
    <SettingItemSwitcher
      v-model="enabled"
      data-testid="agent-control-enabled"
      :disabled="status?.enabledSource === 'env'"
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
          density="compact"
          hide-details
          style="max-width: 140px"
          :disabled="status?.portSource === 'env'"
          @update:model-value="onPort"
        />
      </template>
    </SettingItem>
    <v-divider class="my-3" />
    <SettingItem :title="t('setting.agentControlEndpoint')" :description="status?.endpoint || t('setting.agentControlEndpointOff')" />
    <v-divider class="my-3" />
    <SettingItem :title="t('setting.agentControlPairing')" :description="pairingDescription">
      <template #action>
        <v-btn data-testid="agent-control-revoke" size="small" variant="text" border :disabled="!status?.listening" @click="revoke">
          {{ t('setting.agentControlRevoke') }}
        </v-btn>
      </template>
    </SettingItem>
    <v-divider class="my-3" />
    <SettingItemSwitcher
      v-model="allowNewInstances"
      :title="t('setting.agentControlAllowNewInstances')"
      :description="t('setting.agentControlAllowNewInstancesDescription')"
    />
    <v-divider class="my-3" />
    <SettingItem :title="t('setting.agentControlRoots')" :description="t('setting.agentControlRootsDescription')">
      <template #action>
        <div class="d-flex flex-wrap justify-end">
          <v-checkbox
            v-for="root in roots"
            :key="root"
            :model-value="selectedRoots.includes(root)"
            :label="root"
            density="compact"
            hide-details
            :disabled="selectedRoots.length === 1 && selectedRoots.includes(root)"
            @update:model-value="toggleRoot(root, $event)"
          />
        </div>
      </template>
    </SettingItem>
    <v-divider class="my-3" />
    <SettingItem :title="t('setting.agentControlInstances')" :description="instanceDescription">
      <template #action>
        <v-textarea
          v-model="instanceText"
          data-testid="agent-control-instances"
          density="compact"
          hide-details
          rows="2"
          style="min-width: 280px"
          :placeholder="t('setting.agentControlInstancesPlaceholder')"
          @blur="saveInstances"
        />
      </template>
    </SettingItem>
  </SettingCard>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AgentControlServiceKey, type AgentControlStatus } from '@xmcl/runtime-api'
import { useService } from '@/composables'
import { injection } from '@/util/inject'
import { kSettingsState } from '@/composables/setting'
import SettingCard from '@/components/SettingCard.vue'
import SettingItem from '@/components/SettingItem.vue'
import SettingItemSwitcher from '@/components/SettingItemSwitcher.vue'

const roots = ['config', 'kubejs', 'defaultconfigs', 'scripts'] as const
type Root = (typeof roots)[number]

const { t } = useI18n()
const { state } = injection(kSettingsState)
const { getStatus, revokeSession } = useService(AgentControlServiceKey)
const status = ref<AgentControlStatus>()
const instanceText = ref('')

const enabled = computed({
  get: () => state.value?.agentControlEnabled ?? true,
  set: (value: boolean) => state.value?.agentControlEnabledSet(value),
})
const port = computed({
  get: () => state.value?.agentControlPort ?? 0,
  set: (value: number) => state.value?.agentControlPortSet(value),
})
const allowNewInstances = computed({
  get: () => state.value?.agentControlAllowNewInstances ?? true,
  set: (value: boolean) => state.value?.agentControlAllowNewInstancesSet(value),
})
const selectedRoots = computed(() => state.value?.agentControlWritableRoots ?? [...roots])

const enabledDescription = computed(() => status.value?.enabledSource === 'env'
  ? t('setting.agentControlEnabledEnv')
  : t('setting.agentControlEnabledDescription'))
const portDescription = computed(() => status.value?.portSource === 'env'
  ? t('setting.agentControlPortEnv', { port: status.value.port })
  : t('setting.agentControlPortDescription'))
const pairingDescription = computed(() => {
  if (!status.value) return ''
  return status.value.pairingCodePresent
    ? t('setting.agentControlPairingWaiting', { path: status.value.pairingCodePath })
    : t('setting.agentControlPairingIdle', { path: status.value.pairingCodePath, session: status.value.session })
})
const instanceDescription = computed(() => {
  const ids = status.value?.grant?.instanceIds ?? []
  return ids.length > 0
    ? t('setting.agentControlInstancesCurrent', { ids: ids.join(', ') })
    : t('setting.agentControlInstancesDescription')
})

function toggleRoot(root: Root, value: boolean | null) {
  const current = new Set(selectedRoots.value)
  if (value) current.add(root)
  else current.delete(root)
  const next = roots.filter((item) => current.has(item))
  if (next.length === 0) return
  state.value?.agentControlWritableRootsSet(next)
}

function saveInstances() {
  const ids = instanceText.value.split(/\n|,/).map((item) => item.trim()).filter((item) => item.length > 0)
  state.value?.agentControlInstanceIdsSet(ids)
}

function onPort(value: number | string) {
  const parsed = Number(value)
  if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) state.value?.agentControlPortSet(parsed)
}

async function refresh() {
  try {
    status.value = await getStatus()
    if (document.activeElement?.tagName !== 'TEXTAREA') {
      instanceText.value = (state.value?.agentControlInstanceIds ?? []).join('\n')
    }
  } catch {
    status.value = undefined
  }
}

async function revoke() {
  status.value = await revokeSession()
}

onMounted(refresh)
watch(() => [
  state.value?.agentControlEnabled,
  state.value?.agentControlPort,
  state.value?.agentControlAllowNewInstances,
  state.value?.agentControlWritableRoots?.join(','),
  state.value?.agentControlInstanceIds?.join(','),
], refresh)
</script>
