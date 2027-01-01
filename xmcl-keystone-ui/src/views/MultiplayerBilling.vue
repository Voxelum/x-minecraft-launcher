<template>
  <div class="grid w-full gap-6 pb-8">
    <div class="flex items-start justify-between gap-4">
      <div>
        <div class="flex items-center gap-2">
          <v-icon color="primary">payments</v-icon>
          <h2 class="text-xl font-semibold my-0">{{ t('multiplayer.billing') }}</h2>
        </div>
        <p class="mt-1 text-sm opacity-70">{{ t('multiplayer.billingDescription') }}</p>
      </div>
      <v-btn icon="refresh" variant="text" :loading="loading" @click="$emit('refresh')" />
    </div>

    <v-alert v-if="error" :type="requiresSignIn ? 'info' : 'error'" variant="tonal">
      {{ errorText }}
    </v-alert>

    <!-- Section 1: Balance & Top-Up -->
    <div class="grid gap-4 md:grid-cols-5">
      <v-card
        class="billing-balance-card surface-card-subsection theme-card pa-5 md:col-span-2 flex flex-col justify-between"
        :elevation="tokens.cardSubsectionElevation.value"
      >
        <div>
          <div class="text-xs font-semibold uppercase tracking-wide opacity-60">
            {{ t('multiplayer.availableBalance') }}
          </div>
          <div class="mt-2 text-3xl font-semibold">
            {{ overview ? formatMoney(overview.balance.available) : '—' }}
          </div>
        </div>
        <div class="mt-3 text-xs opacity-65">{{ t('multiplayer.balanceHint') }}</div>
      </v-card>

      <v-card
        class="surface-card-subsection theme-card pa-5 md:col-span-3 flex flex-col justify-between"
        :elevation="tokens.cardSubsectionElevation.value"
      >
        <div>
          <div class="text-base font-semibold">{{ t('multiplayer.addFunds') }}</div>
          <div class="mt-1 text-xs opacity-65">{{ t('multiplayer.waffoHint') }}</div>
        </div>
        <div class="mt-4 flex flex-wrap items-center gap-3">
          <v-text-field
            v-model.number="topUpAmount"
            class="max-w-40"
            density="compact"
            hide-details
            min="5"
            prefix="$"
            step="1"
            type="number"
            variant="outlined"
          />
          <v-btn
            color="primary"
            :disabled="!validTopUpAmount"
            :loading="loading"
            @click="$emit('top-up', Math.round(topUpAmount * 100))"
          >
            <v-icon start>open_in_new</v-icon>
            {{ t('multiplayer.checkout') }}
          </v-btn>
        </div>
        <v-alert
          v-if="order"
          class="mt-3"
          :type="order.status === 'completed' ? 'success' : 'info'"
          density="compact"
        >
          {{ t('multiplayer.orderStatus', { status: order.status }) }}
        </v-alert>
      </v-card>
    </div>

    <!-- Section 2: Active Subscriptions -->
    <div class="grid gap-3">
      <div class="text-xs font-semibold uppercase tracking-wide opacity-60">
        {{ t('multiplayer.subscriptionsTitle') }}
      </div>

      <v-card
        class="surface-card-subsection theme-card billing-subscriptions-card"
        :elevation="tokens.cardSubsectionElevation.value"
      >
        <!-- Together Home row -->
        <div class="flex flex-col gap-4 pa-5">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <v-icon size="20" color="primary">hub</v-icon>
                <span class="text-base font-semibold">Together Home</span>
                <v-chip
                  v-if="hasActiveSubscription"
                  :color="overview?.subscription?.status === 'active' ? 'success' : 'warning'"
                  size="x-small"
                  variant="tonal"
                >
                  {{ t(`multiplayer.subscription.${overview?.subscription?.status}`) }}
                </v-chip>
                <v-chip v-else size="x-small" variant="tonal">
                  {{ t('multiplayer.notSubscribed') }}
                </v-chip>
                <v-chip
                  v-if="hasActiveSubscription && billingSourceLabel"
                  size="x-small"
                  variant="outlined"
                  color="primary"
                  data-testid="billing-source-chip"
                >
                  {{ billingSourceLabel }}
                </v-chip>
                <v-chip
                  v-if="hasActiveSubscription && overview?.subscription?.paymentLast4"
                  size="x-small"
                  variant="tonal"
                >
                  •••• {{ overview.subscription.paymentLast4 }}
                </v-chip>
              </div>
              <div class="mt-1 text-sm opacity-75">
                {{ overview ? formatMoney(overview.offer.monthlyPrice) : '$2.99' }}
                / {{ t('multiplayer.month') }}
                <span v-if="overview?.subscription?.cancelAtPeriodEnd" class="ml-2 text-warning">
                  · {{ t('multiplayer.cancelsAtPeriodEnd') }}
                </span>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <v-btn
                v-if="showNavigation"
                size="small"
                variant="tonal"
                prepend-icon="group"
                @click="$emit('navigate', 'connections')"
              >
                {{ t('multiplayer.openP2p') }}
              </v-btn>
              <template v-if="hasActiveSubscription">
                <v-btn
                  v-if="overview?.subscription?.cancelAtPeriodEnd"
                  size="small"
                  color="primary"
                  variant="flat"
                  :loading="loading"
                  data-testid="billing-reactivate-btn"
                  @click="$emit('reactivate')"
                >
                  {{ t('multiplayer.reactivateTogether') }}
                </v-btn>
                <v-btn
                  v-else
                  size="small"
                  variant="text"
                  :loading="loading"
                  @click="$emit('cancel')"
                >
                  {{ t('multiplayer.cancelTogether') }}
                </v-btn>
              </template>
            </div>
          </div>

          <!-- Dual-track Checkout when not subscribed -->
          <div
            v-if="!hasActiveSubscription"
            class="flex flex-col gap-3 rounded-xl pa-4 together-checkout-box"
            data-testid="billing-together-dual-track"
          >
            <div class="flex flex-wrap items-center gap-2">
              <v-btn
                v-if="subscriptionCheckoutEnabled"
                color="primary"
                variant="flat"
                prepend-icon="autorenew"
                :loading="loading"
                data-testid="billing-subscribe-auto-btn"
                @click="$emit('checkout-together', { mode: 'subscription' })"
              >
                {{
                  t('multiplayer.subscribeAutoRenew', {
                    price: overview ? formatMoney(overview.offer.monthlyPrice) : '$2.99',
                  })
                }}
              </v-btn>
              <v-btn
                v-else
                color="primary"
                variant="flat"
                prepend-icon="open_in_new"
                :loading="loading"
                data-testid="billing-pass-primary-btn"
                @click="$emit('checkout-together', { mode: 'pass', months: selectedPassMonths })"
              >
                {{
                  t('multiplayer.buyOneTimePassCta', {
                    price: formatPassPrice(selectedPassMonths),
                  })
                }}
              </v-btn>

              <v-btn
                v-if="canPayFromWallet"
                size="small"
                variant="tonal"
                prepend-icon="account_balance_wallet"
                :loading="loading"
                data-testid="billing-pay-wallet-btn"
                @click="$emit('subscribe')"
              >
                {{
                  t('multiplayer.payFromWallet', {
                    price: overview ? formatMoney(overview.offer.monthlyPrice) : '$2.99',
                  })
                }}
              </v-btn>
            </div>

            <div v-if="subscriptionCheckoutEnabled" class="text-xs opacity-70">
              {{ t('multiplayer.autoRenewMethodsHint') }}
            </div>

            <div v-if="directPassEnabled" class="flex flex-wrap items-center gap-2 pt-1">
              <span class="text-xs font-medium opacity-75">
                {{ t('multiplayer.oneTimePassLabel') }}:
              </span>
              <v-btn
                v-for="opt in passOptions"
                :key="opt.months"
                size="x-small"
                :variant="selectedPassMonths === opt.months ? 'tonal' : 'outlined'"
                :color="selectedPassMonths === opt.months ? 'primary' : undefined"
                :loading="loading"
                :data-testid="`billing-pass-${opt.months}m-btn`"
                @click="onSelectPass(opt.months)"
              >
                {{
                  t('multiplayer.passOptionLabel', {
                    months: opt.months,
                    price: formatMoney({
                      currency: overview?.offer.monthlyPrice.currency || 'USD',
                      amountMinor: opt.amountMinor,
                    }),
                  })
                }}
              </v-btn>
            </div>
            <div v-if="directPassEnabled" class="text-xs opacity-65">
              {{ t('multiplayer.oneTimePassMethodsHint') }}
            </div>
          </div>
        </div>

        <v-divider v-if="showServersRow" />

        <!-- Servers row -->
        <div
          v-if="showServersRow"
          class="flex flex-wrap items-center justify-between gap-4 pa-5"
        >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <v-icon size="20" color="primary">dns</v-icon>
              <span class="text-base font-semibold">{{ t('dedicatedServer.tabTitle') }}</span>
              <v-chip
                size="x-small"
                :color="activeServerCount > 0 ? 'primary' : undefined"
                variant="tonal"
              >
                {{ t('multiplayer.billingServersCount', { count: activeServerCount }) }}
              </v-chip>
            </div>
            <div class="mt-1 text-sm opacity-75">
              <template v-if="activeServerCount > 0">
                {{
                  t('multiplayer.billingServersMonthlySpend', {
                    amount: formattedServersMonthlySpend,
                  })
                }}
              </template>
              <template v-else>
                {{ t('multiplayer.billingServersNone') }}
              </template>
            </div>
          </div>

          <div v-if="showNavigation" class="flex items-center gap-2">
            <v-btn
              size="small"
              variant="tonal"
              prepend-icon="dns"
              @click="$emit('navigate', 'dedicated-servers')"
            >
              {{ t('multiplayer.openServers') }}
            </v-btn>
          </div>
        </div>

        <template v-if="aiVisible && aiEscalationsAllowance && aiEscalationsAllowance.included > 0">
          <v-divider />
          <div
            class="flex flex-wrap items-center justify-between gap-4 pa-5"
            data-testid="billing-ai-escalations-row"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <v-icon size="20" color="secondary">auto_awesome</v-icon>
                <span class="text-base font-semibold">{{ t('multiplayer.billingAiTroubleshootingTitle') }}</span>
                <v-chip
                  size="x-small"
                  :color="aiEscalationsAllowance.remaining > 0 ? 'success' : 'warning'"
                  variant="tonal"
                >
                  {{
                    t('multiplayer.billingAiTroubleshootingRemaining', {
                      remaining: aiEscalationsAllowance.remaining,
                      included: aiEscalationsAllowance.included,
                    })
                  }}
                </v-chip>
              </div>
              <div class="mt-1 text-sm opacity-75">
                {{ t('multiplayer.billingAiTroubleshootingHint') }}
              </div>
            </div>
          </div>
        </template>
      </v-card>
    </div>

    <!-- Footer: Consumer Portal / Refund -->
    <div class="flex flex-wrap items-center justify-between gap-3 px-1">
      <p class="min-w-48 flex-1 text-sm opacity-70 my-0">
        {{ t('multiplayer.refundHint') }}
      </p>
      <v-btn
        href="https://pancake.waffo.ai/consumer/portal/login"
        prepend-icon="open_in_new"
        target="browser"
        variant="text"
      >
        {{ t('multiplayer.openConsumerPortal') }}
      </v-btn>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { useAiVisible } from '@/composables/aiVisibility'
import { kSurfaceTokens } from '@/composables/surfaceTokens'
import { extractDedicatedErrorCode, formatDedicatedMoney } from '@/util/dedicatedRental'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { isTogetherSessionMissing } from '@/util/multiplayerTogether'
import type {
  DedicatedRentalServiceRecord,
  XmclTogetherMoney,
  XmclTogetherOrder,
  XmclTogetherOverview,
} from '@xmcl/runtime-api'

const aiVisible = useAiVisible()
const tokens = injection(kSurfaceTokens)

const emit = defineEmits<{
  refresh: []
  'claim-trial': []
  'top-up': [amountMinor: number]
  'checkout-together': [payload: { mode: 'subscription' | 'pass'; months?: 1 | 3 | 12 }]
  subscribe: []
  cancel: []
  reactivate: []
  navigate: [section: 'connections' | 'dedicated-servers']
}>()

const props = defineProps<{
  overview?: XmclTogetherOverview
  order?: XmclTogetherOrder
  loading: boolean
  error?: unknown
  dedicatedServices?: DedicatedRentalServiceRecord[]
  showDedicatedServers?: boolean
  showNavigation?: boolean
}>()

const { t, locale } = useI18n()
const requiresSignIn = computed(() => isTogetherSessionMissing(props.error))
const errorText = computed(() => {
  if (requiresSignIn.value) return t('multiplayer.billingSignInRequired')
  const msg = getErrorMessage(props.error)
  const code = extractDedicatedErrorCode(props.error) ?? ''
  if (`${code} ${msg}`.toLowerCase().includes('top_up_below_minimum')) {
    return t('multiplayer.topUpBelowMinimum')
  }
  return t('multiplayer.billingError')
})
const topUpAmount = ref(5)
const validTopUpAmount = computed(
  () => Number.isFinite(topUpAmount.value) && topUpAmount.value >= 5,
)

const hasActiveSubscription = computed(
  () => !!props.overview?.subscription && props.overview.subscription.status !== 'cancelled',
)

const subscriptionCheckoutEnabled = computed(
  () => props.overview?.offer.checkoutModes?.subscription.enabled !== false,
)

const directPassEnabled = computed(
  () => props.overview?.offer.checkoutModes?.directPass.enabled !== false,
)

const passOptions = computed(() => {
  const fromOffer = props.overview?.offer.passOptions
  if (fromOffer && fromOffer.length > 0) return fromOffer
  return [
    { months: 1 as const, amountMinor: 299 },
    { months: 3 as const, amountMinor: 897 },
    { months: 12 as const, amountMinor: 2990 },
  ]
})

const selectedPassMonths = ref<1 | 3 | 12>(1)

const canPayFromWallet = computed(() => {
  const available = props.overview?.balance.available.amountMinor ?? 0
  const price = props.overview?.offer.monthlyPrice.amountMinor ?? 299
  return available >= price
})

const billingSourceLabel = computed(() => {
  const source = props.overview?.subscription?.billingSource
  if (source === 'waffo_subscription') return t('multiplayer.billingSourceWaffo')
  if (source === 'wallet') return t('multiplayer.billingSourceWallet')
  return ''
})

function formatPassPrice(months: 1 | 3 | 12) {
  const opt = passOptions.value.find((p) => p.months === months) ?? passOptions.value[0]
  return formatMoney({
    currency: props.overview?.offer.monthlyPrice.currency || 'USD',
    amountMinor: opt?.amountMinor ?? 299,
  })
}

function onSelectPass(months: 1 | 3 | 12) {
  selectedPassMonths.value = months
  emit('checkout-together', { mode: 'pass', months })
}

const aiEscalationsAllowance = computed(() => props.overview?.allowances?.aiEscalations)

const activeServers = computed(() =>
  (props.dedicatedServices ?? []).filter((s) => s.status === 'active'),
)
const activeServerCount = computed(() => activeServers.value.length)
const showServersRow = computed(
  () => !!props.showDedicatedServers || activeServerCount.value > 0,
)
const formattedServersMonthlySpend = computed(() => {
  const list = activeServers.value
  if (!list.length) return ''
  const currency = list[0].offer.currency || 'USD'
  const totalMinor = list.reduce((sum, s) => sum + (s.offer.monthlyBaseMinor || 0), 0)
  return formatDedicatedMoney(currency, totalMinor, locale.value)
})

function formatMoney(money: XmclTogetherMoney) {
  const formatter = new Intl.NumberFormat(locale.value, {
    style: 'currency',
    currency: money.currency,
  })
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 0
  return formatter.format(money.amountMinor / 10 ** digits)
}
</script>

<style scoped>
.billing-balance-card {
  background: linear-gradient(
    145deg,
    rgba(var(--v-theme-primary), 0.1),
    var(--surface-bg) 70%
  );
}

.together-checkout-box {
  background: rgba(var(--v-theme-on-surface), 0.035);
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
}
</style>
