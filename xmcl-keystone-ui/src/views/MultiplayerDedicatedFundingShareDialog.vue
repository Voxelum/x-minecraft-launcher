<template>
  <v-dialog
    :model-value="modelValue"
    max-width="480"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <v-card v-if="service" data-testid="dedicated-funding-share-dialog">
      <v-card-item>
        <div class="flex items-start justify-between gap-3">
          <div>
            <div class="text-base font-semibold">
              {{ t('dedicatedServer.fundingShareTitle') }}
            </div>
            <div class="mt-0.5 text-xs opacity-70">
              {{ service.name }}
            </div>
          </div>
          <v-btn
            icon="close"
            variant="text"
            size="small"
            rounded="pill"
            :aria-label="t('shared.close')"
            @click="$emit('update:modelValue', false)"
          />
        </div>
      </v-card-item>

      <v-card-text class="flex flex-col gap-4">
        <p class="my-0 text-xs opacity-75">
          {{ t('dedicatedServer.fundingShareDescription') }}
        </p>

        <v-alert v-if="error" type="error" variant="tonal" density="compact">
          {{ error }}
        </v-alert>

        <!-- Pool summary -->
        <div class="funding-pool-summary rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div class="text-[11px] uppercase tracking-wide opacity-65">
              {{ t('dedicatedServer.friendPoolLabel') }}
            </div>
            <div class="text-lg font-bold">
              {{
                formatDedicatedMoney(
                  fundingCurrency,
                  poolAvailableMinor,
                  locale,
                )
              }}
              <span class="text-xs font-normal opacity-70">
                (~{{ formatEstimatedHours(estimatedHours) }} {{ t('dedicatedServer.hoursShort') }})
              </span>
            </div>
          </div>
          <div v-if="contributionCount > 0" class="text-right text-xs opacity-75">
            {{
              t('dedicatedServer.friendContributionsTotal', {
                amount: formatDedicatedMoney(fundingCurrency, totalContributedMinor, locale),
                count: contributionCount,
              })
            }}
          </div>
        </div>

        <div v-if="loading && !loaded" class="flex items-center gap-2 py-2 text-xs opacity-70">
          <v-progress-circular indeterminate size="16" width="2" color="primary" />
          <span>{{ t('shared.loading') }}</span>
        </div>

        <template v-else-if="shareEnabled && shareUrl">
          <v-text-field
            :model-value="shareUrl"
            readonly
            density="compact"
            hide-details
            variant="outlined"
            prepend-inner-icon="link"
            data-testid="dedicated-funding-share-url-input"
          />
          <div class="flex flex-wrap items-center gap-2">
            <v-btn
              color="primary"
              size="small"
              variant="flat"
              :prepend-icon="copied ? 'check' : 'content_copy'"
              data-testid="dedicated-funding-copy-btn"
              @click="copyShareUrl"
            >
              {{ copied ? t('shared.copied') : t('dedicatedServer.copyChipInLink') }}
            </v-btn>
            <v-btn
              size="small"
              variant="tonal"
              prepend-icon="refresh"
              :loading="mutating"
              data-testid="dedicated-funding-rotate-btn"
              @click="rotateLink"
            >
              {{ t('dedicatedServer.rotateChipInLink') }}
            </v-btn>
            <v-btn
              size="small"
              variant="text"
              color="error"
              prepend-icon="link_off"
              :loading="mutating"
              data-testid="dedicated-funding-disable-btn"
              @click="disableLink"
            >
              {{ t('dedicatedServer.disableChipInLink') }}
            </v-btn>
          </div>
        </template>

        <div v-else class="flex flex-col gap-2">
          <div class="text-xs opacity-70">
            {{ t('dedicatedServer.fundingShareDisabledHint') }}
          </div>
          <div>
            <v-btn
              color="primary"
              size="small"
              variant="flat"
              prepend-icon="share"
              :loading="mutating"
              data-testid="dedicated-funding-enable-btn"
              @click="enableLink"
            >
              {{ t('dedicatedServer.enableChipInLink') }}
            </v-btn>
          </div>
        </div>
      </v-card-text>

      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="$emit('update:modelValue', false)">
          {{ t('shared.close') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import {
  buildDedicatedFundingShareUrl,
  formatDedicatedMoney,
  formatDedicatedRentalError,
  formatEstimatedHours,
} from '@/util/dedicatedRental'
import {
  DedicatedRentalServiceKey,
  type DedicatedRentalFundingLinkResult,
  type DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'

const props = defineProps<{
  modelValue: boolean
  service?: DedicatedRentalServiceRecord
  dnsBaseDomain?: string
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'updated'): void
}>()

const { t, locale } = useI18n()
const rentalService = useService(DedicatedRentalServiceKey)

const loading = ref(false)
const loaded = ref(false)
const mutating = ref(false)
const error = ref<string>()
const copied = ref(false)
const linkState = shallowRef<DedicatedRentalFundingLinkResult>()

const shareEnabled = computed(
  () => linkState.value?.shareEnabled ?? props.service?.funding?.shareEnabled ?? false,
)
const shareCode = computed(
  () => linkState.value?.shareCode ?? props.service?.funding?.shareCode,
)
const shareUrl = computed(() =>
  shareCode.value
    ? buildDedicatedFundingShareUrl(shareCode.value, {
      locale: locale.value,
      shareOrigin: linkState.value?.shareOrigin,
      dnsBaseDomain: props.dnsBaseDomain,
    })
    : '',
)

const fundingCurrency = computed(
  () => linkState.value?.currency || props.service?.funding?.currency || props.service?.offer.currency || 'USD',
)
const poolAvailableMinor = computed(
  () => linkState.value?.poolAvailableMinor ?? props.service?.funding?.poolAvailableMinor ?? 0,
)
const estimatedHours = computed(
  () => linkState.value?.estimatedHoursFromPool ?? props.service?.funding?.estimatedHoursFromPool ?? 0,
)
const totalContributedMinor = computed(
  () => linkState.value?.totalContributedMinor ?? props.service?.funding?.totalContributedMinor ?? 0,
)
const contributionCount = computed(
  () => linkState.value?.contributionCount ?? props.service?.funding?.contributionCount ?? 0,
)

async function loadLink() {
  if (!props.service) return
  loading.value = true
  error.value = undefined
  try {
    linkState.value = await rentalService.getDedicatedRentalFundingLink(props.service.serviceId)
    loaded.value = true
  } catch (err) {
    error.value = formatDedicatedRentalError(err, t)
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.modelValue, props.service?.serviceId] as const,
  ([open]) => {
    if (open && props.service) {
      copied.value = false
      loaded.value = false
      void loadLink()
    }
  },
  { immediate: true },
)

async function enableLink() {
  if (!props.service || mutating.value) return
  mutating.value = true
  error.value = undefined
  try {
    linkState.value = await rentalService.enableDedicatedRentalFundingLink(props.service.serviceId)
    emit('updated')
  } catch (err) {
    error.value = formatDedicatedRentalError(err, t)
  } finally {
    mutating.value = false
  }
}

async function rotateLink() {
  if (!props.service || mutating.value) return
  mutating.value = true
  error.value = undefined
  try {
    linkState.value = await rentalService.enableDedicatedRentalFundingLink(props.service.serviceId, {
      rotate: true,
    })
    copied.value = false
    emit('updated')
  } catch (err) {
    error.value = formatDedicatedRentalError(err, t)
  } finally {
    mutating.value = false
  }
}

async function disableLink() {
  if (!props.service || mutating.value) return
  mutating.value = true
  error.value = undefined
  try {
    linkState.value = await rentalService.disableDedicatedRentalFundingLink(props.service.serviceId)
    copied.value = false
    emit('updated')
  } catch (err) {
    error.value = formatDedicatedRentalError(err, t)
  } finally {
    mutating.value = false
  }
}

async function copyShareUrl() {
  if (!shareUrl.value) return
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch {
    // ignore clipboard failures
  }
}
</script>

<style scoped>
.funding-pool-summary {
  background: rgba(var(--v-theme-primary), 0.06);
  border: 1px solid rgba(var(--v-theme-primary), 0.18);
}
</style>
