<template>
  <div data-testid="multiplayer-shared-profiles" class="grid w-full gap-4">
    <div class="flex items-start justify-between gap-4">
      <div>
        <div class="flex items-center gap-2">
          <v-icon color="primary">folder_shared</v-icon>
          <h2 class="text-xl font-semibold">{{ t('shareProfile.togetherTabTitle') }}</h2>
          <v-chip size="small" variant="tonal" color="primary">
            {{ profiles.length }} / {{ limit }}
          </v-chip>
        </div>
        <p class="mt-1 text-sm opacity-70">{{ t('shareProfile.togetherTabDescription') }}</p>
      </div>
      <v-btn
        data-testid="multiplayer-shared-profiles-refresh"
        icon="refresh"
        variant="text"
        :aria-label="t('shared.refresh')"
        :loading="loading"
        @click="refresh"
      />
    </div>

    <v-alert v-if="error" type="error" variant="tonal" density="comfortable" class="rounded-xl">
      {{ error }}
    </v-alert>

    <div
      v-if="loading && profiles.length === 0"
      class="flex items-center justify-center py-12 opacity-75 gap-3"
    >
      <v-progress-circular indeterminate size="24" width="2" color="primary" />
      <span class="text-sm">{{ t('shared.loading') }}</span>
    </div>

    <div
      v-else-if="profiles.length === 0"
      data-testid="multiplayer-shared-profiles-empty"
      class="flex flex-col items-center justify-center gap-2 py-12 text-center opacity-70"
    >
      <v-icon size="44">link_off</v-icon>
      <div class="text-base font-medium">{{ t('shareProfile.noSharedLinksTitle') }}</div>
      <div class="text-xs max-w-md">{{ t('shareProfile.noSharedLinksHint') }}</div>
    </div>

    <div v-else class="flex flex-col gap-3">
      <v-card
        v-for="item in profiles"
        :key="item.id"
        :data-testid="`shared-profile-item-${item.id}`"
        class="surface-card-subsection theme-card pa-4"
        :elevation="tokens.cardSubsectionElevation.value"
      >
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-base font-semibold truncate">{{ item.name }}</span>
              <v-chip size="x-small" variant="tonal" color="primary">
                {{ t('shareProfile.revisionLabel', { revision: item.revision }) }}
              </v-chip>
              <v-chip v-if="item.runtime.minecraft" size="x-small" variant="tonal">
                Minecraft {{ item.runtime.minecraft }}
              </v-chip>
              <v-chip v-if="getLoaderLabel(item)" size="x-small" variant="tonal">
                {{ getLoaderLabel(item) }}
              </v-chip>
              <v-chip size="x-small" variant="tonal">
                <v-icon start size="13">extension</v-icon>
                {{ t('shareProfile.includedModsCount', { count: item.modCount }) }}
              </v-chip>
            </div>

            <div class="mt-2.5 flex items-center gap-2">
              <v-text-field
                :model-value="item.url"
                readonly
                hide-details
                density="compact"
                variant="outlined"
                class="flex-grow font-mono text-xs"
                @focus="($event.target as HTMLInputElement)?.select()"
              />
              <v-btn
                size="small"
                :color="copiedId === item.id ? 'success' : 'primary'"
                variant="tonal"
                @click="copyUrl(item)"
              >
                <v-icon start size="16">{{
                  copiedId === item.id ? 'check' : 'content_copy'
                }}</v-icon>
                {{ copiedId === item.id ? t('shareProfile.copied') : t('shareProfile.copyLink') }}
              </v-btn>
            </div>

            <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs opacity-65">
              <span>{{
                t('shareProfile.updatedAtLabel', { time: formatTime(item.updatedAt) })
              }}</span>
              <span v-if="getBoundInstanceName(item.id)" class="text-primary font-medium">
                {{ t('shareProfile.linkedInstanceLabel', { name: getBoundInstanceName(item.id) }) }}
              </span>
            </div>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <v-btn
              v-if="currentInstancePath && getBoundInstancePath(item.id) !== currentInstancePath"
              size="small"
              variant="tonal"
              color="primary"
              :loading="updatingId === item.id"
              :disabled="busy"
              @click="overwriteFromCurrentInstance(item)"
            >
              <v-icon start size="16">sync</v-icon>
              {{ t('shareProfile.overwriteWithCurrent', { name: currentInstanceName }) }}
            </v-btn>
            <v-btn
              v-else-if="getBoundInstancePath(item.id)"
              size="small"
              variant="tonal"
              color="primary"
              :loading="updatingId === item.id"
              :disabled="busy"
              @click="updateBoundInstance(item, getBoundInstancePath(item.id)!)"
            >
              <v-icon start size="16">sync</v-icon>
              {{ t('shareProfile.updateLink') }}
            </v-btn>
            <v-btn
              size="small"
              variant="text"
              color="error"
              :loading="deletingId === item.id"
              :disabled="busy && deletingId !== item.id"
              @click="onDelete(item)"
            >
              <v-icon start size="16">delete_outline</v-icon>
              {{
                confirmDeleteId === item.id
                  ? t('shareProfile.confirmStopSharing')
                  : t('shareProfile.stopSharing')
              }}
            </v-btn>
          </div>
        </div>
      </v-card>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import { kInstance } from '@/composables/instance'
import { kInstances } from '@/composables/instances'
import { kSurfaceTokens } from '@/composables/surfaceTokens'
import { injection } from '@/util/inject'
import { SharedProfileServiceKey, type SharedProfileSummary } from '@xmcl/runtime-api'

const { t, locale } = useI18n()
const tokens = injection(kSurfaceTokens)
const { path: currentInstancePath, instance: currentInstance } = injection(kInstance)
const { instances } = injection(kInstances)
const { listSharedProfiles, publishSharedProfile, deleteSharedProfileById } =
  useService(SharedProfileServiceKey)

const profiles = ref<SharedProfileSummary[]>([])
const limit = ref(20)
const loading = ref(false)
const error = ref('')
const copiedId = ref<string | undefined>(undefined)
const updatingId = ref<string | undefined>(undefined)
const deletingId = ref<string | undefined>(undefined)
const confirmDeleteId = ref<string | undefined>(undefined)
let copyTimer: ReturnType<typeof setTimeout> | undefined

const busy = computed(() => loading.value || !!updatingId.value || !!deletingId.value)
const currentInstanceName = computed(() => currentInstance.value?.name || '')

function getBoundInstance(profileId: string) {
  return instances.value.find((inst) => inst.sharedProfile?.id === profileId)
}

function getBoundInstancePath(profileId: string) {
  return getBoundInstance(profileId)?.path
}

function getBoundInstanceName(profileId: string) {
  return getBoundInstance(profileId)?.name || ''
}

function getLoaderLabel(item: SharedProfileSummary) {
  const rt = item.runtime
  if (rt.fabricLoader) return `Fabric ${rt.fabricLoader}`
  if (rt.neoForged) return `NeoForge ${rt.neoForged}`
  if (rt.forge) return `Forge ${rt.forge}`
  if (rt.quiltLoader) return `Quilt ${rt.quiltLoader}`
  return ''
}

function formatTime(iso: string) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

async function refresh() {
  loading.value = true
  error.value = ''
  confirmDeleteId.value = undefined
  try {
    const res = await listSharedProfiles()
    profiles.value = res.profiles
    limit.value = res.limit
  } catch (e: any) {
    error.value = e?.message || t('shareProfile.listFailed')
  } finally {
    loading.value = false
  }
}

function copyUrl(item: SharedProfileSummary) {
  windowController.writeClipboard(item.url)
  copiedId.value = item.id
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copiedId.value = undefined
  }, 3000)
}

async function updateBoundInstance(item: SharedProfileSummary, instancePath: string) {
  updatingId.value = item.id
  error.value = ''
  confirmDeleteId.value = undefined
  try {
    await publishSharedProfile({
      instancePath,
      targetProfileId: item.id,
    })
    await refresh()
  } catch (e: any) {
    error.value = e?.message || t('shareProfile.publishFailed')
  } finally {
    updatingId.value = undefined
  }
}

async function overwriteFromCurrentInstance(item: SharedProfileSummary) {
  if (!currentInstancePath.value) return
  await updateBoundInstance(item, currentInstancePath.value)
}

async function onDelete(item: SharedProfileSummary) {
  if (confirmDeleteId.value !== item.id) {
    confirmDeleteId.value = item.id
    return
  }
  deletingId.value = item.id
  error.value = ''
  try {
    await deleteSharedProfileById(item.id)
    confirmDeleteId.value = undefined
    await refresh()
  } catch (e: any) {
    error.value = e?.message || t('shareProfile.deleteFailed')
  } finally {
    deletingId.value = undefined
  }
}

onMounted(() => {
  void refresh()
})

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
})
</script>
