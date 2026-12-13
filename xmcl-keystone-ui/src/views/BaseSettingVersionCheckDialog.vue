<template>
  <v-dialog
    :model-value="modelValue"
    max-width="760"
    scrollable
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="rounded-xl">
      <v-card-title class="flex items-center gap-2 pt-4 px-5">
        <v-icon color="primary">fact_check</v-icon>
        <span>{{ t('versionCompatibility.title') }}</span>
        <v-spacer />
        <v-btn icon variant="text" size="small" @click="close">
          <v-icon>close</v-icon>
        </v-btn>
      </v-card-title>

      <v-divider />

      <v-card-text class="px-5 py-4 space-y-4">
        <!-- Top Controls -->
        <div class="flex flex-wrap items-center gap-3">
          <div class="flex items-center gap-2 text-sm">
            <v-chip size="small" variant="tonal" label>
              {{ currentMinecraft }}
            </v-chip>
            <v-icon size="16" class="opacity-60">arrow_forward</v-icon>
          </div>

          <v-autocomplete
            v-model="targetMinecraft"
            :items="mcVersionItems"
            :label="t('versionCompatibility.targetVersion')"
            density="compact"
            variant="outlined"
            hide-details
            class="max-w-[200px]"
            :disabled="checking"
          />

          <v-checkbox
            v-model="showSnapshots"
            :label="t('minecraftVersion.snapshot')"
            density="compact"
            hide-details
            :disabled="checking"
          />

          <v-spacer />

          <v-btn
            v-if="!checking"
            color="primary"
            variant="flat"
            :disabled="!targetMinecraft"
            prepend-icon="search"
            @click="runCheck"
          >
            {{ t('versionCompatibility.check') }}
          </v-btn>
          <v-btn
            v-else
            color="warning"
            variant="tonal"
            prepend-icon="stop"
            @click="abortCheck"
          >
            {{ t('shared.cancel') }}
          </v-btn>
        </div>

        <div class="flex flex-wrap items-center gap-4 text-xs">
          <v-checkbox
            v-model="includeDisabled"
            :label="t('versionCompatibility.includeDisabled')"
            density="compact"
            hide-details
            :disabled="checking"
          />
          <v-checkbox
            v-model="releaseOnly"
            :label="t('modInstall.releaseOnly')"
            density="compact"
            hide-details
            :disabled="checking"
          />
          <div class="flex items-center gap-1.5 ml-auto opacity-80">
            <span>{{ t('modUpgradePolicy.name') }}:</span>
            <v-btn-toggle
              v-model="upgradePolicy"
              density="compact"
              mandatory
              variant="outlined"
              color="primary"
              :disabled="checking"
            >
              <v-btn value="modrinth" size="x-small" title="Modrinth > CurseForge">MR &gt; CF</v-btn>
              <v-btn value="curseforge" size="x-small" title="CurseForge > Modrinth">CF &gt; MR</v-btn>
              <v-btn value="modrinthOnly" size="x-small" title="Modrinth">MR</v-btn>
              <v-btn value="curseforgeOnly" size="x-small" title="CurseForge">CF</v-btn>
            </v-btn-toggle>
          </div>
        </div>

        <!-- Progress Bar -->
        <div v-if="checking" class="space-y-1">
          <div class="flex items-center justify-between text-xs text-medium-emphasis">
            <span>{{ t('versionCompatibility.checking') }}</span>
            <span>{{ progress.checked }} / {{ progress.total }}</span>
          </div>
          <v-progress-linear
            :model-value="progress.total > 0 ? (progress.checked / progress.total) * 100 : 0"
            :indeterminate="progress.total === 0"
            color="primary"
            rounded
          />
        </div>

        <!-- Loader Availability Banner -->
        <div v-if="checked && loaderStatuses.length > 0" class="flex flex-wrap gap-2">
          <v-chip
            v-for="loader in loaderStatuses"
            :key="loader.key"
            size="small"
            :color="loader.available ? 'success' : 'warning'"
            variant="tonal"
            label
          >
            <v-icon start size="14">
              {{ loader.available ? 'check_circle' : 'warning' }}
            </v-icon>
            {{
              loader.available
                ? t('versionCompatibility.loaderAvailable', {
                    loader: loader.name,
                    version: loader.latestVersion,
                    minecraft: checkedTargetMinecraft,
                  })
                : t('versionCompatibility.loaderUnavailable', {
                    loader: loader.name,
                    minecraft: checkedTargetMinecraft,
                  })
            }}
          </v-chip>
        </div>

        <!-- Tabs -->
        <v-tabs v-model="activeTab" density="compact" color="primary">
          <v-tab value="mods">
            {{ t('mod.name', 2) }}
            <v-chip size="x-small" class="ml-1.5" variant="tonal">
              {{ results.mods.length }}
            </v-chip>
          </v-tab>
          <v-tab value="resourcepacks">
            {{ t('resourcepack.name', 2) }}
            <v-chip size="x-small" class="ml-1.5" variant="tonal">
              {{ results.resourcepacks.length }}
            </v-chip>
          </v-tab>
          <v-tab value="shaderpacks">
            {{ t('shaderPack.name', 2) }}
            <v-chip size="x-small" class="ml-1.5" variant="tonal">
              {{ results.shaderpacks.length }}
            </v-chip>
          </v-tab>
        </v-tabs>

        <!-- Caveat note for resourcepacks / shaderpacks -->
        <v-alert
          v-if="activeTab !== 'mods'"
          type="info"
          variant="tonal"
          density="compact"
          class="text-xs"
        >
          {{ t('versionCompatibility.packCaveat') }}
        </v-alert>

        <!-- Status Filter Chips -->
        <div v-if="checked" class="flex flex-wrap items-center gap-2">
          <v-chip
            size="small"
            :variant="statusFilter === 'all' ? 'flat' : 'tonal'"
            @click="statusFilter = 'all'"
          >
            {{ t('versionCompatibility.status.all') }} ({{ activeItems.length }})
          </v-chip>
          <v-chip
            size="small"
            color="success"
            :variant="statusFilter === 'compatible' ? 'flat' : 'tonal'"
            @click="statusFilter = 'compatible'"
          >
            {{ t('versionCompatibility.status.compatible') }} ({{ statusCounts.compatible }})
          </v-chip>
          <v-chip
            size="small"
            color="info"
            :variant="statusFilter === 'upgradable' ? 'flat' : 'tonal'"
            @click="statusFilter = 'upgradable'"
          >
            {{ t('versionCompatibility.status.upgradable') }} ({{ statusCounts.upgradable }})
          </v-chip>
          <v-chip
            size="small"
            color="error"
            :variant="statusFilter === 'incompatible' ? 'flat' : 'tonal'"
            @click="statusFilter = 'incompatible'"
          >
            {{ t('versionCompatibility.status.incompatible') }} ({{ statusCounts.incompatible }})
          </v-chip>
          <v-chip
            size="small"
            color="grey"
            :variant="statusFilter === 'unknown' ? 'flat' : 'tonal'"
            @click="statusFilter = 'unknown'"
          >
            {{ t('versionCompatibility.status.unknown') }} ({{ statusCounts.unknown }})
          </v-chip>
        </div>

        <!-- Results List -->
        <div v-if="checked" class="max-h-[340px] overflow-y-auto rounded-lg border border-[var(--color-border)]">
          <div
            v-if="filteredItems.length === 0"
            class="py-10 text-center text-sm text-medium-emphasis"
          >
            {{ t('versionCompatibility.empty') }}
          </div>
          <v-list v-else density="compact" lines="two">
            <v-list-item
              v-for="item in filteredItems"
              :key="item.path"
              :title="item.name"
              :subtitle="item.fileName"
            >
              <template #append>
                <div class="flex items-center gap-2">
                  <span
                    v-if="item.status === 'upgradable' && item.targetVersion"
                    class="text-xs text-medium-emphasis"
                  >
                    {{ item.currentVersion ? `${item.currentVersion} → ` : '' }}{{ item.targetVersion }}
                  </span>
                  <v-chip
                    size="x-small"
                    :color="statusColor(item.status)"
                    variant="tonal"
                    label
                  >
                    {{ t(`versionCompatibility.status.${item.status}`) }}
                  </v-chip>
                </div>
              </template>
            </v-list-item>
          </v-list>
        </div>

        <div
          v-else-if="!checking"
          class="py-10 text-center text-sm text-medium-emphasis"
        >
          {{ t('versionCompatibility.hint') }}
        </div>
      </v-card-text>

      <v-divider />

      <v-card-actions class="px-5 py-3">
        <v-spacer />
        <v-btn variant="text" @click="close">
          {{ t('shared.close') }}
        </v-btn>
        <v-btn
          v-if="targetMinecraft && targetMinecraft !== editData.runtime.minecraft"
          color="primary"
          variant="tonal"
          @click="applyTargetVersion"
        >
          {{ t('versionCompatibility.applyVersion') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import { kInstance } from '@/composables/instance'
import { InstanceEditInjectionKey } from '@/composables/instanceEdit'
import { kInstanceModsContext } from '@/composables/instanceMods'
import { kInstanceResourcePacks } from '@/composables/instanceResourcePack'
import { kInstanceShaderPacks } from '@/composables/instanceShaderPack'
import { checkLoaderAvailabilityForMinecraft, type LoaderAvailabilityItem } from '@/composables/modLoaderUpgrade'
import {
  checkCompatibilityForRuntime,
  type CompatibilityCheckItem,
  type CompatibilityContentType,
  type CompatibilityFileInput,
  type CompatibilityPolicy,
  type CompatibilityStatus,
} from '@/composables/modUpgradeCompatibility'
import { useMinecraftVersions } from '@/composables/version'
import { injection } from '@/util/inject'
import { VersionMetadataServiceKey } from '@xmcl/runtime-api'

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
}>()

const { t } = useI18n()
const { instance, path } = injection(kInstance)
const { data: editData } = injection(InstanceEditInjectionKey)
const { versions: minecraftVersions } = useMinecraftVersions()
const versionMetadataService = useService(VersionMetadataServiceKey)

const modsContext = inject(kInstanceModsContext, undefined)
const resourcePacksContext = inject(kInstanceResourcePacks, undefined)
const shaderPacksContext = inject(kInstanceShaderPacks, undefined)

const currentMinecraft = computed(() => instance.value.runtime.minecraft)
const targetMinecraft = ref('')
const checkedTargetMinecraft = ref('')
const showSnapshots = ref(false)
const includeDisabled = ref(false)
const releaseOnly = ref(true)
const upgradePolicy = ref<CompatibilityPolicy>('modrinth')
const activeTab = ref<CompatibilityContentType>('mods')
const statusFilter = ref<'all' | CompatibilityStatus>('all')

const checking = ref(false)
const checked = ref(false)
const progress = ref({ checked: 0, total: 0 })
const loaderStatuses = shallowRef<LoaderAvailabilityItem[]>([])
const results = shallowRef<Record<CompatibilityContentType, CompatibilityCheckItem[]>>({
  mods: [],
  resourcepacks: [],
  shaderpacks: [],
})

let abortController: AbortController | undefined

const mcVersionItems = computed(() => {
  const list = minecraftVersions.value ?? []
  return list
    .filter(v => showSnapshots.value || v.type === 'release')
    .map(v => v.id)
})

watch(() => props.modelValue, (open) => {
  if (open) {
    // Smart prefill: if user already picked a new version in BaseSettingVersions, use it
    if (editData.runtime.minecraft && editData.runtime.minecraft !== instance.value.runtime.minecraft) {
      targetMinecraft.value = editData.runtime.minecraft
    } else if (!targetMinecraft.value) {
      targetMinecraft.value = instance.value.runtime.minecraft
    }
    // Load stored mod upgrade preferences for this instance if available
    try {
      const savedPolicy = localStorage.getItem(`modsUpgradePolicy:${path.value}`) as CompatibilityPolicy | null
      if (savedPolicy) upgradePolicy.value = savedPolicy
      const savedReleaseOnly = localStorage.getItem(`modsUpgradeIgnoreAlphaBeta:${path.value}`)
      if (savedReleaseOnly !== null) releaseOnly.value = savedReleaseOnly === 'true'
    } catch {
      // ignore storage errors
    }
  } else {
    abortCheck()
  }
})

onBeforeUnmount(() => {
  abortCheck()
})

function abortCheck() {
  if (abortController) {
    abortController.abort()
    abortController = undefined
  }
  checking.value = false
}

function close() {
  abortCheck()
  emit('update:modelValue', false)
}

function applyTargetVersion() {
  if (targetMinecraft.value) {
    editData.runtime.minecraft = targetMinecraft.value
  }
  close()
}

function toModInputs(): CompatibilityFileInput[] {
  return (modsContext?.mods.value ?? []).map(m => ({
    path: m.path,
    fileName: m.fileName,
    name: m.name || m.fileName,
    hash: m.hash,
    enabled: m.enabled,
    version: m.version,
    modrinth: m.modrinth,
    curseforge: m.curseforge,
  }))
}

function toResourcePackInputs(): CompatibilityFileInput[] {
  return (resourcePacksContext?.files.value ?? []).map(f => ({
    path: f.path,
    fileName: f.fileName,
    name: f.name || f.fileName,
    hash: f.hash,
    enabled: f.enabled,
    modrinth: f.modrinth,
    curseforge: f.curseforge,
  }))
}

function toShaderPackInputs(): CompatibilityFileInput[] {
  return (shaderPacksContext?.shaderPacks.value ?? []).map(f => ({
    path: f.path,
    fileName: f.fileName,
    name: f.fileName,
    hash: f.hash,
    enabled: f.enabled,
    modrinth: f.modrinth,
    curseforge: f.curseforge,
  }))
}

async function runCheck() {
  if (!targetMinecraft.value) return
  abortCheck()

  const controller = new AbortController()
  abortController = controller
  checking.value = true
  checked.value = false
  statusFilter.value = 'all'

  const targetRuntime = {
    ...instance.value.runtime,
    minecraft: targetMinecraft.value,
  }

  const modInputs = toModInputs()
  const rpInputs = toResourcePackInputs()
  const spInputs = toShaderPackInputs()
  const totalCount =
    (includeDisabled.value ? modInputs.length : modInputs.filter(f => f.enabled !== false && !f.path.endsWith('.disabled')).length) +
    (includeDisabled.value ? rpInputs.length : rpInputs.filter(f => f.enabled !== false && !f.path.endsWith('.disabled')).length) +
    (includeDisabled.value ? spInputs.length : spInputs.filter(f => f.enabled !== false && !f.path.endsWith('.disabled')).length)

  const tabChecked = { mods: 0, resourcepacks: 0, shaderpacks: 0 }
  const updateProgress = () => {
    progress.value = {
      checked: tabChecked.mods + tabChecked.resourcepacks + tabChecked.shaderpacks,
      total: totalCount,
    }
  }
  updateProgress()

  try {
    const [loaders, modsRes, rpRes, spRes] = await Promise.all([
      checkLoaderAvailabilityForMinecraft(
        instance.value.runtime,
        targetMinecraft.value,
        releaseOnly.value,
        versionMetadataService,
      ),
      checkCompatibilityForRuntime({
        files: modInputs,
        targetRuntime,
        contentType: 'mods',
        policy: upgradePolicy.value,
        releaseOnly: releaseOnly.value,
        includeDisabled: includeDisabled.value,
        signal: controller.signal,
        onProgress: (p) => { tabChecked.mods = p.checked; updateProgress() },
      }),
      checkCompatibilityForRuntime({
        files: rpInputs,
        targetRuntime,
        contentType: 'resourcepacks',
        policy: upgradePolicy.value,
        releaseOnly: releaseOnly.value,
        includeDisabled: includeDisabled.value,
        signal: controller.signal,
        onProgress: (p) => { tabChecked.resourcepacks = p.checked; updateProgress() },
      }),
      checkCompatibilityForRuntime({
        files: spInputs,
        targetRuntime,
        contentType: 'shaderpacks',
        policy: upgradePolicy.value,
        releaseOnly: releaseOnly.value,
        includeDisabled: includeDisabled.value,
        signal: controller.signal,
        onProgress: (p) => { tabChecked.shaderpacks = p.checked; updateProgress() },
      }),
    ])

    if (controller.signal.aborted) return
    loaderStatuses.value = loaders
    results.value = {
      mods: modsRes,
      resourcepacks: rpRes,
      shaderpacks: spRes,
    }
    checkedTargetMinecraft.value = targetMinecraft.value
    checked.value = true
  } catch (e) {
    if ((e as Error)?.name !== 'AbortError') {
      console.warn('Compatibility check failed:', e)
    }
  } finally {
    if (abortController === controller) {
      abortController = undefined
      checking.value = false
    }
  }
}

const activeItems = computed(() => results.value[activeTab.value] ?? [])

const statusCounts = computed(() => {
  const counts = { compatible: 0, upgradable: 0, incompatible: 0, unknown: 0 }
  for (const item of activeItems.value) {
    counts[item.status]++
  }
  return counts
})

const filteredItems = computed(() => {
  if (statusFilter.value === 'all') return activeItems.value
  return activeItems.value.filter(i => i.status === statusFilter.value)
})

function statusColor(status: CompatibilityStatus) {
  switch (status) {
    case 'compatible': return 'success'
    case 'upgradable': return 'info'
    case 'incompatible': return 'error'
    case 'unknown': return 'grey'
  }
}
</script>
