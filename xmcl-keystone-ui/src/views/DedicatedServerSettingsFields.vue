<template>
  <div class="flex flex-col gap-3">
    <div :class="layout === 'inline' ? 'grid grid-cols-1 gap-3 sm:grid-cols-2' : 'flex flex-col gap-3'">
      <v-text-field
        v-model="form.name"
        density="compact"
        hide-details="auto"
        variant="outlined"
        maxlength="48"
        :label="t('dedicatedServer.nameLabel')"
        :disabled="disabled"
        :data-testid="`${testIdPrefix}-name`"
      />
      <v-text-field
        v-model="form.motd"
        density="compact"
        hide-details="auto"
        variant="outlined"
        maxlength="120"
        :label="t('dedicatedServer.motdLabel')"
        :placeholder="t('dedicatedServer.motdPlaceholder')"
        :disabled="disabled"
        :data-testid="`${testIdPrefix}-motd`"
      />
    </div>

    <div :class="layout === 'inline' ? 'grid grid-cols-2 gap-3 sm:grid-cols-4' : 'grid grid-cols-2 gap-3'">
      <v-text-field
        v-model.number="form.maxPlayers"
        type="number"
        min="1"
        :max="limits.maxPlayers"
        density="compact"
        hide-details="auto"
        variant="outlined"
        :label="t('dedicatedServer.maxPlayersLabel')"
        :disabled="disabled"
        :data-testid="`${testIdPrefix}-max-players`"
      />
      <v-text-field
        v-model.number="form.viewDistance"
        type="number"
        min="2"
        :max="limits.maxViewDistance"
        density="compact"
        hide-details="auto"
        variant="outlined"
        :label="t('dedicatedServer.viewDistanceLabel')"
        :disabled="disabled"
        :data-testid="`${testIdPrefix}-view-distance`"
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
        :disabled="disabled"
        :data-testid="`${testIdPrefix}-gamemode`"
      />
      <v-select
        v-model="form.difficulty"
        :items="difficultyItems"
        item-title="title"
        item-value="value"
        density="compact"
        hide-details="auto"
        variant="outlined"
        :label="t('dedicatedServer.difficultyLabel')"
        :disabled="disabled"
        :data-testid="`${testIdPrefix}-difficulty`"
      />
    </div>

    <div class="grid grid-cols-1 gap-1 sm:grid-cols-3">
      <v-switch
        v-model="form.onlineMode"
        color="primary"
        density="compact"
        hide-details
        :label="t('dedicatedServer.onlineModeLabel')"
        :disabled="disabled"
        :data-testid="`${testIdPrefix}-online-mode`"
      />
      <v-switch
        v-model="form.pvp"
        color="primary"
        density="compact"
        hide-details
        :label="t('dedicatedServer.pvpLabel')"
        :disabled="disabled"
        :data-testid="`${testIdPrefix}-pvp`"
      />
      <v-switch
        v-model="form.whitelistEnabled"
        color="primary"
        density="compact"
        hide-details
        :label="t('dedicatedServer.whitelistLabel')"
        :disabled="disabled"
        :data-testid="`${testIdPrefix}-whitelist`"
      />
    </div>

    <div v-if="layout === 'dialog'">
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
        :disabled="disabled"
        :data-testid="`${testIdPrefix}-idle`"
      />
      <div class="mt-1.5 flex flex-wrap gap-1.5">
        <v-chip
          v-for="preset in idlePresets"
          :key="preset"
          size="x-small"
          :color="form.idleAutoStopMinutes === preset ? 'primary' : undefined"
          :variant="form.idleAutoStopMinutes === preset ? 'tonal' : 'outlined'"
          :disabled="disabled"
          @click="form.idleAutoStopMinutes = preset"
        >
          {{ preset === 0 ? t('dedicatedServer.idleAutoStopOff') : t('dedicatedServer.idleAutoStopPreset', { minutes: preset }) }}
        </v-chip>
      </div>
    </div>

    <div v-else class="sub-panel rounded-lg px-3 py-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="text-xs font-medium">{{ t('dedicatedServer.idleAutoStopLabel') }}</div>
          <div class="text-[11px] opacity-65">{{ t('dedicatedServer.idleAutoStopHint') }}</div>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <v-chip
            v-for="preset in idlePresets"
            :key="preset"
            size="x-small"
            :color="form.idleAutoStopMinutes === preset ? 'primary' : undefined"
            :variant="form.idleAutoStopMinutes === preset ? 'tonal' : 'outlined'"
            :disabled="disabled"
            @click="form.idleAutoStopMinutes = preset"
          >
            {{ preset === 0 ? t('dedicatedServer.idleAutoStopOff') : t('dedicatedServer.idleAutoStopPreset', { minutes: preset }) }}
          </v-chip>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { resolveDedicatedTierLimits } from '@/util/dedicatedRental'
import type { DedicatedRentalOffer } from '@xmcl/runtime-api'

export interface DedicatedServerSettingsFormState {
  name: string
  idleAutoStopMinutes: number
  motd: string
  maxPlayers: number
  viewDistance: number
  difficulty: string
  gamemode: string
  onlineMode: boolean
  pvp: boolean
  whitelistEnabled: boolean
}

const props = withDefaults(defineProps<{
  form: DedicatedServerSettingsFormState
  offer?: Pick<DedicatedRentalOffer, 'offerId' | 'tier' | 'displayName' | 'memoryGiB'>
  disabled?: boolean
  layout?: 'dialog' | 'inline'
  testIdPrefix?: string
}>(), {
  disabled: false,
  layout: 'dialog',
  testIdPrefix: 'dedicated-settings',
})

const { t } = useI18n()

const idlePresets = [0, 15, 20, 30, 60]

const limits = computed(() => resolveDedicatedTierLimits(props.offer))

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
</script>
