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

        <v-text-field
          v-model="form.name"
          density="compact"
          hide-details="auto"
          variant="outlined"
          maxlength="48"
          :label="t('dedicatedServer.nameLabel')"
          :disabled="saving"
          data-testid="dedicated-settings-name-input"
        />

        <div>
          <v-text-field
            v-model.number="form.idleAutoStopMinutes"
            type="number"
            min="0"
            max="1440"
            density="compact"
            hide-details="auto"
            variant="outlined"
            :label="t('dedicatedServer.idleAutoStopLabel')"
            :hint="t('dedicatedServer.idleAutoStopHint')"
            persistent-hint
            :disabled="saving"
            data-testid="dedicated-settings-idle-input"
          />
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            <v-chip
              v-for="preset in idlePresets"
              :key="preset"
              size="x-small"
              :color="form.idleAutoStopMinutes === preset ? 'primary' : undefined"
              :variant="form.idleAutoStopMinutes === preset ? 'tonal' : 'outlined'"
              :disabled="saving"
              @click="form.idleAutoStopMinutes = preset"
            >
              {{ preset === 0 ? t('dedicatedServer.idleAutoStopOff') : t('dedicatedServer.idleAutoStopPreset', { minutes: preset }) }}
            </v-chip>
          </div>
        </div>

        <v-text-field
          v-model="form.motd"
          density="compact"
          hide-details="auto"
          variant="outlined"
          maxlength="120"
          :label="t('dedicatedServer.motdLabel')"
          :placeholder="t('dedicatedServer.motdPlaceholder')"
          :disabled="saving"
          data-testid="dedicated-settings-motd-input"
        />

        <div class="grid grid-cols-2 gap-3">
          <v-text-field
            v-model.number="form.maxPlayers"
            type="number"
            min="1"
            max="200"
            density="compact"
            hide-details="auto"
            variant="outlined"
            :label="t('dedicatedServer.maxPlayersLabel')"
            :disabled="saving"
            data-testid="dedicated-settings-max-players-input"
          />
          <v-text-field
            v-model.number="form.viewDistance"
            type="number"
            min="2"
            max="32"
            density="compact"
            hide-details="auto"
            variant="outlined"
            :label="t('dedicatedServer.viewDistanceLabel')"
            :disabled="saving"
            data-testid="dedicated-settings-view-distance-input"
          />
        </div>

        <div class="grid grid-cols-2 gap-3">
          <v-select
            v-model="form.difficulty"
            :items="difficultyItems"
            item-title="title"
            item-value="value"
            density="compact"
            hide-details="auto"
            variant="outlined"
            :label="t('dedicatedServer.difficultyLabel')"
            :disabled="saving"
            data-testid="dedicated-settings-difficulty-select"
          />
          <v-select
            v-model="form.gamemode"
            :items="gamemodeItems"
            item-title="title"
            item-value="value"
            density="compact"
            hide-details="auto"
            variant="outlined"
            :label="t('dedicatedServer.gamemodeLabel')"
            :disabled="saving"
            data-testid="dedicated-settings-gamemode-select"
          />
        </div>

        <div class="grid grid-cols-1 gap-1 sm:grid-cols-3">
          <v-switch
            v-model="form.onlineMode"
            color="primary"
            density="compact"
            hide-details
            :label="t('dedicatedServer.onlineModeLabel')"
            :disabled="saving"
            data-testid="dedicated-settings-online-mode-switch"
          />
          <v-switch
            v-model="form.pvp"
            color="primary"
            density="compact"
            hide-details
            :label="t('dedicatedServer.pvpLabel')"
            :disabled="saving"
            data-testid="dedicated-settings-pvp-switch"
          />
          <v-switch
            v-model="form.whitelistEnabled"
            color="primary"
            density="compact"
            hide-details
            :label="t('dedicatedServer.whitelistLabel')"
            :disabled="saving"
            data-testid="dedicated-settings-whitelist-switch"
          />
        </div>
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
import { getErrorMessage } from '@/util/error'
import {
  DedicatedRentalServiceKey,
  type DedicatedRentalServiceRecord,
  type DedicatedRentalUpdateInput,
} from '@xmcl/runtime-api'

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

const idlePresets = [0, 15, 20, 30, 60]

const form = reactive({
  name: '',
  idleAutoStopMinutes: 20,
  motd: '',
  maxPlayers: 20,
  viewDistance: 10,
  difficulty: 'normal',
  gamemode: 'survival',
  onlineMode: true,
  pvp: true,
  whitelistEnabled: false,
})

const difficultyItems = computed(() => [
  { value: 'peaceful', title: t('dedicatedServer.difficulty.peaceful') },
  { value: 'easy', title: t('dedicatedServer.difficulty.easy') },
  { value: 'normal', title: t('dedicatedServer.difficulty.normal') },
  { value: 'hard', title: t('dedicatedServer.difficulty.hard') },
])

const gamemodeItems = computed(() => [
  { value: 'survival', title: t('dedicatedServer.gamemode.survival') },
  { value: 'creative', title: t('dedicatedServer.gamemode.creative') },
  { value: 'adventure', title: t('dedicatedServer.gamemode.adventure') },
  { value: 'spectator', title: t('dedicatedServer.gamemode.spectator') },
])

const isRunning = computed(() => {
  const stage = props.service?.activeAllocation?.stage
  return !!stage && stage !== 'released' && stage !== 'failed'
})

watch(
  () => [props.modelValue, props.service] as const,
  ([open, service]) => {
    if (!open || !service) return
    errorMessage.value = undefined
    form.name = service.name || ''
    form.idleAutoStopMinutes = service.idleAutoStopMinutes ?? 20
    form.motd = service.modpack?.motd ?? ''
    form.maxPlayers = service.modpack?.maxPlayers ?? 20
    form.viewDistance = service.modpack?.viewDistance ?? 10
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
    const payload: DedicatedRentalUpdateInput = {
      name: form.name.trim() || undefined,
      idleAutoStopMinutes: Math.max(0, Math.round(Number(form.idleAutoStopMinutes) || 0)),
      motd: form.motd.trim(),
      maxPlayers: Math.max(1, Math.min(200, Math.round(Number(form.maxPlayers) || 20))),
      viewDistance: Math.max(2, Math.min(32, Math.round(Number(form.viewDistance) || 10))),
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
    errorMessage.value = getErrorMessage(err) || t('dedicatedServer.settingsSaveError')
  } finally {
    saving.value = false
  }
}
</script>
