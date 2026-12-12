<template>
  <div class="flex-1 flex flex-col overflow-hidden px-2 pt-4">
    <!-- Top Filter Bar -->
    <div class="flex flex-wrap items-center justify-between gap-4 px-4 pb-4">
      <!-- Search Input -->
      <div class="w-full sm:w-100">
        <v-text-field
          v-model="query"
          prepend-inner-icon="search"
          :append-inner-icon="gamepadActive ? 'keyboard' : undefined"
          :placeholder="t('store.searchHint')"
          variant="outlined"
          density="compact"
          rounded="lg"
          clearable
          hide-details
          data-gamepad-focusable
          class="rounded-xl"
          :style="{
            backgroundColor: cardColor,
            backdropFilter: `blur(${blurCard}px)`,
          }"
          @click:append-inner="openVirtualKeyboard()"
          @click:clear="onClearSearch"
          @keydown.enter="doSearch"
        />
      </div>

      <!-- Project Type Tabs -->
      <div class="bp-nav flex-wrap" role="tablist">
        <button
          v-for="cat in projectTypes"
          :key="cat.id"
          type="button"
          class="bp-nav-item !px-4 !py-1.5 !text-sm"
          :class="{ active: selectedType === cat.id }"
          role="tab"
          :aria-selected="selectedType === cat.id"
          data-gamepad-focusable
          @click="selectType(cat.id)"
        >
          <v-icon size="16">{{ cat.icon }}</v-icon>
          <span>{{ cat.label }}</span>
        </button>
      </div>

      <!-- Filter & Sort Options -->
      <div class="flex items-center gap-3 flex-wrap">
        <button
          v-if="selectedType !== 'modpack' && runtime.minecraft"
          type="button"
          class="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-transparent border transition-all text-xs font-bold cursor-pointer select-none"
          :class="
            filterCompatible
              ? 'text-primary shadow-[0_0_12px_rgba(var(--v-theme-primary),0.3)]'
              : 'text-white/50 hover:bg-white/10 hover:text-white'
          "
          :style="{
            backgroundColor: cardColor,
            backdropFilter: `blur(${blurCard}px)`,
          }"
          data-gamepad-focusable
          @click="((filterCompatible = !filterCompatible), doSearch())"
        >
          <v-icon size="15" :color="filterCompatible ? 'primary' : 'white/40'">
            {{ filterCompatible ? 'check_circle' : 'radio_button_unchecked' }}
          </v-icon>
          <span>{{
            filterCompatible
              ? t('bigPicture.filterCompatibleOnly', { version: runtime.minecraft })
              : t('bigPicture.showAllVersions')
          }}</span>
        </button>

        <div class="w-52">
          <v-select
            v-model="sortIndex"
            :items="sortOptions"
            item-title="label"
            item-value="value"
            variant="outlined"
            density="compact"
            rounded="lg"
            hide-details
            class="bp-sort-select text-sm"
            data-gamepad-focusable
            @update:model-value="doSearch"
          />
        </div>
      </div>
    </div>

    <!-- Projects Grid -->
    <div class="flex-1 overflow-y-auto custom-scrollbar pb-6">
      <!-- Loading Skeleton State -->
      <div v-if="loading" class="flex flex-col gap-6 p-4 pt-5 pb-8">
        <div class="flex items-center justify-center gap-3 py-4">
          <v-progress-circular indeterminate size="28" width="3" color="primary" />
          <span class="text-white/70 font-bold text-base tracking-wide">{{
            t('task.running')
          }}</span>
        </div>
        <div
          class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5"
        >
          <div
            v-for="n in 10"
            :key="n"
            class="bp-card !w-full !h-auto !min-h-[220px] p-4 flex flex-col justify-between animate-pulse pointer-events-none"
          >
            <div>
              <div class="flex items-center gap-3 mb-3">
                <div class="w-12 h-12 rounded-xl bg-white/10 flex-shrink-0" />
                <div class="flex-1 flex flex-col gap-2 min-w-0">
                  <div class="h-4 bg-white/15 rounded w-3/4" />
                  <div class="h-3 bg-white/10 rounded w-1/2" />
                </div>
              </div>
              <div class="space-y-2 mb-3">
                <div class="h-3 bg-white/10 rounded w-full" />
                <div class="h-3 bg-white/10 rounded w-5/6" />
                <div class="h-3 bg-white/5 rounded w-2/3" />
              </div>
            </div>
            <div class="flex items-center justify-between pt-2 border-t border-[var(--color-border)]">
              <div class="h-3 bg-white/10 rounded w-16" />
              <div class="h-4 bg-white/10 rounded-full w-14" />
            </div>
          </div>
        </div>
      </div>

      <div
        v-else-if="projects.length === 0"
        class="flex flex-col items-center justify-center py-24 text-center text-white/50"
      >
        <v-icon size="64" class="mb-4">search_off</v-icon>
        <h3 class="text-xl font-bold mb-1">{{ t('bigPicture.marketEmpty') }}</h3>
        <p class="text-sm text-white/40">{{ t('store.emptyHint') }}</p>
      </div>

      <div
        v-else
        class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5 p-4 pt-5 pb-8"
      >
        <div
          v-for="proj in projects"
          :key="proj.project_id"
          class="bp-card !w-full !h-auto !min-h-[220px] p-4 flex flex-col justify-between"
          tabindex="0"
          role="button"
          data-gamepad-focusable
          @click="openProject(proj)"
          @keydown.enter.prevent="openProject(proj)"
        >
          <div>
            <div class="flex items-center gap-3 mb-3">
              <img
                :src="proj.icon_url || ''"
                class="w-12 h-12 rounded-xl object-contain bg-black/40 flex-shrink-0"
                alt=""
                loading="lazy"
              />
              <div class="min-w-0 flex-1">
                <div class="font-bold text-base text-white truncate" :title="proj.title">
                  {{ proj.title }}
                </div>
                <div class="text-xs text-white/50 truncate">
                  {{ t('bigPicture.byAuthor', { author: proj.author }) }}
                </div>
              </div>
            </div>

            <p class="text-xs text-white/70 line-clamp-3 mb-3 leading-relaxed">
              {{ proj.description }}
            </p>
          </div>

          <div
            class="flex items-center justify-between pt-2 border-t border-[var(--color-border)] text-xs text-white/60"
          >
            <span class="flex items-center gap-1">
              <v-icon size="14">download</v-icon>
              {{ getExpectedCount(proj.downloads) }}
            </span>
            <span class="bp-tag !text-[10px] !py-0.5 !px-2 font-bold tracking-wider">
              {{ getProjectTag(proj) }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Project Detail & Install Modal -->
    <v-dialog v-model="detailModal" max-width="700" content-class="elevation-0">
      <div v-if="selectedProject" class="bp-subpage-card !m-0 !p-6 flex flex-col max-h-[85vh] overflow-hidden">
        <!-- Header -->
        <div class="flex items-start justify-between pb-2 border-b border-[var(--color-border)] shrink-0">
          <div class="flex items-center gap-4 min-w-0">
            <img
              :src="selectedProject.icon_url || ''"
              class="w-16 h-16 rounded-2xl object-contain bg-black/40 border border-[var(--color-border)] shadow-lg shrink-0"
              alt=""
            />
            <div class="min-w-0">
              <h2 class="text-2xl font-bold truncate">{{ selectedProject.title }}</h2>
              <div class="text-sm text-white/60">
                {{ t('bigPicture.byAuthor', { author: selectedProject.author }) }} ·
                {{ t('bigPicture.downloadsCount', { count: getExpectedCount(selectedProject.downloads) }) }}
              </div>
            </div>
          </div>
          <v-btn
            icon="close"
            variant="text"
            size="small"
            :aria-label="t('shared.close')"
            data-gamepad-focusable
            @click="detailModal = false"
          />
        </div>

        <!-- Scrollable Body (keeps Install button reachable at 800x400) -->
        <div class="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col">
          <!-- Description -->
          <div class="py-3 text-sm text-white/80 leading-relaxed">
            {{ selectedProject.description }}
          </div>

          <!-- Version & Instance Selection Controls -->
          <div class="py-3 border-t border-[var(--color-border)] flex flex-col gap-4">
            <!-- Target Java Instance (for non-modpack) -->
            <div
              v-if="!isModpack(selectedProject)"
              class="flex flex-col gap-1.5"
            >
              <div class="text-xs font-bold uppercase tracking-wider text-white/50">
                {{ t('bigPicture.targetInstance') }}
              </div>
              <div
                v-if="javaInstances.length === 0"
                class="py-3 px-4 rounded-xl bg-warning/10 text-warning text-xs flex items-center gap-2"
              >
                <v-icon size="16">warning</v-icon>
                <span>{{ t('bigPicture.noJavaInstanceSelected') }}</span>
              </div>
              <v-select
                v-else
                v-model="targetInstancePath"
                :items="javaInstances"
                :menu-props="{ contentClass: 'v-select__content dialog-themed-menu bp-themed-menu' }"
                item-title="name"
                item-value="path"
                density="compact"
                variant="outlined"
                rounded="xl"
                hide-details
                data-gamepad-focusable
              >
                <template #selection="{ item }">
                  <div class="flex items-center gap-2">
                    <v-icon size="16" color="primary">sports_esports</v-icon>
                    <span class="font-bold text-white">{{
                      (item as any)?.name || (item as any)?.raw?.name
                    }}</span>
                    <span class="text-xs text-white/50"
                      >({{
                        (item as any)?.runtime?.minecraft ||
                        (item as any)?.raw?.runtime?.minecraft ||
                        'MC'
                      }})</span
                    >
                  </div>
                </template>
              </v-select>
            </div>

            <!-- Target World Save (for datapacks) -->
            <div v-if="isDatapackTarget(selectedProject)" class="flex flex-col gap-1.5">
              <div class="text-xs font-bold uppercase tracking-wider text-white/50">
                {{ t('bigPicture.targetWorld') }}
              </div>
              <div
                v-if="loadingTargetSaves"
                class="flex items-center gap-2 py-2.5 px-4 rounded-xl bg-white/5 text-white/60 text-xs"
              >
                <v-progress-circular indeterminate size="14" width="2" color="primary" />
                <span>{{ t('task.running') }}</span>
              </div>
              <div
                v-else-if="targetSaves.length === 0"
                class="py-3 px-4 rounded-xl bg-warning/10 text-warning text-xs flex items-center gap-2"
              >
                <v-icon size="16">warning</v-icon>
                <span>{{ t('bigPicture.noWorldsForDatapack') }}</span>
              </div>
              <v-select
                v-else
                v-model="targetSavePath"
                :items="targetSaves"
                :menu-props="{ contentClass: 'v-select__content dialog-themed-menu bp-themed-menu' }"
                item-title="label"
                item-value="path"
                density="compact"
                variant="outlined"
                rounded="xl"
                hide-details
                data-gamepad-focusable
              />
            </div>

            <!-- Version Selection -->
            <div class="flex flex-col gap-1.5">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="text-xs font-bold uppercase tracking-wider text-white/50">
                  {{ t('version.name', 1) }}
                </div>
                <button
                  v-if="!isModpack(selectedProject) && targetMinecraftVersion"
                  type="button"
                  class="flex items-center gap-1.5 px-3 py-1 rounded-full bg-transparent border transition-all text-xs font-bold cursor-pointer select-none"
                  :class="
                    compatibleOnly
                      ? 'text-primary shadow-[0_0_12px_rgba(var(--v-theme-primary),0.3)]'
                      : 'text-white/50 hover:text-white'
                  "
                  data-gamepad-focusable
                  @click="compatibleOnly = !compatibleOnly"
                >
                  <v-icon size="14" :color="compatibleOnly ? 'primary' : 'white/40'">
                    {{ compatibleOnly ? 'check_circle' : 'radio_button_unchecked' }}
                  </v-icon>
                  <span>{{
                    t('bigPicture.filterCompatibleOnly', { version: targetMinecraftVersion })
                  }}</span>
                </button>
              </div>

              <!-- Loading indicator -->
              <div
                v-if="loadingVersions"
                class="flex items-center gap-2 py-3 px-4 rounded-xl bg-white/5 text-white/60 text-xs"
              >
                <v-progress-circular indeterminate size="16" width="2" color="primary" />
                <span>{{ t('bigPicture.loadingVersions') }}</span>
              </div>

              <!-- Empty indicator (never silently falls back to incompatible versions) -->
              <div
                v-else-if="displayVersions.length === 0"
                class="py-3 px-4 rounded-xl bg-warning/10 text-warning text-xs flex items-center justify-between gap-2 flex-wrap"
              >
                <div class="flex items-center gap-2">
                  <v-icon size="16">warning</v-icon>
                  <span>{{ t('bigPicture.noVersionsFound') }}</span>
                </div>
                <v-btn
                  v-if="compatibleOnly && projectVersions.length > 0"
                  size="x-small"
                  variant="tonal"
                  color="warning"
                  data-gamepad-focusable
                  @click="compatibleOnly = false"
                >
                  {{ t('bigPicture.showAllVersions') }}
                </v-btn>
              </div>

              <!-- Version select dropdown -->
              <v-select
                v-else
                v-model="selectedVersionId"
                :items="versionItems"
                :menu-props="{ contentClass: 'v-select__content dialog-themed-menu bp-themed-menu' }"
                item-title="title"
                item-value="id"
                density="compact"
                variant="outlined"
                rounded="xl"
                hide-details
                data-gamepad-focusable
              >
                <template #selection="{ item }">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="font-bold text-white truncate">
                      {{ getVersionItemDisplay(item).title }}
                    </span>
                    <v-chip
                      v-if="getVersionItemDisplay(item).versionType"
                      size="x-small"
                      label
                      :color="
                        getVersionItemDisplay(item).versionType === 'release' ? 'primary' : 'warning'
                      "
                    >
                      {{ formatVersionType(getVersionItemDisplay(item).versionType) }}
                    </v-chip>
                    <span
                      v-if="getVersionItemDisplay(item).gameVersions"
                      class="text-xs text-white/50 truncate"
                    >
                      ({{ formatVersionGvs(getVersionItemDisplay(item).gameVersions) }})
                    </span>
                  </div>
                </template>
                <template #item="{ item, props: itemProps }">
                  <v-list-item v-bind="itemProps" class="rounded-xl">
                    <template #title>
                      <div class="font-bold text-white text-sm">
                        {{ getVersionItemDisplay(item).title }}
                      </div>
                    </template>
                    <template #subtitle>
                      <div class="flex items-center gap-2 text-xs text-white/60 mt-0.5 flex-wrap">
                        <span
                          v-if="getVersionItemDisplay(item).gameVersions"
                          class="text-primary font-semibold"
                        >
                          {{ formatVersionGvs(getVersionItemDisplay(item).gameVersions) }}
                        </span>
                        <span
                          v-if="
                            getVersionItemDisplay(item).loaders &&
                            getVersionItemDisplay(item).gameVersions
                          "
                          >·</span
                        >
                        <span
                          v-if="getVersionItemDisplay(item).loaders"
                          class="capitalize text-white/70"
                        >
                          {{ getVersionItemDisplay(item).loaders }}
                        </span>
                      </div>
                    </template>
                    <template #append>
                      <v-chip
                        size="x-small"
                        label
                        :color="
                          getVersionItemDisplay(item).versionType === 'release'
                            ? 'primary'
                            : 'warning'
                        "
                        class="font-bold uppercase"
                      >
                        {{ formatVersionType(getVersionItemDisplay(item).versionType) }}
                      </v-chip>
                    </template>
                  </v-list-item>
                </template>
              </v-select>
            </div>
          </div>
        </div>

        <!-- Install Action Box -->
        <div class="pt-4 border-t border-[var(--color-border)] flex items-center justify-between shrink-0">
          <v-spacer />

          <v-btn
            color="primary"
            size="large"
            :loading="installing"
            :disabled="!canInstallSelected"
            class="rounded-xl font-bold text-base px-8"
            prepend-icon="download"
            data-gamepad-focusable
            @click="installProject(selectedProject)"
          >
            {{ t('shared.install') }}
          </v-btn>
        </div>
      </div>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { clientModrinthV2 } from '@/util/clients'
import { kInstance } from '@/composables/instance'
import { kInstances } from '@/composables/instances'
import { useModpackInstaller } from '@/composables/modpackInstaller'
import { useNotifier } from '@/composables/notifier'
import { useService } from '@/composables/service'
import { useBigPicture } from '@/composables/bigPicture'
import { useGamepad } from '@/composables/gamepad'
import { injection } from '@/util/inject'
import { getModrinthModLoaders } from '@/util/modrinth'
import {
  InstanceModsServiceKey,
  InstanceShaderPacksServiceKey,
  InstanceResourcePacksServiceKey,
  InstanceSavesServiceKey,
  MarketType,
  InstallMarketOptionWithInstance,
} from '@xmcl/runtime-api'
import type { SearchResultHit, ProjectVersion } from '@xmcl/modrinth'
import { getExpectedCount } from '@/util/size'
import { kTheme } from '@/composables/theme'

export type BigPictureMarketCategory = 'modpack' | 'mod' | 'resourcepack' | 'shader' | 'datapack'

const VALID_CATEGORIES: BigPictureMarketCategory[] = [
  'modpack',
  'mod',
  'shader',
  'resourcepack',
  'datapack',
]

const { t } = useI18n()
const { notify } = useNotifier()
const { instances } = injection(kInstances)
const { path: currentInstancePath, instance: currentInstance, runtime } = injection(kInstance)
const { installFromMarket: installMod } = useService(InstanceModsServiceKey)
const { installFromMarket: installShader } = useService(InstanceShaderPacksServiceKey)
const { installFromMarket: installResourcePack } = useService(InstanceResourcePacksServiceKey)
const { getInstanceSaves, installDatapackFromMarket } = useService(InstanceSavesServiceKey)
const installModpack = useModpackInstaller()

const { openVirtualKeyboard } = useBigPicture()
const gamepad = useGamepad()
const gamepadActive = gamepad.isActive

const { cardColor, blurCard } = injection(kTheme)

const props = withDefaults(
  defineProps<{
    initialCategory?: BigPictureMarketCategory
  }>(),
  {
    initialCategory: 'modpack',
  },
)

const query = ref<string | null>('')
const loading = ref(false)
const projects = ref<SearchResultHit[]>([])
const filterCompatible = ref(true)

const projectTypes = computed(() => [
  { id: 'modpack' as BigPictureMarketCategory, label: t('modpack.name', 2), icon: 'auto_awesome' },
  { id: 'mod' as BigPictureMarketCategory, label: t('mod.name', 2), icon: 'extension' },
  { id: 'shader' as BigPictureMarketCategory, label: t('shaderPack.name', 2), icon: 'wb_sunny' },
  { id: 'resourcepack' as BigPictureMarketCategory, label: t('resourcepack.name', 2), icon: 'palette' },
  { id: 'datapack' as BigPictureMarketCategory, label: t('bigPicture.datapacks'), icon: 'map' },
])

function normalizeCategory(cat?: string): BigPictureMarketCategory {
  if (cat && VALID_CATEGORIES.includes(cat as BigPictureMarketCategory)) {
    return cat as BigPictureMarketCategory
  }
  return 'modpack'
}

const selectedType = ref<BigPictureMarketCategory>(normalizeCategory(props.initialCategory))

watch(
  () => props.initialCategory,
  (val) => {
    const normalized = normalizeCategory(val)
    if (normalized !== selectedType.value) {
      selectType(normalized)
    }
  },
)

const sortOptions = computed(() => [
  { label: t('bigPicture.sortDownloads'), value: 'downloads' },
  { label: t('bigPicture.sortPopularity'), value: 'follows' },
  { label: t('bigPicture.sortNewest'), value: 'newest' },
  { label: t('bigPicture.sortUpdated'), value: 'updated' },
])
const sortIndex = ref('downloads')

function selectType(type: BigPictureMarketCategory) {
  selectedType.value = type
  projects.value = []
  void doSearch()
}

function onClearSearch() {
  query.value = ''
  void doSearch()
}

let searchSeq = 0
async function doSearch() {
  const seq = ++searchSeq
  const typeSnapshot = selectedType.value
  const querySnapshot = (query.value ?? '').trim()
  const sortSnapshot = sortIndex.value
  const compatibleSnapshot = filterCompatible.value

  loading.value = true
  try {
    const facets: string[][] = [[`project_type:${typeSnapshot}`]]
    if (compatibleSnapshot && typeSnapshot !== 'modpack') {
      const mc = runtime.value?.minecraft
      if (mc) {
        facets.push([`versions:${mc}`])
      }
      if (typeSnapshot === 'mod' && runtime.value) {
        const loaders = getModrinthModLoaders(runtime.value, false)
        if (loaders.length > 0) {
          facets.push(loaders.map((l) => `categories:${l}`))
        }
      }
    }
    const res = await clientModrinthV2.searchProjects({
      query: querySnapshot,
      facets: JSON.stringify(facets),
      index: sortSnapshot as any,
      limit: 25,
    })
    if (seq !== searchSeq) return
    projects.value = res.hits
  } catch (e: any) {
    if (seq !== searchSeq) return
    projects.value = []
    notify({
      level: 'error',
      title: t('bigPicture.searchFailed'),
      body: e?.message || String(e),
    })
  } finally {
    if (seq === searchSeq) {
      loading.value = false
    }
  }
}

onMounted(() => {
  void doSearch()
})

// Details & Installation
const detailModal = ref(false)
const selectedProject = ref<SearchResultHit | null>(null)
const installing = ref(false)
const projectVersions = ref<ProjectVersion[]>([])
const loadingVersions = ref(false)
const selectedVersionId = ref('')
const compatibleOnly = ref(true)
const targetInstancePath = ref('')
const targetSaves = ref<Array<{ path: string; label: string }>>([])
const targetSavePath = ref('')
const loadingTargetSaves = ref(false)

const javaInstances = computed(() => instances.value.filter((i) => i.edition !== 'bedrock'))

const targetInstance = computed(() => {
  return (
    javaInstances.value.find((i) => i.path === targetInstancePath.value) ||
    (currentInstance.value?.edition !== 'bedrock' ? currentInstance.value : undefined) ||
    javaInstances.value[0]
  )
})

const targetMinecraftVersion = computed(() => {
  return targetInstance.value?.runtime?.minecraft || ''
})

const targetLoaders = computed(() => {
  if (!targetInstance.value?.runtime) return []
  return getModrinthModLoaders(targetInstance.value.runtime, false)
})

function isModpack(proj: SearchResultHit) {
  return proj.project_type === 'modpack'
}

function isDatapackTarget(proj: SearchResultHit) {
  return selectedType.value === 'datapack' || proj.project_type === 'datapack'
}

let savesLoadSeq = 0
async function refreshTargetSaves(instancePath: string) {
  const seq = ++savesLoadSeq
  if (!instancePath) {
    targetSaves.value = []
    targetSavePath.value = ''
    return
  }
  loadingTargetSaves.value = true
  try {
    const list = await getInstanceSaves(instancePath)
    if (seq !== savesLoadSeq) return
    targetSaves.value = (list || []).map((s) => ({
      path: s.path,
      label: s.name || s.path,
    }))
    if (!targetSaves.value.some((s) => s.path === targetSavePath.value)) {
      targetSavePath.value = targetSaves.value[0]?.path ?? ''
    }
  } catch {
    if (seq !== savesLoadSeq) return
    targetSaves.value = []
    targetSavePath.value = ''
  } finally {
    if (seq === savesLoadSeq) {
      loadingTargetSaves.value = false
    }
  }
}

watch(
  [targetInstancePath, detailModal, selectedProject],
  ([instPath, open, proj]) => {
    if (open && proj && isDatapackTarget(proj)) {
      void refreshTargetSaves(instPath)
    }
  },
)

const displayVersions = computed(() => {
  if (!compatibleOnly.value || (selectedProject.value && isModpack(selectedProject.value))) {
    return projectVersions.value
  }
  const mc = targetMinecraftVersion.value
  const loaders = targetLoaders.value
  return projectVersions.value.filter((v) => {
    const mcMatch = !mc || v.game_versions?.includes(mc)
    if (!mcMatch) return false
    if (selectedProject.value && isDatapackTarget(selectedProject.value)) {
      return !v.loaders?.length || v.loaders.includes('datapack')
    }
    if (selectedProject.value?.project_type === 'mod' && loaders.length > 0) {
      return v.loaders?.some((l) => loaders.includes(l))
    }
    return true
  })
})

const versionItems = computed(() => {
  return displayVersions.value.map((v) => {
    const title = v.name || v.version_number || v.id
    const gvs = Array.isArray(v.game_versions) ? v.game_versions.join(', ') : ''
    const lds = Array.isArray(v.loaders) ? v.loaders.join(', ') : ''
    return {
      id: v.id,
      title,
      name: v.name,
      versionNumber: v.version_number || '',
      versionType: v.version_type || 'release',
      gameVersions: gvs,
      loaders: lds,
      rawVersion: v,
    }
  })
})

watch(
  versionItems,
  (items) => {
    if (items.length === 0) {
      selectedVersionId.value = ''
    } else if (!selectedVersionId.value || !items.some((it) => it.id === selectedVersionId.value)) {
      selectedVersionId.value = items[0].id
    }
  },
  { immediate: true },
)

const canInstallSelected = computed(() => {
  const proj = selectedProject.value
  if (!proj || !selectedVersionId.value || loadingVersions.value || installing.value) return false
  if (isModpack(proj)) return true
  if (!targetInstancePath.value || !javaInstances.value.some((i) => i.path === targetInstancePath.value)) {
    return false
  }
  if (isDatapackTarget(proj) && !targetSavePath.value) return false
  return true
})

let versionLoadSeq = 0
async function openProject(proj: SearchResultHit) {
  const seq = ++versionLoadSeq
  selectedProject.value = proj
  detailModal.value = true
  const defaultJavaPath =
    currentInstance.value?.edition !== 'bedrock' && currentInstancePath.value
      ? currentInstancePath.value
      : (javaInstances.value[0]?.path ?? '')
  targetInstancePath.value = defaultJavaPath
  projectVersions.value = []
  selectedVersionId.value = ''
  loadingVersions.value = true
  compatibleOnly.value = true

  try {
    const list = await clientModrinthV2.getProjectVersions(proj.project_id || proj.slug)
    if (seq !== versionLoadSeq || selectedProject.value?.project_id !== proj.project_id) return
    projectVersions.value = list || []
  } catch (e: any) {
    if (seq !== versionLoadSeq) return
    console.error('Failed to load project versions', e)
    notify({
      level: 'error',
      title: t('bigPicture.loadVersionsFailed'),
      body: e?.message || String(e),
    })
  } finally {
    if (seq === versionLoadSeq) {
      loadingVersions.value = false
    }
  }
}

async function installProject(proj: SearchResultHit) {
  if (!selectedVersionId.value || installing.value) return
  const versionToInstall = displayVersions.value.find((v) => v.id === selectedVersionId.value)
  if (!versionToInstall || (versionToInstall.project_id && versionToInstall.project_id !== proj.project_id)) {
    notify({ level: 'error', title: t('bigPicture.noVersionsFound') })
    return
  }

  const projectIdSnapshot = proj.project_id
  const destPath = targetInstancePath.value
  const savePathSnapshot = targetSavePath.value
  const datapackInstall = isDatapackTarget(proj)

  installing.value = true
  try {
    if (isModpack(proj)) {
      const outcome = await installModpack({
        projectId: proj.project_id,
        versionId: versionToInstall.id,
        icon: proj.icon_url,
        market: MarketType.Modrinth,
      })
      if (outcome === 'installed') {
        notify({ level: 'success', title: t('bigPicture.installedSuccess', { title: proj.title }) })
      }
      if (selectedProject.value?.project_id === projectIdSnapshot) {
        detailModal.value = false
      }
      return
    }

    if (!destPath || !javaInstances.value.some((i) => i.path === destPath)) {
      notify({ level: 'error', title: t('bigPicture.noJavaInstanceSelected') })
      return
    }

    if (datapackInstall) {
      if (!savePathSnapshot) {
        notify({ level: 'error', title: t('bigPicture.noWorldsForDatapack') })
        return
      }
      await installDatapackFromMarket({
        market: MarketType.Modrinth,
        savePath: savePathSnapshot,
        version: {
          versionId: versionToInstall.id,
          icon: proj.icon_url,
        },
      })
    } else {
      const option: InstallMarketOptionWithInstance = {
        market: MarketType.Modrinth,
        instancePath: destPath,
        version: {
          versionId: versionToInstall.id,
          icon: proj.icon_url,
        },
      }

      if (proj.project_type === 'mod') {
        await installMod(option)
      } else if (proj.project_type === 'shader') {
        await installShader(option)
      } else if (proj.project_type === 'resourcepack') {
        await installResourcePack(option)
      } else {
        await installMod(option)
      }
    }

    notify({
      level: 'success',
      title: t('bigPicture.installedSuccess', {
        title: `${proj.title} (${versionToInstall.version_number || versionToInstall.name})`,
      }),
    })
    if (selectedProject.value?.project_id === projectIdSnapshot) {
      detailModal.value = false
    }
  } catch (e: any) {
    notify({
      level: 'error',
      title: t('bigPicture.installFailed'),
      body: e?.message || String(e),
    })
  } finally {
    installing.value = false
  }
}

function getProjectTag(proj: SearchResultHit) {
  if (selectedType.value === 'datapack' || proj.project_type === 'datapack') {
    return t('bigPicture.tagDatapack')
  }
  if (proj.project_type === 'modpack') return t('bigPicture.tagModpack')
  if (proj.project_type === 'resourcepack') return t('bigPicture.tagResourcepack')
  if (proj.project_type === 'shader') return t('bigPicture.tagShader')
  if (proj.project_type === 'mod') return t('bigPicture.tagMod')
  return proj.project_type.toUpperCase()
}

function formatVersionType(type: string) {
  if (type === 'release') return t('versionType.release')
  if (type === 'beta') return t('versionType.beta')
  if (type === 'alpha') return t('versionType.alpha')
  return type
}

function formatVersionGvs(gvs: string | string[] | undefined) {
  if (!gvs) return ''
  const parts = Array.isArray(gvs) ? gvs : gvs.split(', ')
  if (parts.length > 3) {
    return `${parts.slice(0, 3).join(', ')} +${parts.length - 3}`
  }
  return Array.isArray(gvs) ? gvs.join(', ') : gvs
}

function getVersionItemDisplay(item: any) {
  const it = item?.rawVersion || item?.raw || item || {}
  const title =
    it.title ||
    it.name ||
    it.version_number ||
    it.versionNumber ||
    selectedVersionId.value ||
    t('version.name', 1)
  const versionType = it.version_type || it.versionType || 'release'
  const gameVersions = it.game_versions || it.gameVersions || ''
  const loaders = it.loaders?.join(', ') || ''

  return {
    title,
    versionType,
    gameVersions,
    loaders,
  }
}
</script>
