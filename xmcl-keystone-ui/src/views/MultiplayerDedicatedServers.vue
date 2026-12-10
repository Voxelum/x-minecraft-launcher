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
        variant="outlined"
        class="pa-5"
      >
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-lg font-semibold">{{ service.name }}</h3>
              <v-chip size="small" :color="stageColor(service)" variant="tonal">
                <v-progress-circular
                  v-if="isTransitional(service)"
                  indeterminate
                  size="12"
                  width="2"
                  class="mr-1.5"
                />
                <v-icon v-else start size="small">{{ stageIcon(service) }}</v-icon>
                {{ stageLabel(service) }}
              </v-chip>
              <v-chip size="x-small" variant="outlined">
                {{ t('dedicatedServer.generation', { count: service.generation }) }}
              </v-chip>
            </div>
            <div class="mt-1 text-sm opacity-70">
              {{ service.offer.displayName }} ·
              {{ formatMoney(service.offer.currency, service.offer.hourlyMinor) }}{{ t('dedicatedServer.perHourShort') }} ·
              {{ service.offer.vcpu }} vCPU / {{ service.offer.memoryGiB }} GiB
            </div>
            <div class="mt-2 text-sm opacity-80">
              {{ stageHint(service) }}
            </div>

            <div v-if="service.modpack" class="mt-2 flex flex-wrap gap-1.5">
              <v-chip size="x-small" color="primary" variant="tonal">
                MC {{ service.modpack.minecraftVersion }} · {{ service.modpack.loader.kind }}
                {{ service.modpack.loader.version ?? '' }}
              </v-chip>
              <v-chip
                v-if="service.modpack.remoteMods.length"
                size="x-small"
                variant="outlined"
              >
                {{ t('dedicatedServer.remoteModsCount', { count: service.modpack.remoteMods.length }) }}
              </v-chip>
              <v-chip
                v-if="service.modpack.bundleSizeBytes"
                size="x-small"
                variant="outlined"
              >
                {{ t('dedicatedServer.bundleSize', { size: formatBytes(service.modpack.bundleSizeBytes) }) }}
              </v-chip>
            </div>

            <div class="mt-3 flex flex-wrap items-center gap-2">
              <v-btn
                v-if="boundInstance(service)"
                size="small"
                variant="tonal"
                color="primary"
                prepend-icon="tune"
                data-testid="dedicated-server-open-instance"
                @click="openInstanceServerSettings(boundInstance(service)!.path)"
              >
                {{ t('dedicatedServer.openInstance', { name: boundInstance(service)!.name || boundInstance(service)!.runtime.minecraft }) }}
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
            </div>

            <div class="mt-3">
              <div class="mb-1 flex items-center gap-2 text-xs opacity-60">
                <span>{{ t('dedicatedServer.subdomainLabel') }}</span>
                <v-btn
                  v-if="editingSubdomainServiceId !== service.serviceId"
                  size="x-small"
                  variant="text"
                  prepend-icon="edit"
                  data-testid="dedicated-server-edit-subdomain-btn"
                  @click="startEditSubdomain(service)"
                >
                  {{ t('dedicatedServer.subdomainEdit') }}
                </v-btn>
              </div>
              <div
                v-if="editingSubdomainServiceId === service.serviceId"
                class="flex max-w-md flex-wrap items-center gap-2"
              >
                <v-text-field
                  v-model="editingSubdomainValue"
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
              <div v-else-if="service.hostname" class="flex items-center gap-2">
                <AppCopyChip :value="service.hostname" outlined />
              </div>
            </div>

            <div v-if="serverAddress(service)" class="mt-3">
              <div class="mb-1 text-xs opacity-60">{{ t('dedicatedServer.address') }}</div>
              <AppCopyChip :value="serverAddress(service)" outlined />
              <div
                v-if="service.hostname && service.activeAllocation?.ip"
                class="mt-1 text-xs opacity-60"
              >
                {{ t('dedicatedServer.rawIpLabel', { ip: rawIpAddress(service) }) }}
              </div>
            </div>

            <div class="mt-3 flex flex-wrap gap-2 text-xs opacity-70">
              <span v-if="service.canonical">
                {{
                  t('dedicatedServer.lastSaved', {
                    size: formatBytes(service.canonical.sizeBytes),
                    time: formatDateTime(service.canonical.committedAt),
                  })
                }}
              </span>
              <span v-else>{{ t('dedicatedServer.noSnapshotYet') }}</span>
            </div>
            <div
              v-if="service.activeAllocation?.lastError"
              class="mt-2 text-xs text-error"
            >
              {{ service.activeAllocation.lastError }}
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-2">
            <v-btn
              v-if="canStart(service)"
              color="primary"
              prepend-icon="play_arrow"
              :loading="busyServiceId === service.serviceId"
              @click="start(service)"
            >
              {{ t('dedicatedServer.start') }}
            </v-btn>
            <v-btn
              v-if="canStop(service)"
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
      </v-card>
    </div>

    <div v-if="offers.length" class="grid gap-3">
      <div class="text-xs font-semibold uppercase tracking-wide opacity-60">
        {{ t('dedicatedServer.availableOffers') }}
      </div>
      <div class="grid gap-4 md:grid-cols-3">
        <v-card
          v-for="offer in offers"
          :key="`${offer.offerId}@${offer.version}`"
          variant="tonal"
          class="flex flex-col justify-between pa-5"
        >
          <div>
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-semibold uppercase opacity-70">{{ offer.regionCode }}</span>
              <v-chip size="x-small" variant="outlined">
                {{ offer.vcpu }} vCPU · {{ offer.memoryGiB }} GiB · {{ offer.maxStorageGiB }} GiB
              </v-chip>
            </div>
            <div class="mt-2 text-base font-semibold">{{ offer.displayName }}</div>
            <div class="mt-1 flex items-baseline gap-2">
              <span class="text-2xl font-semibold">
                {{ formatMoney(offer.currency, offer.monthlyBaseMinor) }}
              </span>
              <span class="text-xs opacity-70">{{ t('dedicatedServer.perMonth') }}</span>
            </div>
            <div class="mt-1 text-xs opacity-75">
              {{
                t('dedicatedServer.hourlyRate', {
                  hourly: formatMoney(offer.currency, offer.hourlyMinor),
                  hours: Math.max(1, Math.round(offer.minimumSeconds / 3600)),
                })
              }}
            </div>
          </div>
          <div class="mt-4 flex flex-col gap-2">
            <v-text-field
              v-model="newNames[offer.offerId]"
              density="compact"
              hide-details
              variant="outlined"
              maxlength="48"
              :placeholder="t('dedicatedServer.namePlaceholder')"
              :disabled="creatingOfferId === offer.offerId"
            />
            <v-text-field
              :model-value="newSubdomains[offer.offerId]"
              density="compact"
              hide-details
              variant="outlined"
              maxlength="32"
              :label="t('dedicatedServer.subdomainLabel')"
              :suffix="`.${dnsBaseDomain}`"
              :placeholder="t('dedicatedServer.subdomainPlaceholder')"
              :disabled="creatingOfferId === offer.offerId"
              data-testid="dedicated-offer-subdomain-input"
              @update:model-value="onOfferSubdomainInput(offer.offerId, $event)"
            />
            <v-btn
              color="primary"
              :loading="creatingOfferId === offer.offerId"
              @click="create(offer)"
            >
              {{ t('dedicatedServer.create') }}
            </v-btn>
          </div>
        </v-card>
      </div>
    </div>

    <v-card
      v-else-if="!loading && !errorMessage && !services.length"
      variant="tonal"
      class="pa-4 text-sm opacity-75"
    >
      {{ t('dedicatedServer.unavailable') }}
    </v-card>
  </div>
</template>

<script lang="ts" setup>
import AppCopyChip from '@/components/AppCopyChip.vue'
import { useService } from '@/composables'
import { useDedicatedServerBindings } from '@/composables/dedicatedServerBindings'
import { kInstances } from '@/composables/instances'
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
  type DedicatedRentalOffer,
  type DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'

const emit = defineEmits<{
  (e: 'balance-changed'): void
  (e: 'services-updated', services: DedicatedRentalServiceRecord[]): void
}>()

const { t, locale } = useI18n()
const router = useRouter()
const dedicatedService = useService(DedicatedRentalServiceKey)
const { instances, selectedInstance } = injection(kInstances)
const { gameProfile, userProfile } = injection(kUserContext)
const { getBoundInstance } = useDedicatedServerBindings()

const loading = ref(false)
const errorMessage = ref<string>()
const requiresSignIn = ref(false)
const offers = ref<DedicatedRentalOffer[]>([])
const dnsBaseDomain = ref('play.xmcl.app')
const services = ref<DedicatedRentalServiceRecord[]>([])
const newNames = reactive<Record<string, string>>({})
const newSubdomains = reactive<Record<string, string>>({})
const editedOfferSubdomains = new Set<string>()
const creatingOfferId = ref<string>()
const busyServiceId = ref<string>()
const editingSubdomainServiceId = ref<string>()
const editingSubdomainValue = ref('')
const savingSubdomainServiceId = ref<string>()
const bootstrappedAllocations = new Set<string>()
let polling = false

const defaultSubdomain = computed(() =>
  suggestDefaultSubdomain(
    gameProfile.value?.name || userProfile.value?.username,
    gameProfile.value?.id || userProfile.value?.id,
  ),
)

watch(
  [offers, defaultSubdomain],
  ([nextOffers, suggested]) => {
    for (const offer of nextOffers) {
      if (!editedOfferSubdomains.has(offer.offerId) && !newSubdomains[offer.offerId]) {
        newSubdomains[offer.offerId] = suggested
      }
    }
  },
  { immediate: true },
)

function onOfferSubdomainInput(offerId: string, value: string) {
  editedOfferSubdomains.add(offerId)
  newSubdomains[offerId] = value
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

async function create(offer: DedicatedRentalOffer) {
  creatingOfferId.value = offer.offerId
  errorMessage.value = undefined
  try {
    await dedicatedService.createDedicatedRentalService({
      offerId: offer.offerId,
      offerVersion: offer.version,
      name: newNames[offer.offerId],
      subdomain: newSubdomains[offer.offerId]?.trim() || undefined,
      idempotencyKey: createIdempotencyKey('create'),
    })
    newNames[offer.offerId] = ''
    editedOfferSubdomains.delete(offer.offerId)
    newSubdomains[offer.offerId] = defaultSubdomain.value
    await refresh()
    emit('balance-changed')
  } catch (err) {
    errorMessage.value = formatSubdomainError(err, 'dedicatedServer.createError')
  } finally {
    creatingOfferId.value = undefined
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

function isTransitional(service: DedicatedRentalServiceRecord) {
  return isDedicatedServerTransitional(service.activeAllocation?.stage)
}

function serverAddress(service: DedicatedRentalServiceRecord) {
  if (service.activeAllocation?.stage !== 'ready') return ''
  return formatDedicatedServerAddress(service.activeAllocation, service)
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
