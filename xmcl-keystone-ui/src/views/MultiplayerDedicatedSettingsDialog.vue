<template>
  <v-dialog
    :model-value="modelValue"
    max-width="560"
    :persistent="saving"
    @update:model-value="onModelValueUpdate"
  >
    <v-card v-if="service" data-testid="dedicated-settings-dialog">
      <v-card-item>
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <v-icon color="primary" size="20">settings</v-icon>
              <span class="text-lg font-semibold truncate">
                {{ t('dedicatedServer.settingsTitle') }}
              </span>
            </div>
            <div class="mt-0.5 text-xs opacity-70 truncate">
              {{ service.name }}
            </div>
          </div>
          <v-btn
            icon="close"
            variant="text"
            size="small"
            rounded="pill"
            :disabled="saving"
            :aria-label="t('shared.close')"
            @click="close"
          />
        </div>
      </v-card-item>

      <v-card-text class="flex flex-col gap-3.5 pt-1">
        <v-alert
          v-if="isRunning"
          type="info"
          variant="tonal"
          density="compact"
        >
          {{ t('dedicatedServer.settingsNextStartHint') }}
        </v-alert>

        <v-alert
          v-if="errorMessage"
          type="error"
          variant="tonal"
          density="compact"
        >
          {{ errorMessage }}
        </v-alert>

        <DedicatedServerSettingsFields
          :form="form"
          :offer="service.offer"
          :disabled="saving"
          layout="dialog"
          test-id-prefix="dedicated-settings"
        />
      </v-card-text>

      <v-card-actions class="gap-2">
        <v-spacer />
        <v-btn
          variant="text"
          :disabled="saving"
          @click="close"
        >
          {{ t('shared.cancel') }}
        </v-btn>
        <v-btn
          color="primary"
          :loading="saving"
          data-testid="dedicated-settings-save-btn"
          @click="save"
        >
          {{ t('dedicatedServer.settingsSave') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import { formatDedicatedRentalError, resolveDedicatedTierLimits } from '@/util/dedicatedRental'
import {
  DedicatedRentalServiceKey,
  type DedicatedRentalServiceRecord,
  type DedicatedRentalUpdateInput,
} from '@xmcl/runtime-api'
import DedicatedServerSettingsFields, { type DedicatedServerSettingsFormState } from './DedicatedServerSettingsFields.vue'

const props = defineProps<{
  modelValue: boolean
  service?: DedicatedRentalServiceRecord
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'saved', service: DedicatedRentalServiceRecord): void
}>()

const { t } = useI18n()
const dedicatedService = useService(DedicatedRentalServiceKey)

const saving = ref(false)
const errorMessage = ref<string>()

const form = reactive<DedicatedServerSettingsFormState>({
  name: '',
  idleAutoStopMinutes: 20,
  motd: '',
  maxPlayers: 10,
  viewDistance: 10,
  difficulty: 'normal',
  gamemode: 'survival',
  onlineMode: true,
  pvp: true,
  whitelistEnabled: false,
})

const tierLimits = computed(() => resolveDedicatedTierLimits(props.service?.offer))

const isRunning = computed(() => {
  const stage = props.service?.activeAllocation?.stage
  return !!stage && stage !== 'released' && stage !== 'failed'
})

watch(
  () => [props.modelValue, props.service] as const,
  ([open, service]) => {
    if (!open || !service) return
    errorMessage.value = undefined
    const limits = resolveDedicatedTierLimits(service.offer)
    form.name = service.name || ''
    form.idleAutoStopMinutes = service.idleAutoStopMinutes ?? 20
    form.motd = service.modpack?.motd ?? ''
    form.maxPlayers = Math.min(limits.maxPlayers, service.modpack?.maxPlayers ?? limits.maxPlayers)
    form.viewDistance = Math.min(limits.maxViewDistance, service.modpack?.viewDistance ?? Math.min(10, limits.maxViewDistance))
    form.difficulty = service.modpack?.difficulty ?? 'normal'
    form.gamemode = service.modpack?.gamemode ?? 'survival'
    form.onlineMode = service.modpack?.onlineMode ?? true
    form.pvp = service.modpack?.pvp ?? true
    form.whitelistEnabled = service.modpack?.whitelistEnabled ?? false
  },
  { immediate: true },
)

function onModelValueUpdate(val: boolean) {
  if (!val && saving.value) return
  emit('update:modelValue', val)
}

function close() {
  if (saving.value) return
  emit('update:modelValue', false)
}

async function save() {
  const service = props.service
  if (!service) return
  saving.value = true
  errorMessage.value = undefined
  try {
    const limits = tierLimits.value
    const payload: DedicatedRentalUpdateInput = {
      name: form.name.trim() || undefined,
      idleAutoStopMinutes: Math.max(0, Math.min(1440, Math.round(Number(form.idleAutoStopMinutes) || 0))),
      motd: form.motd.trim(),
      maxPlayers: Math.max(1, Math.min(limits.maxPlayers, Math.round(Number(form.maxPlayers) || limits.maxPlayers))),
      viewDistance: Math.max(2, Math.min(limits.maxViewDistance, Math.round(Number(form.viewDistance) || 10))),
      difficulty: form.difficulty,
      gamemode: form.gamemode,
      onlineMode: form.onlineMode,
      pvp: form.pvp,
      whitelistEnabled: form.whitelistEnabled,
    }
    const updated = await dedicatedService.updateDedicatedRentalService(service.serviceId, payload)
    emit('saved', updated)
    emit('update:modelValue', false)
  } catch (err) {
    errorMessage.value = formatDedicatedRentalError(err, t, 'dedicatedServer.settingsSaveError')
  } finally {
    saving.value = false
  }
}
</script>
