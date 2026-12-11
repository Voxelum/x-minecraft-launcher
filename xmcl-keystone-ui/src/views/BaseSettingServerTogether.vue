<template>
  <div
    class="border-t border-[var(--color-border)] px-4 py-4"
    data-testid="base-setting-server-together"
  >
    <div v-if="loading && !services.length && !requiresSignIn" class="flex items-center gap-3 py-4">
      <v-progress-circular indeterminate size="20" width="2" color="primary" />
      <span class="text-sm opacity-70">{{ t('shared.loading') }}</span>
    </div>

    <v-card
      v-else-if="requiresSignIn"
      variant="tonal"
      class="pa-4"
      data-testid="together-server-signin-card"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 flex-1">
          <div class="text-base font-semibold">{{ t('dedicatedServer.signInTitle') }}</div>
          <div class="mt-1 text-sm opacity-75">
            {{ t('dedicatedServer.signInRequired') }}
          </div>
        </div>
        <v-btn
          color="primary"
          prepend-icon="login"
          @click="goToTogetherServers"
        >
          {{ t('dedicatedServer.goToTogether') }}
        </v-btn>
      </div>
    </v-card>

    <v-card
      v-else-if="!services.length"
      variant="tonal"
      class="pa-5"
      data-testid="together-server-empty-card"
    >
      <div class="flex flex-wrap items-center justify-between gap-4">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <v-icon color="primary">cloud</v-icon>
            <h3 class="text-base font-semibold">{{ t('dedicatedServer.instanceEmptyTitle') }}</h3>
          </div>
          <p class="mt-1.5 text-sm opacity-75">
            {{ t('dedicatedServer.instanceEmptyDescription') }}
          </p>
        </div>
        <v-btn
          color="primary"
          size="large"
          prepend-icon="add_circle"
          data-testid="together-server-buy-btn"
          @click="goToTogetherServers"
        >
          {{ t('dedicatedServer.goToBuyServer') }}
        </v-btn>
      </div>
    </v-card>

    <div v-else class="flex flex-col gap-4">
      <v-alert
        v-if="errorMessage"
        type="error"
        variant="tonal"
        closable
        @click:close="errorMessage = undefined"
      >
        {{ errorMessage }}
      </v-alert>

      <div class="flex flex-wrap items-center gap-3">
        <v-select
          v-model="selectedServiceId"
          :items="serviceItems"
          item-title="title"
          item-value="serviceId"
          density="compact"
          hide-details
          variant="outlined"
          class="max-w-md flex-1"
          :label="t('dedicatedServer.selectServer')"
          data-testid="together-server-select"
        />
        <v-btn
          :aria-label="t('shared.refresh')"
          icon="refresh"
          variant="text"
          :loading="loading"
          @click="refresh"
        />
        <v-btn
          variant="tonal"
          prepend-icon="open_in_new"
          @click="goToTogetherServers"
        >
          {{ t('dedicatedServer.manageInTogether') }}
        </v-btn>
      </div>

      <v-card
        v-if="activeService"
        class="surface-card-subsection theme-card pa-4"
        :elevation="tokens.cardSubsectionElevation.value"
      >
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-lg font-semibold">{{ activeService.name }}</h3>
              <v-chip size="small" :color="stageColor(activeService)" variant="tonal">
                <v-progress-circular
                  v-if="isTransitional(activeService)"
                  indeterminate
                  size="12"
                  width="2"
                  class="mr-1.5"
                />
                <v-icon v-else start size="small">{{ stageIcon(activeService) }}</v-icon>
                {{ stageLabel(activeService) }}
              </v-chip>
              <v-chip size="x-small" variant="tonal">
                {{ t('dedicatedServer.generation', { count: activeService.generation }) }}
              </v-chip>
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <span class="spec-badge">
                <v-icon size="14" color="primary">speed</v-icon>
                <span class="opacity-65">{{ t('dedicatedServer.cpuLabel') }}</span>
                <span class="font-semibold">{{ activeService.offer.vcpu }} vCPU</span>
              </span>
              <span class="spec-badge">
                <v-icon size="14" color="primary">memory</v-icon>
                <span class="opacity-65">{{ t('dedicatedServer.memoryLabel') }}</span>
                <span class="font-semibold">{{ activeService.offer.memoryGiB }} GiB</span>
              </span>
              <span class="text-xs opacity-65">
                {{ formatMoney(activeService.offer.currency, activeService.offer.hourlyMinor) }}{{ t('dedicatedServer.perHourShort') }}
              </span>
            </div>
            <div class="mt-2 text-sm opacity-80">
              {{ stageHint(activeService) }}
            </div>

            <div class="address-panel mt-3 rounded-xl px-3.5 py-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 text-xs font-medium opacity-70">
                  <v-icon size="14" color="primary">public</v-icon>
                  <span>{{ t('dedicatedServer.connectionAddressLabel') }}</span>
                </div>
                <v-btn
                  v-if="!editingSubdomain"
                  size="x-small"
                  variant="text"
                  prepend-icon="edit"
                  data-testid="together-server-edit-subdomain-btn"
                  @click="startEditSubdomain(activeService)"
                >
                  {{ activeService.hostname ? t('dedicatedServer.subdomainEdit') : t('dedicatedServer.subdomainSet') }}
                </v-btn>
              </div>
              <div
                v-if="editingSubdomain"
                class="mt-2 flex max-w-md flex-wrap items-center gap-2"
              >
                <v-text-field
                  v-model="editingSubdomainValue"
                  density="compact"
                  hide-details
                  variant="outlined"
                  maxlength="32"
                  :suffix="`.${dnsBaseDomain}`"
                  :placeholder="t('dedicatedServer.subdomainPlaceholder')"
                  :disabled="savingSubdomain"
                  data-testid="together-server-subdomain-input"
                  @keyup.enter="saveSubdomain(activeService)"
                />
                <v-btn
                  size="small"
                  color="primary"
                  :loading="savingSubdomain"
                  data-testid="together-server-subdomain-save"
                  @click="saveSubdomain(activeService)"
                >
                  {{ t('dedicatedServer.subdomainSave') }}
                </v-btn>
                <v-btn
                  size="small"
                  variant="text"
                  :disabled="savingSubdomain"
                  @click="cancelEditSubdomain"
                >
                  {{ t('dedicatedServer.subdomainCancel') }}
                </v-btn>
              </div>
              <div v-else class="mt-2 flex flex-wrap items-center gap-2.5">
                <AppCopyChip
                  v-if="primaryAddress(activeService)"
                  :value="primaryAddress(activeService)"
                  large
                  label
                />
                <span v-else class="text-xs opacity-60">
                  {{ t('dedicatedServer.addressPendingHint') }}
                </span>
                <div
                  v-if="activeService.activeAllocation?.ip"
                  class="flex items-center gap-1.5 text-xs opacity-75"
                >
                  <span class="opacity-70">{{ t('dedicatedServer.directIpShort') }}</span>
                  <AppCopyChip :value="rawIpAddress(activeService)" label />
                </div>
              </div>
            </div>

            <div v-if="activeService.modpack" class="mt-2.5 flex flex-wrap gap-1.5">
              <v-chip size="x-small" color="primary" variant="tonal">
                MC {{ activeService.modpack.minecraftVersion }} · {{ activeService.modpack.loader.kind }}
                {{ activeService.modpack.loader.version ?? '' }}
              </v-chip>
              <v-chip
                v-if="activeService.modpack.remoteMods.length"
                size="x-small"
                variant="tonal"
              >
                {{ t('dedicatedServer.remoteModsCount', { count: activeService.modpack.remoteMods.length }) }}
              </v-chip>
              <v-chip
                v-if="activeService.modpack.bundleSizeBytes"
                size="x-small"
                variant="tonal"
              >
                {{ t('dedicatedServer.bundleSize', { size: formatBytes(activeService.modpack.bundleSizeBytes) }) }}
              </v-chip>
            </div>

            <div class="mt-3 flex flex-wrap gap-2 text-xs opacity-70">
              <span v-if="activeService.canonical">
                {{
                  t('dedicatedServer.lastSaved', {
                    size: formatBytes(activeService.canonical.sizeBytes),
                    time: formatDateTime(activeService.canonical.committedAt),
                  })
                }}
              </span>
              <span v-else>{{ t('dedicatedServer.noSnapshotYet') }}</span>
            </div>

            <div v-if="deploySummary" class="mt-2 text-xs text-success">
              {{ deploySummary }}
            </div>
            <v-alert
              v-if="skippedClientModsNotice"
              type="info"
              variant="tonal"
              density="compact"
              closable
              class="mt-2"
              data-testid="together-server-skipped-mods-alert"
              @click:close="skippedClientModsNotice = ''"
            >
              <span class="text-xs">{{ skippedClientModsNotice }}</span>
            </v-alert>
            <v-alert
              v-if="activeService.activeAllocation?.lastError"
              type="error"
              variant="tonal"
              density="compact"
              class="mt-2"
              data-testid="together-server-error-alert"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs">{{ activeService.activeAllocation.lastError }}</span>
                <v-btn
                  size="x-small"
                  variant="text"
                  color="error"
                  prepend-icon="terminal"
                  @click="consoleDialogOpen = true"
                >
                  {{ t('dedicatedServer.inspectLogs') }}
                </v-btn>
              </div>
            </v-alert>
          </div>

          <div class="flex shrink-0 flex-wrap items-center gap-2">
            <v-btn
              v-if="hasConsole(activeService)"
              variant="tonal"
              prepend-icon="terminal"
              data-testid="together-server-console-btn"
              @click="consoleDialogOpen = true"
            >
              <span>{{ t('dedicatedServer.console') }}</span>
              <v-chip
                v-if="activeService.activeAllocation?.onlinePlayers !== undefined"
                size="x-small"
                color="success"
                variant="flat"
                class="ml-1.5"
              >
                {{ t('dedicatedServer.onlineCount', { count: activeService.activeAllocation.onlinePlayers }) }}
              </v-chip>
            </v-btn>
            <v-btn
              v-if="canStart(activeService)"
              variant="tonal"
              color="primary"
              prepend-icon="cloud_upload"
              :loading="deploying"
              :disabled="busy"
              data-testid="together-server-deploy-btn"
              @click="deployCurrentInstance"
            >
              {{ t('dedicatedServer.syncModpack') }}
            </v-btn>
            <v-btn
              v-if="canStart(activeService)"
              color="primary"
              prepend-icon="play_arrow"
              :loading="busy"
              :disabled="deploying"
              data-testid="together-server-start-btn"
              @click="startActiveServer"
            >
              {{ t('dedicatedServer.start') }}
            </v-btn>
            <v-btn
              v-if="canStop(activeService)"
              color="warning"
              variant="tonal"
              prepend-icon="stop"
              :loading="busy"
              data-testid="together-server-stop-btn"
              @click="stopActiveServer"
            >
              {{ t('dedicatedServer.stop') }}
            </v-btn>
          </div>
        </div>
      </v-card>
    </div>

    <MultiplayerDedicatedConsoleDialog
      v-model="consoleDialogOpen"
      :service="activeService"
    />
  </div>
</template>

<script setup lang="ts">
import AppCopyChip from '@/components/AppCopyChip.vue'
import { useService } from '@/composables'
import { useDedicatedServerBindings } from '@/composables/dedicatedServerBindings'
import { kInstance } from '@/composables/instance'
import { kInstanceServerLaunch } from '@/composables/instanceServerLaunch'
import { kSurfaceTokens } from '@/composables/surfaceTokens'
import { kUserContext } from '@/composables/user'
import {
  advanceDedicatedServerStep,
  formatDedicatedMoney,
  formatDedicatedServerAddress,
  isDedicatedServerTransitional,
  suggestDefaultSubdomain,
} from '@/util/dedicatedRental'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { useIntervalFn } from '@vueuse/core'
import {
  DedicatedRentalServiceKey,
  type DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'
import MultiplayerDedicatedConsoleDialog from './MultiplayerDedicatedConsoleDialog.vue'

const { t, locale } = useI18n()
const router = useRouter()
const tokens = injection(kSurfaceTokens)
const { path } = injection(kInstance)
const serverLaunch = injection(kInstanceServerLaunch)
const { gameProfile, userProfile } = injection(kUserContext)
const dedicatedService = useService(DedicatedRentalServiceKey)
const { bind, getBoundServiceId } = useDedicatedServerBindings()

const loading = ref(false)
const requiresSignIn = ref(false)
const errorMessage = ref<string>()
const services = ref<DedicatedRentalServiceRecord[]>([])
const dnsBaseDomain = ref('play.xmcl.app')
const busy = ref(false)
const deploying = ref(false)
const deploySummary = ref('')
const skippedClientModsNotice = ref('')
const consoleDialogOpen = ref(false)
const editingSubdomain = ref(false)
const editingSubdomainValue = ref('')
const savingSubdomain = ref(false)
const bootstrappedAllocations = new Set<string>()
let polling = false

const defaultSubdomain = computed(() =>
  suggestDefaultSubdomain(
    gameProfile.value?.name || userProfile.value?.username,
    gameProfile.value?.id || userProfile.value?.id,
  ),
)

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

const selectedServiceId = computed<string | undefined>({
  get: () => {
    const bound = getBoundServiceId(path.value)
    if (bound && services.value.some((s) => s.serviceId === bound)) {
      return bound
    }
    if (services.value.length === 1) {
      return services.value[0].serviceId
    }
    return undefined
  },
  set: (serviceId) => {
    if (serviceId) {
      bind(serviceId, path.value)
    }
  },
})

const activeService = computed(() =>
  services.value.find((s) => s.serviceId === selectedServiceId.value),
)

const serviceItems = computed(() =>
  services.value.map((s) => ({
    serviceId: s.serviceId,
    title: `${s.name} (${s.offer.vcpu} vCPU / ${s.offer.memoryGiB} GiB · ${stageLabel(s)})`,
  })),
)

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

// Auto-bind if user has exactly 1 server and this instance is not yet bound
watch(
  [services, path],
  ([nextServices, instancePath]) => {
    if (
      nextServices.length === 1 &&
      instancePath &&
      !getBoundServiceId(instancePath)
    ) {
      bind(nextServices[0].serviceId, instancePath)
    }
  },
  { immediate: true },
)

// Sync header Start/Stop button in BaseSettingExtension.vue
watch(
  [activeService, busy, deploying],
  ([service, isBusy, isDeploying]) => {
    const running = service ? canStop(service) : false
    const transitional = service ? isTransitional(service) : false
    serverLaunch.running.value = running
    serverLaunch.loading.value = isBusy || transitional
    serverLaunch.canLaunch.value =
      !!service && !isBusy && !isDeploying && (canStart(service) || canStop(service))
  },
  { immediate: true },
)

onMounted(() => {
  serverLaunch.active.value = true
  serverLaunch.setHandlers({
    launch: startActiveServer,
    kill: stopActiveServer,
  })
  void refresh()
})

onBeforeUnmount(() => {
  pause()
  serverLaunch.active.value = false
  serverLaunch.setHandlers({})
})

function createIdempotencyKey(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function goToTogetherServers() {
  router.push({ path: '/multiplayer', hash: '#dedicated-servers' })
}

async function refresh() {
  loading.value = true
  errorMessage.value = undefined
  requiresSignIn.value = false
  try {
    const [nextServices, catalog] = await Promise.all([
      dedicatedService.listDedicatedRentalServices(),
      dedicatedService.getDedicatedRentalCatalog().catch(() => undefined),
    ])
    services.value = nextServices
    if (catalog?.dnsBaseDomain) {
      dnsBaseDomain.value = catalog.dnsBaseDomain
    }
  } catch (err) {
    const msg = getErrorMessage(err)
    if (msg.includes('xmcl_account_session_missing') || msg.includes('Sign in')) {
      requiresSignIn.value = true
    } else if (msg.includes('not_found') || msg.includes('404')) {
      services.value = []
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
    services.value = await dedicatedService.listDedicatedRentalServices()
  } finally {
    polling = false
  }
}

async function deployCurrentInstance() {
  const service = activeService.value
  if (!service) return
  deploying.value = true
  errorMessage.value = undefined
  deploySummary.value = ''
  skippedClientModsNotice.value = ''
  try {
    bind(service.serviceId, path.value)
    const res = await dedicatedService.deployInstanceToDedicatedRental({
      serviceId: service.serviceId,
      instancePath: path.value,
    })
    deploySummary.value = t('dedicatedServer.syncDone', {
      remote: res.remoteModCount,
      bundled: res.bundledModCount + res.bundledConfigCount,
      size: formatBytes(res.bundleSizeBytes),
    })
    if (res.skippedClientOnlyMods?.length) {
      const preview = res.skippedClientOnlyMods.slice(0, 5).join(', ')
      const suffix = res.skippedClientOnlyMods.length > 5 ? '…' : ''
      skippedClientModsNotice.value = t('dedicatedServer.skippedClientMods', {
        count: res.skippedClientOnlyMods.length,
        mods: `${preview}${suffix}`,
      })
    }
    await refresh()
  } catch (err) {
    errorMessage.value = getErrorMessage(err) || t('dedicatedServer.syncError')
  } finally {
    deploying.value = false
  }
}

async function startActiveServer() {
  const service = activeService.value
  if (!service || !canStart(service)) return
  busy.value = true
  errorMessage.value = undefined
  try {
    bind(service.serviceId, path.value)
    await dedicatedService.startDedicatedRentalService(
      service.serviceId,
      createIdempotencyKey('start'),
    )
    await refresh()
  } catch (err) {
    errorMessage.value = getErrorMessage(err) || t('dedicatedServer.startError')
  } finally {
    busy.value = false
  }
}

async function stopActiveServer() {
  const service = activeService.value
  if (!service || !canStop(service)) return
  busy.value = true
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
    busy.value = false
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

function isTransitional(service: DedicatedRentalServiceRecord) {
  return isDedicatedServerTransitional(service.activeAllocation?.stage)
}

function startEditSubdomain(service: DedicatedRentalServiceRecord) {
  editingSubdomain.value = true
  editingSubdomainValue.value = service.subdomain || defaultSubdomain.value
  errorMessage.value = undefined
}

function cancelEditSubdomain() {
  editingSubdomain.value = false
  editingSubdomainValue.value = ''
}

async function saveSubdomain(service: DedicatedRentalServiceRecord) {
  const nextSubdomain = editingSubdomainValue.value.trim()
  if (!nextSubdomain) return
  savingSubdomain.value = true
  errorMessage.value = undefined
  try {
    const updated = await dedicatedService.updateDedicatedRentalSubdomain(
      service.serviceId,
      nextSubdomain,
    )
    const idx = services.value.findIndex((s) => s.serviceId === service.serviceId)
    if (idx >= 0) {
      services.value[idx] = { ...services.value[idx], ...updated }
    }
    editingSubdomain.value = false
  } catch (err) {
    errorMessage.value = formatSubdomainError(err, 'dedicatedServer.subdomainUpdateError')
  } finally {
    savingSubdomain.value = false
  }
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
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`
}

function formatDateTime(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(locale.value)
}
</script>

<style scoped>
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
</style>
