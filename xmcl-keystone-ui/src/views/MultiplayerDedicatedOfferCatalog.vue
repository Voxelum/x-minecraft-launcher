<template>
  <div v-if="regionGroups.length" class="grid gap-3">
    <div
      class="value-prop-card surface-card theme-card"
      :class="compact ? 'p-3.5' : 'p-4'"
      data-testid="dedicated-value-prop"
    >
      <div class="flex flex-wrap items-center gap-2">
        <v-chip size="x-small" variant="tonal" color="primary" prepend-icon="schedule">
          {{ t('dedicatedServer.valuePropEyebrow') }}
        </v-chip>
      </div>
      <div class="mt-2 text-base font-bold leading-snug">
        {{ t('dedicatedServer.valuePropTitle') }}
      </div>
      <div class="mt-1 text-xs leading-relaxed opacity-80">
        {{ t('dedicatedServer.valuePropDescription') }}
      </div>
      <div class="mt-2.5 flex flex-wrap gap-1.5">
        <span class="value-prop-chip">
          <v-icon size="13" color="primary">play_circle</v-icon>
          <span>{{ t('dedicatedServer.valuePropStart') }}</span>
        </span>
        <span class="value-prop-chip">
          <v-icon size="13" color="success">pause_circle</v-icon>
          <span>{{ t('dedicatedServer.valuePropPause') }}</span>
        </span>
        <span class="value-prop-chip">
          <v-icon size="13" color="info">cloud_done</v-icon>
          <span>{{ t('dedicatedServer.valuePropWorld') }}</span>
        </span>
        <span class="value-prop-chip" data-testid="dedicated-value-prop-ai">
          <v-icon size="13" color="secondary">auto_awesome</v-icon>
          <span>{{ t('dedicatedServer.valuePropAiTroubleshooting', { count: effectiveAiEscalationsPerPeriod }) }}</span>
        </span>
      </div>
    </div>

    <div v-if="!hideHeader" class="text-xs font-semibold uppercase tracking-wide opacity-60">
      {{ t('dedicatedServer.availableOffers') }}
    </div>

    <MultiplayerDedicatedRegionMap
      v-if="regionGroups.length > 1"
      :regions="regionGroups"
      :selected-region-code="selectedRegionGroup?.regionCode"
      :nearest-region-code="nearestRegionCode"
      @select="selectRegion"
    />

    <div v-if="selectedRegionGroup && !selectedRegionGroup.available" class="text-xs opacity-75">
      {{ t('dedicatedServer.regionLabel') }}: {{ selectedRegionGroup.regionName }} ·
      {{ t('dedicatedServer.regionUnavailableHint') }}
    </div>

    <div class="grid gap-4 md:grid-cols-3">
      <div
        v-for="offer in displayedOffers"
        :key="`${offer.offerId}@${offer.version}`"
        role="button"
        :tabindex="isOfferAvailable(offer) ? 0 : -1"
        data-testid="dedicated-offer-card"
        :data-tier="offerMeta(offer).tier"
        class="plan-card surface-card-clickable theme-card flex flex-col justify-between"
        :class="[
          compact ? 'p-4' : 'p-5',
          `plan-card--${offerMeta(offer).tier}`,
          { 'plan-card--disabled': !isOfferAvailable(offer) },
        ]"
        @click="selectOffer(offer)"
        @keydown.enter.prevent="selectOffer(offer)"
        @keydown.space.prevent="selectOffer(offer)"
      >
        <div>
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div
                class="plan-card__title text-3xl font-extrabold tracking-tight leading-none"
                :class="tierTitleClass(offer)"
              >
                {{ offerMeta(offer).shortTitle }}
              </div>
              <div v-if="offer.recommendedPlayers" class="mt-2">
                <v-chip
                  size="x-small"
                  variant="tonal"
                  :color="tierColor(offer)"
                  prepend-icon="groups"
                >
                  {{ offer.recommendedPlayers }}
                </v-chip>
              </div>
            </div>
            <v-chip
              v-if="offer.availabilityStatus === 'coming_soon'"
              size="x-small"
              variant="tonal"
              color="warning"
            >
              {{ t('dedicatedServer.comingSoon') }}
            </v-chip>
            <v-chip
              v-else-if="offerMeta(offer).tier === 'lodge'"
              size="x-small"
              variant="tonal"
              color="info"
            >
              {{ t('dedicatedServer.tierRecommendedBadge') }}
            </v-chip>
          </div>

          <div v-if="tierPitch(offer)" class="mt-2.5 text-xs leading-relaxed opacity-80">
            {{ tierPitch(offer) }}
          </div>

          <div
            v-if="isDedicatedOfferHourly(offer)"
            class="value-hero mt-3.5"
            :class="`value-hero--${offerMeta(offer).tier}`"
          >
            <div class="flex items-start gap-2">
              <v-icon size="16" :color="tierColor(offer)" class="mt-0.5 shrink-0">savings</v-icon>
              <div class="min-w-0">
                <div class="text-xs font-bold leading-snug">
                  {{
                    t('dedicatedServer.weeklyValuePitch', {
                      hours: DEFAULT_DEDICATED_EXAMPLE_WEEKLY_HOURS,
                      price: formatMoney(offer.currency, estimateDedicatedMonthlyTotalForWeeklyHours(offer)),
                    })
                  }}
                </div>
                <div
                  v-if="monthlySavings(offer) > 0"
                  class="mt-0.5 text-[11px] font-medium opacity-80"
                >
                  {{
                    t('dedicatedServer.weeklySavings', {
                      savings: formatMoney(offer.currency, monthlySavings(offer)),
                    })
                  }}
                </div>
              </div>
            </div>
          </div>

          <div class="mt-3.5 pt-3 plan-card__pricing">
            <div class="flex items-baseline gap-1.5">
              <span class="text-2xl font-bold">
                {{ formatMoney(offer.currency, offer.monthlyBaseMinor) }}
              </span>
              <span class="text-xs opacity-70">{{ t('dedicatedServer.perMonth') }}</span>
            </div>
            <div v-if="isDedicatedOfferHourly(offer)" class="mt-1 text-xs opacity-70">
              {{
                t('dedicatedServer.hourlyRate', {
                  hourly: formatMoney(offer.currency, offer.hourlyMinor),
                  hours: Math.max(1, Math.round(offer.minimumSeconds / 3600)),
                })
              }}
            </div>
          </div>
        </div>

        <div class="mt-4">
          <div class="mb-2.5 text-[11px] opacity-60">
            {{ offer.vcpu }} vCPU · {{ offer.memoryGiB }} GiB RAM ·
            {{ t('dedicatedServer.storageQuota', { size: offer.maxStorageGiB }) }}
          </div>
          <v-btn
            block
            :color="tierColor(offer)"
            variant="tonal"
            append-icon="arrow_forward"
            data-testid="dedicated-offer-select-btn"
            :disabled="!isOfferAvailable(offer)"
            @click.stop="selectOffer(offer)"
          >
            {{ isOfferAvailable(offer) ? t('dedicatedServer.selectPlan') : t('dedicatedServer.comingSoon') }}
          </v-btn>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import {
  DEFAULT_DEDICATED_EXAMPLE_WEEKLY_HOURS,
  estimateDedicatedMonthlySavingsForWeeklyHours,
  estimateDedicatedMonthlyTotalForWeeklyHours,
  formatDedicatedMoney,
  getDedicatedTierPresentation,
  groupDedicatedOffersByRegion,
  inferNearestDedicatedRegion,
  isDedicatedOfferHourly,
  resolveDedicatedOfferTierMeta,
} from '@/util/dedicatedRental'
import type { DedicatedRentalOffer } from '@xmcl/runtime-api'
import MultiplayerDedicatedRegionMap from './MultiplayerDedicatedRegionMap.vue'

const props = defineProps<{
  offers: DedicatedRentalOffer[]
  recommendedRegionCode?: string
  aiEscalationsPerPeriod?: number
  compact?: boolean
  hideHeader?: boolean
}>()

const effectiveAiEscalationsPerPeriod = computed(() => props.aiEscalationsPerPeriod ?? 10)

const emit = defineEmits<{
  (e: 'select', offer: DedicatedRentalOffer): void
}>()

const { t, locale } = useI18n()

const selectedRegionCode = ref<string>()

const regionGroups = computed(() => groupDedicatedOffersByRegion(props.offers))

const nearestRegionCode = computed(() => {
  const groups = regionGroups.value
  if (!groups.length) return undefined
  const availableCodes = groups.filter((g) => g.available).map((g) => g.regionCode)
  const candidateCodes = availableCodes.length ? availableCodes : groups.map((g) => g.regionCode)
  let timeZone: string | undefined
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    timeZone = undefined
  }
  const languages = typeof navigator !== 'undefined' ? navigator.languages : undefined
  return inferNearestDedicatedRegion({
    recommendedRegionCode: props.recommendedRegionCode,
    timeZone,
    locale: locale.value,
    languages,
    availableRegionCodes: candidateCodes,
  })
})

const selectedRegionGroup = computed(() => {
  const selected = selectedRegionCode.value
  if (!selected) return regionGroups.value[0]
  return regionGroups.value.find((group) => group.regionCode === selected) || regionGroups.value[0]
})

const displayedOffers = computed(() => selectedRegionGroup.value?.offers.slice(0, 3) ?? [])

watch(
  [regionGroups, nearestRegionCode],
  ([groups, nearest]) => {
    if (!groups.length) {
      selectedRegionCode.value = undefined
      return
    }
    if (
      selectedRegionCode.value &&
      groups.some((group) => group.regionCode === selectedRegionCode.value)
    ) {
      return
    }
    selectedRegionCode.value =
      nearest || groups.find((group) => group.available)?.regionCode || groups[0].regionCode
  },
  { immediate: true },
)

function offerMeta(offer: DedicatedRentalOffer) {
  return resolveDedicatedOfferTierMeta(offer)
}

function tierColor(offer: DedicatedRentalOffer) {
  return getDedicatedTierPresentation(offer).color
}

function tierTitleClass(offer: DedicatedRentalOffer) {
  switch (offerMeta(offer).tier) {
    case 'camp':
      return 'text-success'
    case 'lodge':
      return 'text-info'
    case 'village':
      return 'text-warning'
    default:
      return 'text-primary'
  }
}

function tierPitch(offer: DedicatedRentalOffer) {
  switch (offerMeta(offer).tier) {
    case 'camp':
      return t('dedicatedServer.tierPitchCamp')
    case 'lodge':
      return t('dedicatedServer.tierPitchLodge')
    case 'village':
      return t('dedicatedServer.tierPitchVillage')
    default:
      return offer.description || ''
  }
}

function monthlySavings(offer: DedicatedRentalOffer) {
  return estimateDedicatedMonthlySavingsForWeeklyHours(offer)
}

function isOfferAvailable(offer: DedicatedRentalOffer) {
  return offer.availabilityStatus !== 'coming_soon'
}

function selectRegion(regionCode: string) {
  selectedRegionCode.value = regionCode
}

function selectOffer(offer: DedicatedRentalOffer) {
  if (!isOfferAvailable(offer)) return
  emit('select', offer)
}

function formatMoney(currency: string, amountMinor: number) {
  return formatDedicatedMoney(currency, amountMinor, locale.value)
}
</script>

<style scoped>
.value-prop-card {
  border-radius: var(--card-radius, 16px);
  border: 1px solid rgba(var(--v-theme-primary), 0.22);
  background: linear-gradient(
    135deg,
    rgba(var(--v-theme-primary), 0.08) 0%,
    rgba(var(--v-theme-success), 0.05) 100%
  );
}

.value-prop-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 0.72rem;
  font-weight: 500;
  background: rgba(var(--v-theme-on-surface), 0.06);
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}

.plan-card {
  border-radius: var(--card-radius, 16px);
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
  background: var(--surface-bg);
}

.plan-card--camp:hover {
  border-color: rgba(var(--v-theme-success), 0.45);
}

.plan-card--lodge:hover {
  border-color: rgba(var(--v-theme-info), 0.45);
}

.plan-card--village:hover {
  border-color: rgba(var(--v-theme-warning), 0.45);
}

.plan-card__pricing {
  border-top: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
}

.plan-card--disabled {
  opacity: 0.72;
  cursor: default;
}

.value-hero {
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.05);
  border: 1px solid rgba(var(--v-theme-on-surface), 0.09);
}

.value-hero--camp {
  background: rgba(var(--v-theme-success), 0.09);
  border-color: rgba(var(--v-theme-success), 0.22);
}

.value-hero--lodge {
  background: rgba(var(--v-theme-info), 0.09);
  border-color: rgba(var(--v-theme-info), 0.22);
}

.value-hero--village {
  background: rgba(var(--v-theme-warning), 0.09);
  border-color: rgba(var(--v-theme-warning), 0.22);
}
</style>
