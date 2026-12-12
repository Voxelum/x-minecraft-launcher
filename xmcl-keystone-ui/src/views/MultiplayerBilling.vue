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
        <div class="flex flex-wrap items-center justify-between gap-4 pa-5">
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
            </div>
            <div class="mt-1 text-sm opacity-75">
              {{ overview ? formatMoney(overview.offer.monthlyPrice) : '$2.99' }}
              / {{ t('multiplayer.month') }}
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
            <v-btn
              v-if="!hasActiveSubscription"
              size="small"
              color="primary"
              :loading="loading"
              @click="$emit('subscribe')"
            >
              {{ t('multiplayer.buyTogether') }}
            </v-btn>
            <v-btn
              v-else-if="!overview?.subscription?.cancelAtPeriodEnd"
              size="small"
              variant="text"
              :loading="loading"
              @click="$emit('cancel')"
            >
              {{ t('multiplayer.cancelTogether') }}
            </v-btn>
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

        <template v-if="aiEscalationsAllowance && aiEscalationsAllowance.included > 0">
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

const tokens = injection(kSurfaceTokens)

defineEmits<{
  refresh: []
  'claim-trial': []
  'top-up': [amountMinor: number]
  subscribe: []
  cancel: []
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
</style>
