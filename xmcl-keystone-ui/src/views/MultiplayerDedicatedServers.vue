<template>
  <div data-testid="multiplayer-dedicated-servers" class="grid w-full gap-4 px-4 pb-16 pt-2">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div class="flex items-center gap-2">
          <v-icon color="primary">dns</v-icon>
          <h2 class="text-xl font-semibold">{{ t('dedicatedServer.title') }}</h2>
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

    <template v-if="services.length">
      <v-card
        v-for="service in services"
        :key="service.serviceId"
        data-testid="dedicated-server-card"
        variant="outlined"
        class="pa-4"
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

            <div
              v-if="canStart(service) && deployableInstances.length"
              class="mt-3 flex flex-wrap items-center gap-2"
            >
              <v-select
                v-model="selectedInstances[service.serviceId]"
                :items="deployableInstances"
                item-title="title"
                item-value="path"
                density="compact"
                hide-details
                variant="outlined"
                class="max-w-72"
                :placeholder="t('dedicatedServer.selectInstance')"
                :disabled="deployingServiceId === service.serviceId"
              />
              <v-btn
                size="small"
                variant="tonal"
                color="primary"
                prepend-icon="cloud_upload"
                :disabled="!selectedInstances[service.serviceId]"
                :loading="deployingServiceId === service.serviceId"
                @click="deployInstance(service)"
              >
                {{ t('dedicatedServer.syncModpack') }}
              </v-btn>
            </div>
            <div
              v-if="deploySummary[service.serviceId]"
              class="mt-1.5 text-xs text-success"
            >
              {{ deploySummary[service.serviceId] }}
            </div>

            <div v-if="serverAddress(service)" class="mt-3">
              <div class="mb-1 text-xs opacity-60">{{ t('dedicatedServer.address') }}</div>
              <AppCopyChip :value="serverAddress(service)" outlined />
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
    </template>

    <v-card v-if="offers.length" variant="outlined" class="pa-4">
      <div class="text-xs font-semibold uppercase opacity-60">
        {{ t('dedicatedServer.availableOffers') }}
      </div>
      <div class="mt-3 grid gap-3 md:grid-cols-2">
        <v-card
          v-for="offer in offers"
          :key="`${offer.offerId}@${offer.version}`"
          variant="tonal"
          class="pa-4"
        >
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
          <div class="mt-3 flex items-center gap-2">
            <v-text-field
              v-model="newNames[offer.offerId]"
              density="compact"
              hide-details
              variant="outlined"
              maxlength="48"
              :placeholder="t('dedicatedServer.namePlaceholder')"
              :disabled="creatingOfferId === offer.offerId"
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
    </v-card>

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
import { kInstances } from '@/composables/instances'
import {
  advanceDedicatedServerStep,
  formatDedicatedMoney,
  formatDedicatedServerAddress,
  isDedicatedServerTransitional,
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
}>()

const { t, locale } = useI18n()
const dedicatedService = useService(DedicatedRentalServiceKey)
const { instances } = injection(kInstances)

const loading = ref(false)
const errorMessage = ref<string>()
const requiresSignIn = ref(false)
const offers = ref<DedicatedRentalOffer[]>([])
const services = ref<DedicatedRentalServiceRecord[]>([])
const newNames = reactive<Record<string, string>>({})
const selectedInstances = reactive<Record<string, string>>({})
const deploySummary = reactive<Record<string, string>>({})
const creatingOfferId = ref<string>()
const deployingServiceId = ref<string>()
const busyServiceId = ref<string>()
const bootstrappedAllocations = new Set<string>()
let polling = false

const deployableInstances = computed(() =>
  instances.value
    .filter((i) => i.edition !== 'bedrock' && i.runtime?.minecraft)
    .map((i) => {
      const loader = i.runtime.neoForged
        ? `NeoForge ${i.runtime.neoForged}`
        : i.runtime.fabricLoader
          ? `Fabric ${i.runtime.fabricLoader}`
          : i.runtime.forge
            ? `Forge ${i.runtime.forge}`
            : 'Vanilla'
      return {
        path: i.path,
        title: `${i.name || i.runtime.minecraft} (${i.runtime.minecraft} · ${loader})`,
      }
    }),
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
    const [nextOffers, nextServices] = await Promise.all([
      dedicatedService.listDedicatedRentalOffers(),
      dedicatedService.listDedicatedRentalServices(),
    ])
    offers.value = nextOffers
    services.value = nextServices
  } catch (err) {
    const msg = getErrorMessage(err)
    if (msg.includes('xmcl_account_session_missing') || msg.includes('Sign in')) {
      requiresSignIn.value = true
      errorMessage.value = t('dedicatedServer.signInRequired')
    } else if (msg.includes('not_found') || msg.includes('404')) {
      offers.value = []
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
    const prevStages = services.value.map((s) => s.activeAllocation?.stage).join(',')
    const nextServices = await dedicatedService.listDedicatedRentalServices()
    services.value = nextServices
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
      idempotencyKey: createIdempotencyKey('create'),
    })
    newNames[offer.offerId] = ''
    await refresh()
    emit('balance-changed')
  } catch (err) {
    errorMessage.value = getErrorMessage(err) || t('dedicatedServer.createError')
  } finally {
    creatingOfferId.value = undefined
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

async function deployInstance(service: DedicatedRentalServiceRecord) {
  const instancePath = selectedInstances[service.serviceId]
  if (!instancePath) return
  deployingServiceId.value = service.serviceId
  errorMessage.value = undefined
  deploySummary[service.serviceId] = ''
  try {
    const res = await dedicatedService.deployInstanceToDedicatedRental({
      serviceId: service.serviceId,
      instancePath,
    })
    deploySummary[service.serviceId] = t('dedicatedServer.syncDone', {
      remote: res.remoteModCount,
      bundled: res.bundledModCount + res.bundledConfigCount,
      size: formatBytes(res.bundleSizeBytes),
    })
    await refresh()
  } catch (err) {
    errorMessage.value = getErrorMessage(err) || t('dedicatedServer.syncError')
  } finally {
    deployingServiceId.value = undefined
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
