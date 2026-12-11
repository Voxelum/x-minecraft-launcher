<template>
  <div data-testid="multiplayer-dedicated-servers" class="grid w-full gap-6 pb-8">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div class="flex items-center gap-2">
          <v-icon color="primary">dns</v-icon>
          <h2 class="text-xl font-semibold my-0">{{ t('dedicatedServer.title') }}</h2>
          <v-chip size="x-small" color="warning" variant="tonal">
            {{ t('dedicatedServer.previewBadge') }}
          </v-chip>
        </div>
        <p class="mt-1 max-w-2xl text-sm opacity-70">
          {{ t('dedicatedServer.description') }}
        </p>
      </div>
      <v-btn
        :aria-label="t('shared.refresh')"
        icon="refresh"
        variant="text"
        :loading="loading"
        @click="refresh"
      />
    </div>

    <v-alert
      v-if="errorMessage"
      :type="requiresSignIn ? 'info' : 'error'"
      variant="tonal"
      closable
      @click:close="errorMessage = undefined"
    >
      {{ errorMessage }}
    </v-alert>

    <!-- Allocated / Existing Servers -->
    <div v-if="services.length" class="grid gap-4">
      <div class="flex items-center gap-2">
        <span class="text-xs font-semibold uppercase tracking-wide opacity-60">
          {{ t('dedicatedServer.myServers') }}
        </span>
        <v-chip size="x-small" variant="tonal" color="primary">
          {{ services.length }}
        </v-chip>
      </div>

      <v-card
        v-for="service in services"
        :key="service.serviceId"
        data-testid="dedicated-server-card"
        class="server-card surface-card-subsection theme-card pa-4"
        :elevation="tokens.cardSubsectionElevation.value"
      >
        <!-- Row 1: Identity, Status & Primary Action -->
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-base font-semibold my-0 truncate">{{ service.name }}</h3>
              <v-chip size="x-small" :color="stageColor(service)" variant="tonal" class="font-medium">
                <v-progress-circular
                  v-if="isTransitional(service)"
                  indeterminate
                  size="11"
                  width="2"
                  class="mr-1.5"
                />
                <v-icon v-else start size="13">{{ stageIcon(service) }}</v-icon>
                {{ stageLabel(service) }}
              </v-chip>
              <v-chip
                size="x-small"
                variant="tonal"
                :color="tierColor(service.offer)"
                class="font-semibold"
              >
                {{ offerMeta(service.offer).shortTitle }}
              </v-chip>
            </div>

            <!-- Concise single-line spec summary -->
            <div class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs opacity-70">
              <span>{{ service.offer.vcpu }} vCPU · {{ service.offer.memoryGiB }} GiB</span>
              <span class="opacity-40">·</span>
              <span>{{ offerMeta(service.offer).regionLabel }}</span>
              <span class="opacity-40">·</span>
              <span>{{ formatMoney(service.offer.currency, service.offer.hourlyMinor) }}{{ t('dedicatedServer.perHourShort') }}</span>
              <template v-if="service.modpack">
                <span class="opacity-40">·</span>
                <span class="font-medium text-primary">
                  MC {{ service.modpack.minecraftVersion }} {{ service.modpack.loader.kind }}
                </span>
              </template>
            </div>
          </div>

          <div class="flex shrink-0 flex-wrap items-center gap-2">
            <v-btn
              v-if="hasConsole(service)"
              size="small"
              variant="tonal"
              prepend-icon="terminal"
              data-testid="dedicated-server-console-btn"
              @click="openConsole(service)"
            >
              <span>{{ t('dedicatedServer.console') }}</span>
              <v-chip
                v-if="service.activeAllocation?.onlinePlayers !== undefined"
                size="x-small"
                color="success"
                variant="flat"
                class="ml-1.5"
                data-testid="dedicated-server-online-badge"
              >
                {{ t('dedicatedServer.onlineCount', { count: service.activeAllocation.onlinePlayers }) }}
              </v-chip>
            </v-btn>

            <v-btn
              size="small"
              variant="text"
              prepend-icon="settings"
              data-testid="dedicated-server-settings-btn"
              @click="openSettings(service)"
            >
              {{ t('dedicatedServer.settings') }}
            </v-btn>

            <v-btn
              v-if="boundInstance(service)"
              size="small"
              variant="tonal"
              prepend-icon="tune"
              data-testid="dedicated-server-open-instance"
              @click="openInstanceServerSettings(boundInstance(service)!.path)"
            >
              {{ boundInstance(service)!.name || boundInstance(service)!.runtime.minecraft }}
            </v-btn>
            <v-btn
              v-else
              size="small"
              variant="text"
              prepend-icon="tune"
              data-testid="dedicated-server-configure-instance"
              @click="openInstanceServerSettings()"
            >
              {{ t('dedicatedServer.configureInInstance') }}
            </v-btn>

            <v-btn
              v-if="canStart(service)"
              size="small"
              color="primary"
              prepend-icon="play_arrow"
              :loading="busyServiceId === service.serviceId"
              @click="start(service)"
            >
              {{ t('dedicatedServer.start') }}
            </v-btn>
            <v-btn
              v-if="canStop(service)"
              size="small"
              color="warning"
              variant="tonal"
              prepend-icon="stop"
              :loading="busyServiceId === service.serviceId"
              @click="stop(service)"
            >
              {{ t('dedicatedServer.stop') }}
            </v-btn>
          </div>
        </div>

        <!-- Transitional progress hint (only when actively booting/stopping) -->
        <div v-if="isTransitional(service)" class="mt-2.5 text-xs opacity-75">
          {{ stageHint(service) }}
        </div>

        <!-- Row 2: Compact Connection Address Bar -->
        <div
          class="address-panel mt-3 rounded-lg px-3 py-2"
          data-testid="dedicated-server-address-panel"
        >
          <div
            v-if="editingSubdomainServiceId === service.serviceId"
            class="flex flex-wrap items-center gap-2"
          >
            <v-text-field
              v-model="editingSubdomainValue"
              class="max-w-sm flex-1"
              density="compact"
              hide-details
              variant="outlined"
              maxlength="32"
              :suffix="`.${dnsBaseDomain}`"
              :placeholder="t('dedicatedServer.subdomainPlaceholder')"
              :disabled="savingSubdomainServiceId === service.serviceId"
              data-testid="dedicated-server-subdomain-input"
              @keyup.enter="saveSubdomain(service)"
            />
            <v-btn
              size="small"
              color="primary"
              :loading="savingSubdomainServiceId === service.serviceId"
              data-testid="dedicated-server-subdomain-save"
              @click="saveSubdomain(service)"
            >
              {{ t('dedicatedServer.subdomainSave') }}
            </v-btn>
            <v-btn
              size="small"
              variant="text"
              :disabled="savingSubdomainServiceId === service.serviceId"
              @click="cancelEditSubdomain"
            >
              {{ t('dedicatedServer.subdomainCancel') }}
            </v-btn>
          </div>

          <div v-else class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2 min-w-0">
              <v-icon size="15" color="primary" class="opacity-80">public</v-icon>
              <AppCopyChip
                v-if="primaryAddress(service)"
                :value="primaryAddress(service)"
                label
                data-testid="dedicated-server-address-chip"
              />
              <span v-else class="text-xs opacity-60">
                {{ t('dedicatedServer.addressPendingHint') }}
              </span>

              <div
                v-if="service.activeAllocation?.ip && service.hostname"
                class="flex items-center gap-1 text-xs opacity-70"
              >
                <span>{{ t('dedicatedServer.directIpShort') }}</span>
                <AppCopyChip
                  :value="rawIpAddress(service)"
                  label
                  data-testid="dedicated-server-ip-chip"
                />
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <span v-if="service.canonical" class="text-[11px] opacity-55 hidden sm:inline">
                {{
                  t('dedicatedServer.lastSaved', {
                    size: formatBytes(service.canonical.sizeBytes),
                    time: formatDateTime(service.canonical.committedAt),
                  })
                }}
              </span>
              <v-btn
                size="x-small"
                variant="text"
                prepend-icon="edit"
                data-testid="dedicated-server-edit-subdomain-btn"
                @click="startEditSubdomain(service)"
              >
                {{ service.hostname ? t('dedicatedServer.subdomainEdit') : t('dedicatedServer.subdomainSet') }}
              </v-btn>
              <v-btn
                v-if="service.canonical"
                size="x-small"
                variant="text"
                prepend-icon="download"
                :loading="downloadingServiceId === service.serviceId"
                data-testid="dedicated-server-download-world-btn"
                @click="downloadWorld(service)"
              >
                {{ t('dedicatedServer.downloadWorld') }}
              </v-btn>
              <v-btn
                v-if="canResetWorld(service)"
                size="x-small"
                variant="text"
                color="warning"
                prepend-icon="restart_alt"
                :loading="busyServiceId === service.serviceId"
                data-testid="dedicated-server-reset-world-btn"
                @click="promptResetWorld(service)"
              >
                {{ t('dedicatedServer.resetWorld') }}
              </v-btn>
              <v-btn
                v-if="canCancelService(service)"
                size="x-small"
                variant="text"
                color="error"
                prepend-icon="delete_outline"
                :loading="busyServiceId === service.serviceId"
                data-testid="dedicated-server-cancel-btn"
                @click="promptCancelService(service)"
              >
                {{ t('dedicatedServer.cancelServer') }}
              </v-btn>
            </div>
          </div>
        </div>

        <v-alert
          v-if="service.activeAllocation?.lastError"
          type="error"
          variant="tonal"
          density="compact"
          class="mt-3"
          data-testid="dedicated-server-error-alert"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs">{{ service.activeAllocation.lastError }}</span>
            <v-btn
              size="x-small"
              variant="text"
              color="error"
              prepend-icon="terminal"
              @click="openConsole(service)"
            >
              {{ t('dedicatedServer.inspectLogs') }}
            </v-btn>
          </div>
        </v-alert>
      </v-card>
    </div>

    <!-- Available Plans: Camp / Lodge / Village -->
    <div v-if="regionGroups.length" class="grid gap-3">
      <div class="text-xs font-semibold uppercase tracking-wide opacity-60">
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
          class="plan-card surface-card-clickable theme-card flex flex-col justify-between p-5"
          :class="[
            `plan-card--${offerMeta(offer).tier}`,
            { 'plan-card--disabled': !isOfferAvailable(offer) },
          ]"
          @click="openCreateDialog(offer)"
          @keydown.enter.prevent="openCreateDialog(offer)"
          @keydown.space.prevent="openCreateDialog(offer)"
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
              <div class="mt-1 text-xs opacity-70">
                {{
                  t('dedicatedServer.hourlyRate', {
                    hourly: formatMoney(offer.currency, offer.hourlyMinor),
                    hours: Math.max(1, Math.round(offer.minimumSeconds / 3600)),
                  })
                }}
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
              @click.stop="openCreateDialog(offer)"
            >
              {{ isOfferAvailable(offer) ? t('dedicatedServer.selectPlan') : t('dedicatedServer.comingSoon') }}
            </v-btn>
          </div>
        </div>
      </div>
    </div>

    <v-card
      v-else-if="!loading && !errorMessage && !services.length"
      class="surface-card-subsection theme-card pa-4 text-sm opacity-75"
      :elevation="tokens.cardSubsectionElevation.value"
    >
      {{ t('dedicatedServer.unavailable') }}
    </v-card>

    <!-- Shared Server Creation Dialog -->
    <MultiplayerDedicatedCreateDialog
      v-model="createDialogOpen"
      :offer="selectedOffer"
      :dns-base-domain="dnsBaseDomain"
      :default-subdomain="defaultSubdomain"
      :creating="creating"
      :error="createDialogError"
      @confirm="confirmCreate"
    />

    <!-- Live Console Dialog -->
    <MultiplayerDedicatedConsoleDialog
      v-model="consoleDialogOpen"
      :service="activeConsoleService"
    />

    <!-- Server Settings Dialog -->
    <MultiplayerDedicatedSettingsDialog
      v-model="settingsDialogOpen"
      :service="activeSettingsService"
      @saved="onSettingsSaved"
    />

    <!-- Destructive Action Confirmation Dialog (Reset World / Cancel Server) -->
    <v-dialog
      v-model="confirmDialogOpen"
      max-width="440"
      :persistent="confirmingAction"
    >
      <v-card v-if="confirmAction" data-testid="dedicated-confirm-dialog">
        <v-card-title class="text-base font-semibold">
          {{ confirmAction.type === 'reset-world' ? t('dedicatedServer.resetWorldConfirmTitle') : t('dedicatedServer.cancelServerConfirmTitle') }}
        </v-card-title>
        <v-card-text class="text-sm opacity-80">
          {{
            confirmAction.type === 'reset-world'
              ? t('dedicatedServer.resetWorldConfirmBody', { name: confirmAction.service.name })
              : t('dedicatedServer.cancelServerConfirmBody', { name: confirmAction.service.name })
          }}
        </v-card-text>
        <v-card-actions class="gap-2">
          <v-spacer />
          <v-btn
            variant="text"
            :disabled="confirmingAction"
            @click="confirmDialogOpen = false"
          >
            {{ t('shared.cancel') }}
          </v-btn>
          <v-btn
            :color="confirmAction.type === 'reset-world' ? 'warning' : 'error'"
            :loading="confirmingAction"
            data-testid="dedicated-confirm-submit-btn"
            @click="executeConfirmAction"
          >
            {{ confirmAction.type === 'reset-world' ? t('dedicatedServer.resetWorldConfirmAction') : t('dedicatedServer.cancelServerConfirmAction') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script lang="ts" setup>
import AppCopyChip from '@/components/AppCopyChip.vue'
import { useService } from '@/composables'
import { useDedicatedServerBindings } from '@/composables/dedicatedServerBindings'
import { kInstances } from '@/composables/instances'
import { kSurfaceTokens } from '@/composables/surfaceTokens'
import { kUserContext } from '@/composables/user'
import {
  advanceDedicatedServerStep,
  formatDedicatedMoney,
  formatDedicatedServerAddress,
  groupDedicatedOffersByRegion,
  inferNearestDedicatedRegion,
  isDedicatedServerTransitional,
  resolveDedicatedOfferTierMeta,
  suggestDefaultSubdomain,
} from '@/util/dedicatedRental'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { useIntervalFn } from '@vueuse/core'
import {
  DedicatedRentalServiceKey,
  type DedicatedRentalOffer,
  type DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'
import MultiplayerDedicatedConsoleDialog from './MultiplayerDedicatedConsoleDialog.vue'
import MultiplayerDedicatedCreateDialog from './MultiplayerDedicatedCreateDialog.vue'
import MultiplayerDedicatedRegionMap from './MultiplayerDedicatedRegionMap.vue'
import MultiplayerDedicatedSettingsDialog from './MultiplayerDedicatedSettingsDialog.vue'

const emit = defineEmits<{
  (e: 'balance-changed'): void
  (e: 'services-updated', services: DedicatedRentalServiceRecord[]): void
}>()

const { t, locale } = useI18n()
const router = useRouter()
const tokens = injection(kSurfaceTokens)
const dedicatedService = useService(DedicatedRentalServiceKey)
const { instances, selectedInstance } = injection(kInstances)
const { gameProfile, userProfile } = injection(kUserContext)
const { getBoundInstance } = useDedicatedServerBindings()

const loading = ref(false)
const errorMessage = ref<string>()
const requiresSignIn = ref(false)
const offers = ref<DedicatedRentalOffer[]>([])
const recommendedRegionCode = ref<string>()
const selectedRegionCode = ref<string>()
const dnsBaseDomain = ref('play.xmcl.app')
const services = ref<DedicatedRentalServiceRecord[]>([])

const createDialogOpen = ref(false)
const selectedOffer = ref<DedicatedRentalOffer>()
const creating = ref(false)
const createDialogError = ref<string>()

const busyServiceId = ref<string>()
const downloadingServiceId = ref<string>()
const editingSubdomainServiceId = ref<string>()
const editingSubdomainValue = ref('')
const savingSubdomainServiceId = ref<string>()

const consoleDialogOpen = ref(false)
const consoleServiceId = ref<string>()
const activeConsoleService = computed(() =>
  services.value.find((s) => s.serviceId === consoleServiceId.value),
)

const settingsDialogOpen = ref(false)
const settingsServiceId = ref<string>()
const activeSettingsService = computed(() =>
  services.value.find((s) => s.serviceId === settingsServiceId.value),
)

const confirmDialogOpen = ref(false)
const confirmingAction = ref(false)
const confirmAction = ref<{ type: 'reset-world' | 'cancel-service'; service: DedicatedRentalServiceRecord }>()

const bootstrappedAllocations = new Set<string>()
let polling = false

const defaultSubdomain = computed(() =>
  suggestDefaultSubdomain(
    gameProfile.value?.name || userProfile.value?.username,
    gameProfile.value?.id || userProfile.value?.id,
  ),
)

const regionGroups = computed(() => groupDedicatedOffersByRegion(offers.value))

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
    recommendedRegionCode: recommendedRegionCode.value,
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

watch([regionGroups, nearestRegionCode], ([groups, nearest]) => {
  if (!groups.length) {
    selectedRegionCode.value = undefined
    return
  }
  if (selectedRegionCode.value && groups.some((group) => group.regionCode === selectedRegionCode.value)) {
    return
  }
  selectedRegionCode.value = nearest || groups.find((group) => group.available)?.regionCode || groups[0].regionCode
}, { immediate: true })

function offerMeta(offer: DedicatedRentalOffer) {
  return resolveDedicatedOfferTierMeta(offer)
}

function tierColor(offer: DedicatedRentalOffer) {
  switch (offerMeta(offer).tier) {
    case 'camp':
      return 'success'
    case 'lodge':
      return 'info'
    case 'village':
      return 'warning'
    default:
      return 'primary'
  }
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

function openCreateDialog(offer: DedicatedRentalOffer) {
  if (!isOfferAvailable(offer)) return
  selectedOffer.value = offer
  createDialogError.value = undefined
  createDialogOpen.value = true
}

function formatSubdomainError(err: unknown, fallbackKey: string): string {
  const msg = getErrorMessage(err)
  const code = (err as { exception?: { code?: string }; code?: string } | undefined)?.exception?.code
    ?? (err as { code?: string } | undefined)?.code
    ?? ''
  const combined = `${code} ${msg}`.toLowerCase()
  if (combined.includes('subdomain_taken')) {
    return t('dedicatedServer.subdomainTaken')
  }
  if (combined.includes('subdomain_reserved')) {
    return t('dedicatedServer.subdomainReserved')
  }
  if (combined.includes('invalid_subdomain')) {
    return t('dedicatedServer.subdomainInvalid')
  }
  return msg || t(fallbackKey)
}

function boundInstance(service: DedicatedRentalServiceRecord) {
  return getBoundInstance(service.serviceId, instances.value)
}

function openInstanceServerSettings(instancePath?: string) {
  if (instancePath) {
    selectedInstance.value = instancePath
  }
  router.push({ path: '/base-setting', query: { target: 'server' } })
}

const hasTransitional = computed(() =>
  services.value.some((s) => isDedicatedServerTransitional(s.activeAllocation?.stage)),
)

const { pause, resume } = useIntervalFn(
  () => {
    void pollTick()
  },
  6000,
  { immediate: false },
)

watch(hasTransitional, (active) => {
  if (active) resume()
  else pause()
})

onMounted(() => {
  void refresh()
})

onBeforeUnmount(() => {
  pause()
})

function createIdempotencyKey(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function refresh() {
  loading.value = true
  errorMessage.value = undefined
  requiresSignIn.value = false
  try {
    const [catalog, nextServices] = await Promise.all([
      dedicatedService.getDedicatedRentalCatalog(),
      dedicatedService.listDedicatedRentalServices(),
    ])
    offers.value = catalog.offers
    recommendedRegionCode.value = catalog.recommendedRegionCode
    if (catalog.dnsBaseDomain) {
      dnsBaseDomain.value = catalog.dnsBaseDomain
    }
    services.value = nextServices
    emit('services-updated', nextServices)
  } catch (err) {
    const msg = getErrorMessage(err)
    if (msg.includes('xmcl_account_session_missing') || msg.includes('Sign in')) {
      requiresSignIn.value = true
      errorMessage.value = t('dedicatedServer.signInRequired')
    } else if (msg.includes('not_found') || msg.includes('404')) {
      offers.value = []
      services.value = []
      emit('services-updated', [])
    } else {
      errorMessage.value = msg || t('dedicatedServer.loadError')
    }
  } finally {
    loading.value = false
  }
}

async function pollTick() {
  if (polling) return
  polling = true
  try {
    const transitional = services.value.filter((s) =>
      isDedicatedServerTransitional(s.activeAllocation?.stage),
    )
    for (const service of transitional) {
      try {
        await advanceDedicatedServerStep(dedicatedService, service, bootstrappedAllocations)
      } catch {
        // Fresh VMs may still be warming up sshd; retry on next poll tick.
      }
    }
    const prevStages = services.value.map((s) => s.activeAllocation?.stage).join(',')
    const nextServices = await dedicatedService.listDedicatedRentalServices()
    services.value = nextServices
    emit('services-updated', nextServices)
    if (nextServices.map((s) => s.activeAllocation?.stage).join(',') !== prevStages) {
      emit('balance-changed')
    }
  } finally {
    polling = false
  }
}

async function confirmCreate(payload: {
  offer: DedicatedRentalOffer
  name: string
  subdomain: string
}) {
  creating.value = true
  createDialogError.value = undefined
  try {
    await dedicatedService.createDedicatedRentalService({
      offerId: payload.offer.offerId,
      offerVersion: payload.offer.version,
      name: payload.name || undefined,
      subdomain: payload.subdomain || undefined,
      idempotencyKey: createIdempotencyKey('create'),
    })
    createDialogOpen.value = false
    await refresh()
    emit('balance-changed')
  } catch (err) {
    createDialogError.value = formatSubdomainError(err, 'dedicatedServer.createError')
  } finally {
    creating.value = false
  }
}

function startEditSubdomain(service: DedicatedRentalServiceRecord) {
  editingSubdomainServiceId.value = service.serviceId
  editingSubdomainValue.value = service.subdomain || defaultSubdomain.value
  errorMessage.value = undefined
}

function cancelEditSubdomain() {
  editingSubdomainServiceId.value = undefined
  editingSubdomainValue.value = ''
}

async function saveSubdomain(service: DedicatedRentalServiceRecord) {
  const nextSubdomain = editingSubdomainValue.value.trim()
  if (!nextSubdomain) return
  savingSubdomainServiceId.value = service.serviceId
  errorMessage.value = undefined
  try {
    const updated = await dedicatedService.updateDedicatedRentalSubdomain(
      service.serviceId,
      nextSubdomain,
    )
    const idx = services.value.findIndex((s) => s.serviceId === service.serviceId)
    if (idx >= 0) {
      services.value[idx] = { ...services.value[idx], ...updated }
      emit('services-updated', [...services.value])
    }
    editingSubdomainServiceId.value = undefined
  } catch (err) {
    errorMessage.value = formatSubdomainError(err, 'dedicatedServer.subdomainUpdateError')
  } finally {
    savingSubdomainServiceId.value = undefined
  }
}

async function start(service: DedicatedRentalServiceRecord) {
  busyServiceId.value = service.serviceId
  errorMessage.value = undefined
  try {
    await dedicatedService.startDedicatedRentalService(
      service.serviceId,
      createIdempotencyKey('start'),
    )
    await refresh()
    emit('balance-changed')
  } catch (err) {
    errorMessage.value = getErrorMessage(err) || t('dedicatedServer.startError')
  } finally {
    busyServiceId.value = undefined
  }
}

async function stop(service: DedicatedRentalServiceRecord) {
  busyServiceId.value = service.serviceId
  errorMessage.value = undefined
  try {
    await dedicatedService.stopDedicatedRentalService(
      service.serviceId,
      createIdempotencyKey('stop'),
    )
    await refresh()
  } catch (err) {
    errorMessage.value = getErrorMessage(err) || t('dedicatedServer.stopError')
  } finally {
    busyServiceId.value = undefined
  }
}

function canStart(service: DedicatedRentalServiceRecord) {
  return service.status === 'active' && !service.activeAllocation
}

function canStop(service: DedicatedRentalServiceRecord) {
  const stage = service.activeAllocation?.stage
  return stage === 'ready' || stage === 'enrolled'
}

function hasConsole(service: DedicatedRentalServiceRecord) {
  const stage = service.activeAllocation?.stage
  return !!stage && stage !== 'released'
}

function isStopped(service: DedicatedRentalServiceRecord) {
  const stage = service.activeAllocation?.stage
  return !stage || stage === 'released' || stage === 'failed'
}

function canResetWorld(service: DedicatedRentalServiceRecord) {
  return service.status === 'active' && isStopped(service) && !!service.canonical
}

function canCancelService(service: DedicatedRentalServiceRecord) {
  return service.status === 'active' && isStopped(service)
}

function openConsole(service: DedicatedRentalServiceRecord) {
  consoleServiceId.value = service.serviceId
  consoleDialogOpen.value = true
}

function openSettings(service: DedicatedRentalServiceRecord) {
  settingsServiceId.value = service.serviceId
  settingsDialogOpen.value = true
}

function onSettingsSaved(updated: DedicatedRentalServiceRecord) {
  const idx = services.value.findIndex((s) => s.serviceId === updated.serviceId)
  if (idx >= 0) {
    services.value[idx] = { ...services.value[idx], ...updated }
    emit('services-updated', [...services.value])
  } else {
    void refresh()
  }
}

async function downloadWorld(service: DedicatedRentalServiceRecord) {
  downloadingServiceId.value = service.serviceId
  errorMessage.value = undefined
  try {
    const res = await dedicatedService.getDedicatedRentalWorldDownload(service.serviceId)
    window.open(res.url, '_blank', 'noopener,noreferrer')
  } catch (err) {
    errorMessage.value = getErrorMessage(err) || t('dedicatedServer.downloadWorldError')
  } finally {
    downloadingServiceId.value = undefined
  }
}

function promptResetWorld(service: DedicatedRentalServiceRecord) {
  confirmAction.value = { type: 'reset-world', service }
  confirmDialogOpen.value = true
}

function promptCancelService(service: DedicatedRentalServiceRecord) {
  confirmAction.value = { type: 'cancel-service', service }
  confirmDialogOpen.value = true
}

async function executeConfirmAction() {
  const action = confirmAction.value
  if (!action) return
  confirmingAction.value = true
  busyServiceId.value = action.service.serviceId
  errorMessage.value = undefined
  try {
    if (action.type === 'reset-world') {
      await dedicatedService.resetDedicatedRentalWorld(action.service.serviceId)
    } else {
      await dedicatedService.cancelDedicatedRentalService(action.service.serviceId)
    }
    confirmDialogOpen.value = false
    confirmAction.value = undefined
    await refresh()
    emit('balance-changed')
  } catch (err) {
    errorMessage.value =
      getErrorMessage(err) ||
      t(action.type === 'reset-world' ? 'dedicatedServer.resetWorldError' : 'dedicatedServer.cancelServerError')
  } finally {
    confirmingAction.value = false
    busyServiceId.value = undefined
  }
}

function isTransitional(service: DedicatedRentalServiceRecord) {
  return isDedicatedServerTransitional(service.activeAllocation?.stage)
}

function primaryAddress(service: DedicatedRentalServiceRecord) {
  const byHostname = formatDedicatedServerAddress(service.activeAllocation, service)
  if (byHostname) return byHostname
  if (service.hostname) return service.hostname
  return formatDedicatedServerAddress(service.activeAllocation)
}

function rawIpAddress(service: DedicatedRentalServiceRecord) {
  return formatDedicatedServerAddress(service.activeAllocation)
}

function stageColor(service: DedicatedRentalServiceRecord) {
  const stage = service.activeAllocation?.stage
  if (!stage || stage === 'released') return 'default'
  if (stage === 'ready') return 'success'
  if (stage === 'failed') return 'error'
  return 'warning'
}

function stageIcon(service: DedicatedRentalServiceRecord) {
  const stage = service.activeAllocation?.stage
  if (stage === 'ready') return 'check_circle'
  if (stage === 'failed') return 'error'
  return 'pause_circle'
}

function stageLabel(service: DedicatedRentalServiceRecord) {
  const stage = service.activeAllocation?.stage ?? 'idle'
  return t(`dedicatedServer.stage.${stage}`)
}

function stageHint(service: DedicatedRentalServiceRecord) {
  const stage = service.activeAllocation?.stage ?? 'idle'
  return t(`dedicatedServer.stageHint.${stage}`)
}

function formatMoney(currency: string, amountMinor: number) {
  return formatDedicatedMoney(currency, amountMinor, locale.value)
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
}

function formatDateTime(iso: string) {
  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso))
}
</script>

<style scoped>
.server-card {
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
}

.address-panel {
  background: rgba(var(--v-theme-on-surface), 0.04);
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
}

.spec-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.05);
  font-size: 0.78rem;
  line-height: 1.25;
}

.spec-badge__label {
  opacity: 0.65;
}

.spec-badge__value {
  font-weight: 600;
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

.region-picker-card {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
  background: var(--surface-bg);
}

.region-picker-card--active {
  border-color: rgba(var(--v-theme-primary), 0.4);
  background: rgba(var(--v-theme-primary), 0.06);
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
</style>
