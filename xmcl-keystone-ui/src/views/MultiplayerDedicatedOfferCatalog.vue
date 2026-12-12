<template>
  <div v-if="regionGroups.length" class="grid gap-3">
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
              <div
                v-if="offer.recommendedPlayers"
                class="mt-1.5 text-xs font-medium opacity-70"
              >
                {{ offer.recommendedPlayers }}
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
          </div>

          <div class="mt-4 grid grid-cols-2 gap-2.5">
            <div class="spec-tile" :class="`spec-tile--${offerMeta(offer).tier}`">
              <div class="spec-tile__head">
                <v-icon size="15" :color="tierColor(offer)">speed</v-icon>
                <span>{{ t('dedicatedServer.cpuLabel') }}</span>
              </div>
              <div class="spec-tile__val">{{ offer.vcpu }} vCPU</div>
            </div>
            <div class="spec-tile" :class="`spec-tile--${offerMeta(offer).tier}`">
              <div class="spec-tile__head">
                <v-icon size="15" :color="tierColor(offer)">memory</v-icon>
                <span>{{ t('dedicatedServer.memoryLabel') }}</span>
              </div>
              <div class="spec-tile__val">{{ offer.memoryGiB }} GiB</div>
            </div>
          </div>

          <div class="mt-2.5 flex items-center gap-1.5 text-xs opacity-65">
            <v-icon size="14">storage</v-icon>
            <span>{{ t('dedicatedServer.storageQuota', { size: offer.maxStorageGiB }) }}</span>
          </div>

          <div class="mt-4 pt-3.5 plan-card__pricing">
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
            <div
              v-if="isDedicatedOfferHourly(offer)"
              class="weekly-pitch mt-2.5 text-xs font-medium"
              :class="`weekly-pitch--${offerMeta(offer).tier}`"
            >
              <v-icon size="14" :color="tierColor(offer)">savings</v-icon>
              <span>
                {{
                  t('dedicatedServer.weeklyValuePitch', {
                    hours: DEFAULT_DEDICATED_EXAMPLE_WEEKLY_HOURS,
                    price: formatMoney(offer.currency, estimateDedicatedMonthlyTotalForWeeklyHours(offer)),
                  })
                }}
              </span>
            </div>
          </div>
        </div>

        <div class="mt-5">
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
  compact?: boolean
  hideHeader?: boolean
}>()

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

.spec-tile {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(var(--v-theme-on-surface), 0.045);
  border: 1px solid rgba(var(--v-theme-on-surface), 0.06);
}

.spec-tile--camp {
  background: rgba(var(--v-theme-success), 0.07);
  border-color: rgba(var(--v-theme-success), 0.14);
}

.spec-tile--lodge {
  background: rgba(var(--v-theme-info), 0.07);
  border-color: rgba(var(--v-theme-info), 0.14);
}

.spec-tile--village {
  background: rgba(var(--v-theme-warning), 0.07);
  border-color: rgba(var(--v-theme-warning), 0.14);
}

.spec-tile__head {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.72;
}

.spec-tile__val {
  font-size: 1.05rem;
  font-weight: 700;
  line-height: 1.2;
}

.weekly-pitch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  line-height: 1.3;
  background: rgba(var(--v-theme-on-surface), 0.05);
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}

.weekly-pitch--camp {
  background: rgba(var(--v-theme-success), 0.09);
  border-color: rgba(var(--v-theme-success), 0.2);
}

.weekly-pitch--lodge {
  background: rgba(var(--v-theme-info), 0.09);
  border-color: rgba(var(--v-theme-info), 0.2);
}

.weekly-pitch--village {
  background: rgba(var(--v-theme-warning), 0.09);
  border-color: rgba(var(--v-theme-warning), 0.2);
}
</style>
