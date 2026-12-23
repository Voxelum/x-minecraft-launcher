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
      @click:close="clearError"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span>{{ errorMessage }}</span>
        <v-btn
          v-if="lastErrorInsufficientBalance"
          size="x-small"
          color="primary"
          variant="flat"
          prepend-icon="payments"
          data-testid="dedicated-error-top-up-btn"
          @click="$emit('open-billing')"
        >
          {{ t('dedicatedServer.topUpNow') }}
        </v-btn>
      </div>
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
              <template v-if="service.status !== 'cancelled' && isDedicatedOfferHourly(service.offer)">
                <span class="opacity-40">·</span>
                <span>{{ formatMoney(service.offer.currency, service.offer.hourlyMinor) }}{{ t('dedicatedServer.perHourShort') }}</span>
              </template>
              <template v-if="service.modpack">
                <span class="opacity-40">·</span>
                <span class="font-medium text-primary">
                  MC {{ service.modpack.minecraftVersion }} {{ service.modpack.loader.kind }}
                </span>
              </template>
              <template v-if="service.status !== 'cancelled' && service.funding">
                <span class="opacity-40">·</span>
                <span class="font-medium text-success" data-testid="dedicated-server-friend-pool">
                  {{ t('dedicatedServer.friendPoolShort') }}:
                  {{ formatMoney(service.funding.currency || service.offer.currency, service.funding.poolAvailableMinor) }}
                  (~{{ formatEstimatedHours(service.funding.estimatedHoursFromPool) }} {{ t('dedicatedServer.hoursShort') }})
                </span>
              </template>
            </div>
          </div>

          <div v-if="service.status !== 'cancelled'" class="flex shrink-0 flex-wrap items-center gap-2">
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
                v-if="isRentalLive(service) && service.activeAllocation?.onlinePlayers !== undefined"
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

        <!-- Allocation and save state are independent. -->
        <div v-if="stageHint(service)" class="mt-2.5 text-xs opacity-75">
          {{ stageHint(service) }}
        </div>

        <v-alert v-if="hasRecoveryCopy(service)" type="warning" variant="tonal" density="compact" class="mt-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs">{{ t('dedicatedServer.recoveryCopyWarning') }}</span>
            <v-btn
              size="small"
              variant="tonal"
              prepend-icon="download"
              :loading="downloadingServiceId === service.serviceId"
              @click="downloadWorld(service, 'recovery')"
            >
              {{ t('dedicatedServer.downloadRecovery') }}
            </v-btn>
          </div>
        </v-alert>

        <!-- Row 2: Compact Connection Address Bar -->
        <div
          v-if="service.status !== 'cancelled' || hasDownloadableRentalWorld(service)"
          class="address-panel mt-3 rounded-lg px-3 py-2"
          data-testid="dedicated-server-address-panel"
        >
          <div
            v-if="service.status !== 'cancelled' && editingSubdomainServiceId === service.serviceId"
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
            <div v-if="service.status !== 'cancelled' && service.saveStatus !== 'recovery_required'" class="flex flex-wrap items-center gap-2 min-w-0">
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
                v-if="isRentalLive(service) && service.activeAllocation?.ip && service.hostname"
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
                v-if="service.status !== 'cancelled'"
                size="x-small"
                variant="tonal"
                color="primary"
                prepend-icon="share"
                data-testid="dedicated-server-chip-in-btn"
                @click="openFundingShare(service)"
              >
                {{ t('dedicatedServer.shareChipInLink') }}
              </v-btn>
              <v-btn
                v-if="service.status !== 'cancelled'"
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
                v-if="canCancelRental(service)"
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

        <!-- Low-Balance Grace Period Alert -->
        <v-alert
          v-if="service.status !== 'cancelled' && graceCountdown(service)"
          type="warning"
          variant="tonal"
          density="compact"
          class="mt-3"
          data-testid="dedicated-server-grace-alert"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-medium">
              {{ t('dedicatedServer.gracePeriodBanner', { countdown: graceCountdown(service) }) }}
            </span>
            <div class="flex flex-wrap items-center gap-1.5">
              <v-btn
                size="x-small"
                color="warning"
                variant="flat"
                prepend-icon="payments"
                @click="$emit('open-billing')"
              >
                {{ t('multiplayer.addFunds') }}
              </v-btn>
              <v-btn
                size="x-small"
                variant="tonal"
                prepend-icon="share"
                @click="openFundingShare(service)"
              >
                {{ t('dedicatedServer.copyChipInLink') }}
              </v-btn>
            </div>
          </div>
        </v-alert>

        <!-- Past Due Recovery Alert -->
        <v-alert
          v-if="service.status === 'past_due'"
          type="error"
          variant="tonal"
          density="compact"
          class="mt-3"
          data-testid="dedicated-server-past-due-alert"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-medium">
              {{ t('dedicatedServer.pastDueBanner') }}
            </span>
            <v-btn
              size="x-small"
              color="error"
              variant="flat"
              prepend-icon="payments"
              @click="$emit('open-billing')"
            >
              {{ t('multiplayer.addFunds') }}
            </v-btn>
          </div>
        </v-alert>

        <v-alert
          v-if="service.status !== 'cancelled' && service.activeAllocation?.lastError"
          type="error"
          variant="tonal"
          density="compact"
          class="mt-3"
          data-testid="dedicated-server-error-alert"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs">{{ service.activeAllocation.lastError }}</span>
            <div class="flex items-center gap-1">
              <v-btn
                size="x-small"
                variant="flat"
                color="error"
                prepend-icon="auto_awesome"
                :loading="diagnosingServiceId === service.serviceId"
                :disabled="!!diagnosingServiceId"
                data-testid="dedicated-server-diagnose-error-btn"
                @click="diagnoseServiceError(service)"
              >
                {{ t('dedicatedServer.quickDiagDiagnoseError') }}
              </v-btn>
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
          </div>
        </v-alert>
      </v-card>
    </div>

    <!-- Unified Together Lodge Catalog -->
    <MultiplayerDedicatedOfferCatalog
      v-if="offers.length"
      :offers="offers"
      :recommended-region-code="recommendedRegionCode"
      :ai-escalations-per-period="aiEscalationsPerPeriod"
      @select="openCreateDialog"
    />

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
      :available-balance-minor="availableBalanceMinor"
      :creating="creating"
      :error="createDialogError"
      @confirm="confirmCreate"
      @starter-pack-fulfilled="onStarterPackFulfilled"
    />

    <!-- Friend Chip-In Share Link Dialog -->
    <MultiplayerDedicatedFundingShareDialog
      v-model="fundingShareDialogOpen"
      :service="activeFundingShareService"
      :dns-base-domain="dnsBaseDomain"
      @updated="refresh"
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
import { useBigPicture } from '@/composables/bigPicture'
import AppCopyChip from '@/components/AppCopyChip.vue'
import { useService } from '@/composables'
import { useDedicatedPolling, useDedicatedServerBindings } from '@/composables/dedicatedServerBindings'
import { kInstances } from '@/composables/instances'
import { kSurfaceTokens } from '@/composables/surfaceTokens'
import { kUserContext } from '@/composables/user'
import {
  advanceDedicatedServerStep,
  createDedicatedIdempotencyKey,
  formatDedicatedMoney,
  formatDedicatedRentalError,
  formatDedicatedServerAddress,
  formatEstimatedHours,
  formatGraceCountdown,
  canCancelRental,
  getDedicatedStagePresentation,
  hasDownloadableRentalWorld,
  hasRecoveryCopy,
  isRentalLive,
  rentalAllocationEnded,
  shouldPollRental,
  getDedicatedTierPresentation,
  isDedicatedOfferHourly,
  isDedicatedServerTransitional,
  isInsufficientBalanceError,
  resolveDedicatedOfferTierMeta,
  suggestDefaultSubdomain,
} from '@/util/dedicatedRental'
import { kAgent } from '@/composables/agent'
import { useAgentChatOpen } from '@/composables/agentChat'
import { useAgentSettings } from '@/composables/agent/settings'
import {
  createAiEscalationId,
  formatDedicatedDiagnosticPrompt,
} from '@/util/dedicatedDiagnostics'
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
import MultiplayerDedicatedFundingShareDialog from './MultiplayerDedicatedFundingShareDialog.vue'
import MultiplayerDedicatedOfferCatalog from './MultiplayerDedicatedOfferCatalog.vue'
import MultiplayerDedicatedSettingsDialog from './MultiplayerDedicatedSettingsDialog.vue'

const props = defineProps<{
  bigPicturePanel?: boolean
  aiEscalationsPerPeriod?: number
  availableBalanceMinor?: number
}>()

const emit = defineEmits<{
  (e: 'balance-changed'): void
  (e: 'services-updated', services: DedicatedRentalServiceRecord[]): void
  (e: 'open-billing'): void
}>()

const { t, locale } = useI18n()
const router = useRouter()
const { isBigPicture, exitBigPicture } = useBigPicture()
const tokens = injection(kSurfaceTokens)
const dedicatedService = useService(DedicatedRentalServiceKey)
const { instances, selectedInstance } = injection(kInstances)
const { gameProfile, userProfile } = injection(kUserContext)
const { getBoundInstance } = useDedicatedServerBindings()
const agent = injection(kAgent)
const agentSettings = useAgentSettings()
const { open: openAgentChat } = useAgentChatOpen()
const diagnosingServiceId = ref<string | undefined>()

async function diagnoseServiceError(service: DedicatedRentalServiceRecord) {
  if (diagnosingServiceId.value) return
  diagnosingServiceId.value = service.serviceId
  try {
    const consoleRes = await dedicatedService
      .getDedicatedRentalConsole(service.serviceId)
      .catch(() => undefined)
    const prompt = formatDedicatedDiagnosticPrompt({
      kind: 'start_failed',
      service,
      console: consoleRes,
    })
    const escalationId = createAiEscalationId()
    await agentSettings.ready
    if (!agent.available.value) {
      await agentSettings.refreshStatus().catch(() => undefined)
    }
    if (!agent.available.value) {
      openAgentChat({ prompt, kind: 'common' })
      return
    }
    openAgentChat({ kind: 'common' })
    if (!agent.running.value) {
      void agent.send(prompt, { escalationId }).catch(() => undefined)
    }
  } finally {
    diagnosingServiceId.value = undefined
  }
}

const loading = ref(false)
const errorMessage = ref<string>()
const lastErrorInsufficientBalance = ref(false)
const requiresSignIn = ref(false)

function clearError() {
  errorMessage.value = undefined
  lastErrorInsufficientBalance.value = false
}

const offers = ref<DedicatedRentalOffer[]>([])
const recommendedRegionCode = ref<string>()
const dnsBaseDomain = ref('play.xmcl.app')
const services = ref<DedicatedRentalServiceRecord[]>([])

const nowMs = ref(Date.now())
const hasGracePeriod = computed(() =>
  services.value.some((s) => !!s.activeAllocation?.graceExpiresAt),
)
const { pause: pauseGraceTick, resume: resumeGraceTick } = useIntervalFn(
  () => {
    nowMs.value = Date.now()
  },
  1000,
  { immediate: false },
)
watch(hasGracePeriod, (active) => {
  if (active) {
    nowMs.value = Date.now()
    resumeGraceTick()
  } else {
    pauseGraceTick()
  }
}, { immediate: true })

function graceCountdown(service: DedicatedRentalServiceRecord) {
  return formatGraceCountdown(service.activeAllocation?.graceExpiresAt, nowMs.value)
}

const fundingShareDialogOpen = ref(false)
const fundingShareServiceId = ref<string>()
const activeFundingShareService = computed(() =>
  services.value.find((s) => s.status !== 'cancelled' && s.serviceId === fundingShareServiceId.value),
)

function openFundingShare(service: DedicatedRentalServiceRecord) {
  fundingShareServiceId.value = service.serviceId
  fundingShareDialogOpen.value = true
}

async function onStarterPackFulfilled() {
  await refresh()
  emit('balance-changed')
}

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
  services.value.find((s) => s.status !== 'cancelled' && s.serviceId === consoleServiceId.value),
)

const settingsDialogOpen = ref(false)
const settingsServiceId = ref<string>()
const activeSettingsService = computed(() =>
  services.value.find((s) => s.status !== 'cancelled' && s.serviceId === settingsServiceId.value),
)

const confirmDialogOpen = ref(false)
const confirmingAction = ref(false)
const confirmAction = ref<{ type: 'reset-world' | 'cancel-service'; service: DedicatedRentalServiceRecord }>()

let polling = false
let disposed = false

const defaultSubdomain = computed(() =>
  suggestDefaultSubdomain(
    gameProfile.value?.name || userProfile.value?.username,
    gameProfile.value?.id || userProfile.value?.id,
  ),
)

function offerMeta(offer: DedicatedRentalOffer) {
  return resolveDedicatedOfferTierMeta(offer)
}

function tierColor(offer: DedicatedRentalOffer) {
  return getDedicatedTierPresentation(offer).color
}

function openCreateDialog(offer: DedicatedRentalOffer) {
  if (offer.availabilityStatus === 'coming_soon') return
  selectedOffer.value = offer
  createDialogError.value = undefined
  createDialogOpen.value = true
}

function formatSubdomainError(err: unknown, fallbackKey: string): string {
  return formatDedicatedRentalError(err, t, fallbackKey)
}

function boundInstance(service: DedicatedRentalServiceRecord) {
  return getBoundInstance(service.serviceId, instances.value)
}

function openInstanceServerSettings(instancePath?: string) {
  if (instancePath) {
    selectedInstance.value = instancePath
  }
  if (isBigPicture.value) exitBigPicture()
  router.push({ path: '/base-setting', query: { target: 'server' } })
}

const hasTransitional = computed(() =>
  services.value.some(shouldPollRental),
)

const hasReady = computed(() => services.value.some(s => s.activeAllocation?.stage === 'ready'))
const suspended = useDedicatedPolling(!!props.bigPicturePanel, hasTransitional, hasReady, pollTick)
watch(suspended, (hidden) => {
  if (!hidden) void refresh()
})

onMounted(() => {
  if (!suspended.value) void refresh()
})

onBeforeUnmount(() => {
  disposed = true
})

function createIdempotencyKey(prefix: string) {
  return createDedicatedIdempotencyKey(prefix)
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
    const settled = rentalAllocationEnded(services.value, nextServices)
    services.value = nextServices
    emit('services-updated', nextServices)
    if (settled) emit('balance-changed')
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
  if (disposed || suspended.value || polling) return
  polling = true
  try {
    const transitional = services.value.filter((s) =>
      isDedicatedServerTransitional(s.activeAllocation?.stage),
    )
    for (const service of transitional) {
      if (disposed || suspended.value) return
      try {
        await advanceDedicatedServerStep(dedicatedService, service)
      } catch {
        // Fresh VMs may still be warming up sshd; retry on next poll tick.
      }
    }
    if (disposed || suspended.value || loading.value) return
    const before = services.value
    const nextServices = await dedicatedService.listDedicatedRentalServices()
    if (disposed || suspended.value || loading.value || services.value !== before) return
    services.value = nextServices
    emit('services-updated', nextServices)
    if (rentalAllocationEnded(before, nextServices) || nextServices.some((s, i) => s.activeAllocation?.stage !== before[i]?.activeAllocation?.stage)) {
      emit('balance-changed')
    }
  } catch (err) {
    errorMessage.value = getErrorMessage(err)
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
  if (!services.value.some(s => s.serviceId === service.serviceId && s.status !== 'cancelled')) return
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
  if (!canStart(service)) return
  busyServiceId.value = service.serviceId
  clearError()
  try {
    await dedicatedService.startDedicatedRentalService(
      service.serviceId,
      createIdempotencyKey('start'),
    )
    await refresh()
    emit('balance-changed')
  } catch (err) {
    lastErrorInsufficientBalance.value = isInsufficientBalanceError(err)
    errorMessage.value = formatDedicatedRentalError(err, t, 'dedicatedServer.startError')
  } finally {
    busyServiceId.value = undefined
  }
}

async function stop(service: DedicatedRentalServiceRecord) {
  busyServiceId.value = service.serviceId
  errorMessage.value = undefined
  try {
    const generation = service.activeAllocation?.generation ?? service.generation ?? 0
    await dedicatedService.stopDedicatedRentalService(
      service.serviceId,
      `stop-${service.serviceId}-g${generation}`,
      generation,
    )
    await refresh()
  } catch (err) {
    // The response can be lost even after release; refresh without replaying stop.
    await refresh()
    errorMessage.value = formatDedicatedRentalError(err, t, 'dedicatedServer.stopError')
  } finally {
    busyServiceId.value = undefined
  }
}

function canStart(service: DedicatedRentalServiceRecord) {
  return service.status === 'active' && getDedicatedStagePresentation(service, t).canStart
}

function canStop(service: DedicatedRentalServiceRecord) {
  const stage = service.activeAllocation?.stage
  return getDedicatedStagePresentation(service, t).canStop && (stage === 'ready' || stage === 'enrolled')
}

function hasConsole(service: DedicatedRentalServiceRecord) {
  const stage = service.activeAllocation?.stage
  return !!stage && stage !== 'released'
}

function canResetWorld(service: DedicatedRentalServiceRecord) {
  return canStart(service) && !!service.canonical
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

async function downloadWorld(service: DedicatedRentalServiceRecord, source: 'canonical' | 'recovery' = 'canonical') {
  if (source === 'recovery' && !hasRecoveryCopy(service)) return
  downloadingServiceId.value = service.serviceId
  errorMessage.value = undefined
  try {
    const res = source === 'recovery'
      ? await dedicatedService.getDedicatedRentalWorldDownload(service.serviceId, { source, revisionId: service.recoverySnapshot!.revisionId })
      : await dedicatedService.getDedicatedRentalWorldDownload(service.serviceId)
    window.open(res.url, '_blank', 'noopener,noreferrer')
  } catch (err) {
    errorMessage.value = formatDedicatedRentalError(err, t, 'dedicatedServer.downloadWorldError')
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
  const current = services.value.find(s => s.serviceId === action.service.serviceId)
  if (!current || !(action.type === 'reset-world' ? canResetWorld(current) : canCancelRental(current))) {
    confirmDialogOpen.value = false
    errorMessage.value = t('dedicatedServer.saveLocked')
    return
  }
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
    errorMessage.value = formatDedicatedRentalError(
      err,
      t,
      action.type === 'reset-world' ? 'dedicatedServer.resetWorldError' : 'dedicatedServer.cancelServerError',
    )
  } finally {
    confirmingAction.value = false
    busyServiceId.value = undefined
  }
}

function isTransitional(service: DedicatedRentalServiceRecord) {
  return service.saveStatus !== 'recovery_required' && shouldPollRental(service)
}

function primaryAddress(service: DedicatedRentalServiceRecord) {
  return formatDedicatedServerAddress(isRentalLive(service) ? service.activeAllocation : undefined, service)
}

function rawIpAddress(service: DedicatedRentalServiceRecord) {
  return formatDedicatedServerAddress(service.activeAllocation)
}

function stageColor(service: DedicatedRentalServiceRecord) {
  return getDedicatedStagePresentation(service, t).color
}

function stageIcon(service: DedicatedRentalServiceRecord) {
  return getDedicatedStagePresentation(service, t).icon
}

function stageLabel(service: DedicatedRentalServiceRecord) {
  return getDedicatedStagePresentation(service, t).label
}

function stageHint(service: DedicatedRentalServiceRecord) {
  const { hint } = getDedicatedStagePresentation(service, t)
  if (service.status === 'cancelled') return hint
  const time = service.canonical?.committedAt
  const snapshot = time ? t('dedicatedServer.restorePoint', { time: formatDateTime(time) }) : t('dedicatedServer.noSnapshotYet')
  return `${hint} · ${snapshot}`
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
</style>
