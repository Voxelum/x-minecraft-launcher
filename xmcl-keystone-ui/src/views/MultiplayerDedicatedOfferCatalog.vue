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
        <span v-if="aiVisible" class="value-prop-chip" data-testid="dedicated-value-prop-ai">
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

    <div
      v-if="selectedOffer"
      data-testid="dedicated-offer-card"
      :data-tier="selectedOfferTier"
      :data-offer-id="selectedOffer.offerId"
      class="lodge-card surface-card theme-card"
      :class="[
        compact ? 'p-4' : 'p-5',
        `lodge-card--${selectedOfferTier}`,
        { 'lodge-card--disabled': !isOfferAvailable(selectedOffer) },
      ]"
    >
      <!-- Header: Unified Together Lodge identity + region & status badge -->
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="lodge-card__title text-2xl font-extrabold tracking-tight leading-none text-info">
              {{ t('dedicatedServer.lodgeBrandTitle') }}
            </span>
            <v-chip
              v-if="selectedOffer.availabilityStatus === 'coming_soon'"
              size="x-small"
              variant="tonal"
              color="warning"
            >
              {{ t('dedicatedServer.comingSoon') }}
            </v-chip>
            <v-chip
              v-else-if="selectedOfferTier === 'lodge'"
              size="x-small"
              variant="tonal"
              color="info"
            >
              {{ t('dedicatedServer.tierRecommendedBadge') }}
            </v-chip>
            <v-chip
              v-if="selectedRegionGroup"
              size="x-small"
              variant="outlined"
              prepend-icon="location_on"
            >
              {{ selectedRegionGroup.regionName }}
            </v-chip>
          </div>
          <div class="mt-1.5 text-xs leading-relaxed opacity-80">
            {{ t('dedicatedServer.lodgeBrandSubtitle') }}
          </div>
        </div>

        <!-- Base + Hourly Pricing Summary -->
        <div class="text-right shrink-0">
          <div class="flex items-baseline justify-end gap-1.5">
            <span class="text-2xl font-bold" data-testid="dedicated-lodge-base-price">
              {{ formatMoney(selectedOffer.currency, selectedOffer.monthlyBaseMinor) }}
            </span>
            <span class="text-xs opacity-70">{{ t('dedicatedServer.perMonth') }}</span>
          </div>
          <div
            v-if="isDedicatedOfferHourly(selectedOffer)"
            class="mt-0.5 text-xs font-medium opacity-80"
            data-testid="dedicated-lodge-hourly-rate"
          >
            {{
              t('dedicatedServer.hourlyRate', {
                hourly: formatMoney(selectedOffer.currency, selectedOffer.hourlyMinor),
                hours: Math.max(1, Math.round(selectedOffer.minimumSeconds / 3600)),
              })
            }}
          </div>
        </div>
      </div>

      <!-- Expected Players Segmented Selector -->
      <div v-if="playerOptions.length > 1" class="mt-4">
        <div class="mb-2 flex items-center justify-between gap-2">
          <span class="text-xs font-semibold uppercase tracking-wide opacity-70">
            {{ t('dedicatedServer.expectedPlayersLabel') }}
          </span>
          <span class="text-[11px] opacity-65">
            {{ t('dedicatedServer.expectedPlayersHint') }}
          </span>
        </div>
        <div
          role="radiogroup"
          :aria-label="t('dedicatedServer.expectedPlayersLabel')"
          class="grid gap-2"
          :class="playerOptions.length === 3 ? 'grid-cols-3' : 'grid-cols-2'"
          data-testid="dedicated-player-selector"
        >
          <button
            v-for="option in playerOptions"
            :key="option.tier"
            type="button"
            role="radio"
            :aria-checked="selectedOfferTier === option.tier"
            :data-testid="`dedicated-player-option-${option.tier}`"
            class="player-tier-btn"
            :class="[
              `player-tier-btn--${option.tier}`,
              { 'player-tier-btn--active': selectedOfferTier === option.tier },
            ]"
            @click="selectPlayerTier(option.tier)"
          >
            <div class="flex items-center justify-between gap-1">
              <span class="text-sm font-bold leading-tight">
                {{ t('dedicatedServer.expectedPlayersRange', { range: option.rangeLabel }) }}
              </span>
              <v-icon
                v-if="selectedOfferTier === option.tier"
                size="14"
                :color="tierColor(option.offer)"
              >
                check_circle
              </v-icon>
            </div>
            <div class="mt-0.5 text-[11px] opacity-75 truncate">
              {{ tierShortSubtitle(option.tier) }}
            </div>
            <div
              v-if="isDedicatedOfferHourly(option.offer)"
              class="mt-1 text-[11px] font-semibold opacity-90"
            >
              {{ formatMoney(option.offer.currency, option.offer.hourlyMinor) }}{{ t('dedicatedServer.perHourShort') }}
            </div>
          </button>
        </div>
      </div>

      <!-- Live Value Hero + Experience Summary -->
      <div class="mt-4 grid gap-3" :class="compact ? 'grid-cols-1' : 'md:grid-cols-2'">
        <div
          v-if="isDedicatedOfferHourly(selectedOffer)"
          class="value-hero"
          :class="`value-hero--${selectedOfferTier}`"
          data-testid="dedicated-lodge-value-hero"
        >
          <div class="flex items-start gap-2.5">
            <v-icon size="18" :color="tierColor(selectedOffer)" class="mt-0.5 shrink-0">savings</v-icon>
            <div class="min-w-0">
              <div class="text-xs font-bold leading-snug">
                {{
                  t('dedicatedServer.weeklyValuePitch', {
                    hours: DEFAULT_DEDICATED_EXAMPLE_WEEKLY_HOURS,
                    price: formatMoney(
                      selectedOffer.currency,
                      estimateDedicatedMonthlyTotalForWeeklyHours(selectedOffer),
                    ),
                  })
                }}
              </div>
              <div
                v-if="monthlySavings(selectedOffer) > 0"
                class="mt-0.5 text-[11px] font-medium opacity-80"
                data-testid="dedicated-lodge-savings"
              >
                {{
                  t('dedicatedServer.weeklySavings', {
                    savings: formatMoney(selectedOffer.currency, monthlySavings(selectedOffer)),
                  })
                }}
              </div>
            </div>
          </div>
        </div>

        <div class="experience-box" data-testid="dedicated-lodge-experience">
          <div class="text-xs font-semibold leading-snug">
            {{ tierPitch(selectedOffer) }}
          </div>
          <div class="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] opacity-75">
            <span class="inline-flex items-center gap-1">
              <v-icon size="13" :color="tierColor(selectedOffer)">visibility</v-icon>
              <span>{{ t('dedicatedServer.viewDistanceReady', { chunks: selectedTierLimits.maxViewDistance }) }}</span>
            </span>
            <span class="inline-flex items-center gap-1">
              <v-icon size="13" :color="tierColor(selectedOffer)">groups</v-icon>
              <span>{{ t('dedicatedServer.maxPlayersReady', { count: selectedTierLimits.maxPlayers }) }}</span>
            </span>
          </div>
        </div>
      </div>

      <!-- Footer: Primary CTA + Subtle Technical Specs -->
      <div class="mt-4 flex flex-wrap items-center justify-between gap-3 pt-3 lodge-card__footer">
        <div class="text-[11px] opacity-60" data-testid="dedicated-lodge-tech-specs">
          {{ selectedOffer.vcpu }} vCPU · {{ selectedOffer.memoryGiB }} GiB RAM ·
          {{ t('dedicatedServer.storageQuota', { size: selectedOffer.maxStorageGiB }) }}
        </div>
        <v-btn
          :color="tierColor(selectedOffer)"
          variant="flat"
          append-icon="arrow_forward"
          data-testid="dedicated-offer-select-btn"
          :disabled="!isOfferAvailable(selectedOffer)"
          @click="selectOffer(selectedOffer)"
        >
          {{
            isOfferAvailable(selectedOffer)
              ? t('dedicatedServer.selectLodgeCta')
              : t('dedicatedServer.comingSoon')
          }}
        </v-btn>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { useAiVisible } from '@/composables/aiVisibility'
import {
  DEFAULT_DEDICATED_EXAMPLE_WEEKLY_HOURS,
  DEFAULT_DEDICATED_PLAYER_TIER,
  type DedicatedPlayerTier,
  estimateDedicatedMonthlySavingsForWeeklyHours,
  estimateDedicatedMonthlyTotalForWeeklyHours,
  formatDedicatedMoney,
  getDedicatedPlayerCountOptions,
  getDedicatedTierPresentation,
  groupDedicatedOffersByRegion,
  inferNearestDedicatedRegion,
  isDedicatedOfferHourly,
  resolveDedicatedOfferForPlayerTier,
  resolveDedicatedOfferTierMeta,
  resolveDedicatedTierLimits,
} from '@/util/dedicatedRental'
import type { DedicatedRentalOffer } from '@xmcl/runtime-api'
import MultiplayerDedicatedRegionMap from './MultiplayerDedicatedRegionMap.vue'

const aiVisible = useAiVisible()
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
const selectedPlayerTier = ref<DedicatedPlayerTier>(DEFAULT_DEDICATED_PLAYER_TIER)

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

const regionOffers = computed(() => selectedRegionGroup.value?.offers ?? [])

const playerOptions = computed(() => getDedicatedPlayerCountOptions(regionOffers.value))

const selectedOffer = computed(() =>
  resolveDedicatedOfferForPlayerTier(regionOffers.value, selectedPlayerTier.value),
)

const selectedOfferTier = computed(() =>
  selectedOffer.value ? resolveDedicatedOfferTierMeta(selectedOffer.value).tier : DEFAULT_DEDICATED_PLAYER_TIER,
)

const selectedTierLimits = computed(() => resolveDedicatedTierLimits(selectedOffer.value))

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

function tierColor(offer: DedicatedRentalOffer) {
  return getDedicatedTierPresentation(offer).color
}

function tierShortSubtitle(tier: DedicatedPlayerTier) {
  switch (tier) {
    case 'camp':
      return t('dedicatedServer.playerTierCampShort')
    case 'lodge':
      return t('dedicatedServer.playerTierLodgeShort')
    case 'village':
      return t('dedicatedServer.playerTierVillageShort')
  }
}

function tierPitch(offer: DedicatedRentalOffer) {
  switch (resolveDedicatedOfferTierMeta(offer).tier) {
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

function selectPlayerTier(tier: DedicatedPlayerTier) {
  selectedPlayerTier.value = tier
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

.lodge-card {
  border-radius: var(--card-radius, 16px);
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
  background: var(--surface-bg);
  transition: border-color 0.18s ease;
}

.lodge-card--camp {
  border-color: rgba(var(--v-theme-success), 0.35);
}

.lodge-card--lodge {
  border-color: rgba(var(--v-theme-info), 0.38);
}

.lodge-card--village {
  border-color: rgba(var(--v-theme-warning), 0.38);
}

.lodge-card--disabled {
  opacity: 0.72;
}

.lodge-card__footer {
  border-top: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
}

.player-tier-btn {
  text-align: left;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background: rgba(var(--v-theme-on-surface), 0.03);
  color: inherit;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease, transform 0.12s ease;
}

.player-tier-btn:hover {
  background: rgba(var(--v-theme-on-surface), 0.06);
}

.player-tier-btn--camp.player-tier-btn--active {
  border-color: rgba(var(--v-theme-success), 0.65);
  background: rgba(var(--v-theme-success), 0.1);
}

.player-tier-btn--lodge.player-tier-btn--active {
  border-color: rgba(var(--v-theme-info), 0.65);
  background: rgba(var(--v-theme-info), 0.1);
}

.player-tier-btn--village.player-tier-btn--active {
  border-color: rgba(var(--v-theme-warning), 0.65);
  background: rgba(var(--v-theme-warning), 0.1);
}

.value-hero {
  padding: 11px 13px;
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

.experience-box {
  padding: 11px 13px;
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.04);
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  display: flex;
  flex-direction: column;
  justify-content: center;
}
</style>
