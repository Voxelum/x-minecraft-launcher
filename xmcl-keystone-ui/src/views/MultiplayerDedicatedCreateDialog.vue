<template>
  <v-dialog
    :model-value="modelValue"
    max-width="520"
    :persistent="creating || waitingForPayment"
    @update:model-value="onModelValueUpdate"
  >
    <v-card v-if="offer" data-testid="dedicated-create-dialog">
      <v-card-item>
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="text-xl font-extrabold tracking-tight"
                :class="tierTitleClass"
              >
                {{ tierMeta.shortTitle }}
              </span>
              <v-chip size="x-small" variant="tonal" :color="tierColor">
                {{ tierMeta.regionLabel }}
              </v-chip>
            </div>
            <div class="mt-1 text-xs opacity-70">
              {{ t('dedicatedServer.createDialogTitle') }}
            </div>
            <div class="mt-1 text-xs opacity-75">
              {{ t('dedicatedServer.regionLabel') }}: {{ tierMeta.regionLabel }}
            </div>
          </div>
          <v-btn
            icon="close"
            variant="text"
            size="small"
            rounded="pill"
            :disabled="creating"
            :aria-label="t('shared.close')"
            @click="close"
          />
        </div>
      </v-card-item>

      <v-card-text class="flex flex-col gap-4">
        <div class="create-plan-summary flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
          <div class="flex flex-wrap items-center gap-2">
            <div class="spec-pill">
              <v-icon size="15" :color="tierColor">speed</v-icon>
              <span class="spec-pill__label">{{ t('dedicatedServer.cpuLabel') }}</span>
              <span class="spec-pill__value">{{ offer.vcpu }} vCPU</span>
            </div>
            <div class="spec-pill">
              <v-icon size="15" :color="tierColor">memory</v-icon>
              <span class="spec-pill__label">{{ t('dedicatedServer.memoryLabel') }}</span>
              <span class="spec-pill__value">{{ offer.memoryGiB }} GiB</span>
            </div>
            <div class="spec-pill">
              <v-icon size="15" :color="tierColor">storage</v-icon>
              <span class="spec-pill__value">{{ offer.maxStorageGiB }} GiB</span>
            </div>
          </div>
          <div class="text-right">
            <div class="text-base font-bold leading-tight">
              {{ formatMoney(offer.currency, offer.monthlyBaseMinor) }}
              <span class="text-xs font-normal opacity-70">{{ t('dedicatedServer.perMonth') }}</span>
            </div>
            <div v-if="isDedicatedOfferHourly(offer)" class="text-xs opacity-70">
              + {{ formatMoney(offer.currency, offer.hourlyMinor) }}{{ t('dedicatedServer.perHourShort') }}
            </div>
          </div>
        </div>

        <v-alert
          v-if="migrationNotice"
          type="info"
          variant="tonal"
          density="compact"
          data-testid="dedicated-create-migration-notice"
        >
          <span class="text-xs">{{ migrationNotice }}</span>
        </v-alert>

        <v-alert
          v-if="displayError"
          type="error"
          variant="tonal"
          density="compact"
        >
          {{ displayError }}
        </v-alert>

        <!-- Waiting for Waffo Starter Pack Payment -->
        <div
          v-if="waitingForPayment"
          class="starter-pack-waiting flex flex-col gap-3 rounded-xl pa-4"
          data-testid="dedicated-starter-pack-waiting"
        >
          <div class="flex items-center gap-3">
            <v-progress-circular indeterminate size="20" width="2" color="primary" />
            <div class="min-w-0 flex-1">
              <div class="text-sm font-semibold">
                {{ t('dedicatedServer.starterPackWaitingTitle') }}
              </div>
              <div class="mt-0.5 text-xs opacity-75">
                {{ t('dedicatedServer.starterPackWaitingHint') }}
              </div>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <v-btn
              size="small"
              variant="tonal"
              color="primary"
              prepend-icon="open_in_new"
              @click="reopenCheckout"
            >
              {{ t('dedicatedServer.starterPackReopenCheckout') }}
            </v-btn>
            <v-btn
              size="small"
              variant="text"
              prepend-icon="refresh"
              @click="checkNow"
            >
              {{ t('shared.refresh') }}
            </v-btn>
          </div>
        </div>

        <template v-else>
          <div class="flex flex-col gap-3">
            <v-text-field
              v-model="serverName"
              density="comfortable"
              hide-details="auto"
              variant="outlined"
              maxlength="48"
              prepend-inner-icon="label"
              :label="t('dedicatedServer.nameLabel')"
              :placeholder="t('dedicatedServer.namePlaceholder')"
              :disabled="creating"
              data-testid="dedicated-create-name-input"
              @keyup.enter="submit"
            />

            <v-text-field
              v-model="subdomain"
              density="comfortable"
              hide-details="auto"
              variant="outlined"
              maxlength="32"
              prepend-inner-icon="public"
              :label="t('dedicatedServer.subdomainLabel')"
              :suffix="`.${dnsBaseDomain}`"
              :placeholder="t('dedicatedServer.subdomainPlaceholder')"
              :hint="t('dedicatedServer.subdomainDialogHint')"
              persistent-hint
              :disabled="creating"
              data-testid="dedicated-offer-subdomain-input"
              @keyup.enter="submit"
            />
          </div>

          <!-- Payment Mode: Wallet vs One-Step Starter Pack -->
          <div
            v-if="canPayFromWallet"
            class="flex items-center justify-between gap-2 text-xs opacity-80"
          >
            <span>
              {{
                useStarterPack
                  ? t('dedicatedServer.starterPackModeHint')
                  : t('dedicatedServer.walletModeHint', {
                    balance: formatMoney(offer.currency, availableBalanceMinor ?? 0),
                  })
              }}
            </span>
            <v-btn
              size="x-small"
              variant="text"
              color="primary"
              data-testid="dedicated-toggle-starter-pack-btn"
              @click="preferStarterPack = !preferStarterPack"
            >
              {{
                useStarterPack
                  ? t('dedicatedServer.useWalletBalance')
                  : t('dedicatedServer.useStarterPack')
              }}
            </v-btn>
          </div>

          <div
            v-if="useStarterPack"
            class="starter-pack-box flex flex-col gap-3 rounded-xl pa-3.5"
            data-testid="dedicated-starter-pack-box"
          >
            <div class="flex items-center justify-between gap-2">
              <div class="text-xs font-semibold">
                {{ t('dedicatedServer.starterPackTitle') }}
              </div>
              <v-chip size="x-small" color="primary" variant="tonal">
                {{ t('dedicatedServer.starterPackRecommendedBadge') }}
              </v-chip>
            </div>
            <div class="text-xs opacity-70">
              {{ t('dedicatedServer.starterPackDescription') }}
            </div>

            <div class="grid grid-cols-3 gap-2">
              <button
                v-for="preset in DEDICATED_STARTER_PACK_PRESETS_MINOR"
                :key="preset"
                type="button"
                class="starter-preset-btn rounded-lg px-2.5 py-2 text-left transition"
                :class="{ 'starter-preset-btn--active': selectedTopUpMinor === preset }"
                :data-testid="`dedicated-starter-preset-${preset}`"
                @click="selectedTopUpMinor = preset"
              >
                <div class="text-xs font-bold">
                  +{{ formatMoney(offer.currency, preset) }}
                </div>
                <div class="mt-0.5 text-[11px] opacity-75">
                  {{
                    t('dedicatedServer.starterPackTotalShort', {
                      total: formatMoney(offer.currency, calculateStarterPackTotalMinor(offer, preset)),
                    })
                  }}
                </div>
                <div v-if="isDedicatedOfferHourly(offer)" class="mt-0.5 text-[11px] text-primary font-medium">
                  ~{{ formatEstimatedHours(estimateDedicatedHoursFromMinor(preset, offer.hourlyMinor)) }}
                  {{ t('dedicatedServer.hoursShort') }}
                </div>
              </button>
            </div>
          </div>
        </template>
      </v-card-text>

      <v-card-actions class="gap-2">
        <v-spacer />
        <v-btn
          variant="text"
          :disabled="creating"
          @click="close"
        >
          {{ waitingForPayment ? t('shared.close') : t('shared.cancel') }}
        </v-btn>
        <v-btn
          v-if="!waitingForPayment"
          :color="tierColor"
          variant="flat"
          :prepend-icon="useStarterPack ? 'open_in_new' : 'add_circle'"
          :loading="creating || starterPackSubmitting"
          data-testid="dedicated-create-confirm-btn"
          @click="submit"
        >
          {{
            useStarterPack
              ? t('dedicatedServer.payAndCreateServer', {
                total: formatMoney(offer.currency, starterPackTotalMinor),
              })
              : t('dedicatedServer.create')
          }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import { openValidatedWaffoCheckout, useWaffoOrderPolling } from '@/composables/waffoOrderPolling'
import {
  calculateStarterPackTotalMinor,
  DEDICATED_STARTER_PACK_PRESETS_MINOR,
  estimateDedicatedHoursFromMinor,
  formatDedicatedMoney,
  formatDedicatedRentalError,
  formatEstimatedHours,
  getDedicatedTierPresentation,
  isDedicatedOfferHourly,
  mapLocaleToWaffoLanguage,
  resolveDedicatedOfferTierMeta,
} from '@/util/dedicatedRental'
import { XmclAccountServiceKey, type DedicatedRentalOffer } from '@xmcl/runtime-api'

const props = defineProps<{
  modelValue: boolean
  offer?: DedicatedRentalOffer
  dnsBaseDomain: string
  defaultSubdomain: string
  defaultName?: string
  availableBalanceMinor?: number
  migrationNotice?: string
  creating: boolean
  error?: string
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'confirm', payload: { offer: DedicatedRentalOffer; name: string; subdomain: string }): void
  (e: 'starter-pack-fulfilled', payload: { serviceId?: string }): void
}>()

const { t, locale } = useI18n()
const accountService = useService(XmclAccountServiceKey)

const serverName = ref('')
const subdomain = ref('')
const selectedTopUpMinor = ref<number>(DEDICATED_STARTER_PACK_PRESETS_MINOR[0])
const preferStarterPack = ref(false)
const starterPackSubmitting = ref(false)
const starterPackError = ref<string>()

const {
  order: starterPackOrder,
  pendingMeta,
  trackOrder,
  checkNow,
  clearPending,
  reopenCheckout,
} = useWaffoOrderPolling({
  onSettled: (settled, pending) => {
    if (pending.kind !== 'dedicated_starter_pack') return
    if (settled.status === 'completed' && settled.fulfillment?.status === 'fulfilled') {
      emit('starter-pack-fulfilled', { serviceId: settled.fulfillment.serviceId })
      emit('update:modelValue', false)
    } else if (settled.status === 'failed' || settled.fulfillment?.status === 'failed') {
      starterPackError.value =
        settled.fulfillment?.errorCode || t('dedicatedServer.starterPackFailed')
    }
  },
})

const waitingForPayment = computed(
  () =>
    pendingMeta.value?.kind === 'dedicated_starter_pack' &&
    (!starterPackOrder.value ||
      starterPackOrder.value.status === 'pending' ||
      (starterPackOrder.value.status === 'completed' && !starterPackOrder.value.fulfillment)),
)

const displayError = computed(() => starterPackError.value || props.error)

const canPayFromWallet = computed(() => {
  if (!props.offer) return true
  if (props.availableBalanceMinor === undefined) return true
  return props.availableBalanceMinor >= props.offer.monthlyBaseMinor
})

const useStarterPack = computed(() => !canPayFromWallet.value || preferStarterPack.value)

const starterPackTotalMinor = computed(() =>
  props.offer ? calculateStarterPackTotalMinor(props.offer, selectedTopUpMinor.value) : 0,
)

watch(
  () => [props.modelValue, props.offer?.offerId, props.defaultSubdomain, props.defaultName] as const,
  ([open, , suggestedSubdomain, suggestedName], prev) => {
    const wasOpen = prev?.[0] ?? false
    const offerChanged = prev?.[1] !== props.offer?.offerId
    if (open && (!wasOpen || offerChanged)) {
      serverName.value = suggestedName || ''
      subdomain.value = suggestedSubdomain || ''
      selectedTopUpMinor.value = DEDICATED_STARTER_PACK_PRESETS_MINOR[0]
      preferStarterPack.value = false
      starterPackError.value = undefined
    }
  },
  { immediate: true },
)

const tierMeta = computed(() =>
  props.offer
    ? resolveDedicatedOfferTierMeta(props.offer)
    : { tier: 'custom' as const, shortTitle: '', regionLabel: '' },
)

const tierColor = computed(() =>
  props.offer ? getDedicatedTierPresentation(props.offer).color : 'primary',
)

const tierTitleClass = computed(() => {
  switch (tierMeta.value.tier) {
    case 'camp':
      return 'text-success'
    case 'lodge':
      return 'text-info'
    case 'village':
      return 'text-warning'
    default:
      return 'text-primary'
  }
})

function formatMoney(currency: string, amountMinor: number) {
  return formatDedicatedMoney(currency, amountMinor, locale.value)
}

function onModelValueUpdate(val: boolean) {
  if (!val && props.creating) return
  emit('update:modelValue', val)
}

function close() {
  if (props.creating) return
  if (waitingForPayment.value) {
    clearPending()
  }
  emit('update:modelValue', false)
}

async function submit() {
  if (!props.offer || props.creating || starterPackSubmitting.value) return
  if (!useStarterPack.value) {
    emit('confirm', {
      offer: props.offer,
      name: serverName.value.trim(),
      subdomain: subdomain.value.trim(),
    })
    return
  }

  starterPackSubmitting.value = true
  starterPackError.value = undefined
  try {
    const created = await accountService.createDedicatedStarterPackOrder({
      offerId: props.offer.offerId,
      offerVersion: String(props.offer.version),
      name: serverName.value.trim() || undefined,
      subdomain: subdomain.value.trim() || undefined,
      runtimeTopUpMinor: selectedTopUpMinor.value,
      language: mapLocaleToWaffoLanguage(locale.value),
    })
    openValidatedWaffoCheckout(created.approvalUrl)
    trackOrder(created, 'dedicated_starter_pack', {
      offerId: props.offer.offerId,
    })
  } catch (error) {
    starterPackError.value = formatDedicatedRentalError(error, t)
  } finally {
    starterPackSubmitting.value = false
  }
}
</script>

<style scoped>
.create-plan-summary {
  background: rgba(var(--v-theme-on-surface), 0.045);
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
}

.spec-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.05);
  font-size: 0.78rem;
  line-height: 1.2;
}

.spec-pill__label {
  opacity: 0.65;
}

.spec-pill__value {
  font-weight: 600;
}

.starter-pack-box,
.starter-pack-waiting {
  background: rgba(var(--v-theme-primary), 0.06);
  border: 1px solid rgba(var(--v-theme-primary), 0.2);
}

.starter-preset-btn {
  background: rgba(var(--v-theme-surface), 0.7);
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.14));
  cursor: pointer;
}

.starter-preset-btn--active {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.14);
}
</style>
