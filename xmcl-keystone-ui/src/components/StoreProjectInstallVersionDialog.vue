<template>
  <v-dialog
    :model-value="modelValue"
    data-testid="install-version-dialog"
    transition="dialog-transition"
    width="760"
    content-class="elevation-0"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="visible-scroll flex max-h-[90vh] flex-col overflow-hidden">
      <v-progress-linear
        class="absolute left-0 top-0 z-20 m-0 p-0"
        :active="loading"
        height="3"
        :indeterminate="true"
        color="primary"
      />

      <!-- Header -->
      <div class="flex items-center px-4 pt-4 pb-3">
        <div class="flex items-center gap-3 flex-grow">
          <v-btn
            v-if="!noBack && selectedDetail"
            icon="arrow_back"
            variant="text"
            size="small"
            @click="selectedDetail = undefined"
          />
          <div
            v-else
            class="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
            style="background-color: rgba(var(--v-theme-primary), 0.12)"
          >
            <v-icon size="22" color="primary">download</v-icon>
          </div>
          <div
            class="text-base font-bold tracking-tight"
            style="color: rgba(var(--v-theme-on-surface), 0.9)"
          >
            {{ selectedDetail ? selectedDetail.version.name : t('shared.install') }}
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

      <v-divider />

      <div v-if="!selectedDetail" class="grid flex-grow-0 grid-cols-3 gap-3 px-4 py-4">
        <v-select
          v-model="gameVersion"
          clearable
          :disabled="loading"
          hide-details
          variant="outlined"
          density="compact"
          prepend-inner-icon="sports_esports"
          :items="gameVersions"
          :label="t('modrinth.gameVersions.name')"
        />
        <v-select
          v-model="loader"
          clearable
          :disabled="loading"
          hide-details
          variant="outlined"
          density="compact"
          prepend-inner-icon="extension"
          :items="loaders"
          :label="t('modrinth.modLoaders.name')"
        />
        <v-select
          v-model="versionType"
          clearable
          :disabled="loading"
          hide-details
          variant="outlined"
          density="compact"
          prepend-inner-icon="label"
          :items="versionTypes"
          item-title="text"
          item-value="value"
          :label="t('versionType.name')"
        />
      </div>

      <template v-if="selectedDetail">
        <div class="flex items-center gap-3 px-4 py-4">
          <StoreProjectInstallVersionDialogVersion
            class="min-h-22 flex-1"
            :version="selectedDetail.version"
            no-click
          >
            <div class="flex gap-2">
              <v-btn
                v-if="selectedDetail.version.serverPack"
                color="primary"
                variant="tonal"
                rounded="pill"
                size="large"
                prepend-icon="dns"
                :loading="installing"
                @click="emit('install-server', selectedDetail.version)"
              >
                {{ t('server.installPack') }}
              </v-btn>
              <v-btn
                data-testid="install-version-confirm"
                color="primary"
                variant="flat"
                rounded="pill"
                size="large"
                prepend-icon="file_download"
                :loading="installing"
                @click="emit('install', selectedDetail.version)"
              >
                {{ t('shared.install') }}
              </v-btn>
            </div>
          </StoreProjectInstallVersionDialogVersion>
        </div>

        <InstanceVersionShiftAlert
          v-if="!loading && initialSelectedDetail"
          class="mx-4 mb-2"
          :old-runtime="instance.runtime"
          :runtime="newRuntime"
        />
      </template>

      <v-divider />

      <div ref="scrollElement" class="scroll-element flex-1 overflow-auto">
        <!-- Changelog -->
        <div
          v-if="selectedDetail?.changelog"
          class="markdown-body z-1 mx-4 overflow-auto p-3 py-6 text-base"
          style="color: rgba(var(--v-theme-on-surface), var(--v-high-emphasis-opacity, 0.95))"
          v-html="render(selectedDetail.changelog)"
        />

        <!-- Dependencies -->
        <div v-if="selectedDetail && !loading && selectedDetail.dependencies.length">
          <v-divider class="mx-2 mb-4" />

          <div
            class="text-caption mx-4 flex items-center gap-2"
            style="color: rgba(var(--v-theme-on-surface), 0.85)"
          >
            <v-icon size="small">device_hub</v-icon>
            {{ t('dependencies.name') }}
            <span class="opacity-70">({{ selectedDetail.dependencies.length }})</span>
          </div>

          <v-list class="!bg-transparent flex flex-col gap-2">
            <v-list-item
              v-for="(dependency, index) in selectedDetail.dependencies"
              class="mx-2 p-3 rounded-lg"
              :key="index"
              :href="dependency.href"
              :title="dependency.title"
              :subtitle="dependency.description"
            >
              <template #prepend>
                <v-avatar>
                  <img width="40" :src="dependency.icon" />
                </v-avatar>
              </template>
              <template #append>
                <v-chip
                  size="small"
                  label
                  variant="tonal"
                  :color="getDepColor(dependency.dependencyType)"
                >
                  {{ dependency.dependencyType }}
                </v-chip>
              </template>
            </v-list-item>
          </v-list>
        </div>

        <!-- Virtualized list -->
        <v-list
          v-if="!selectedDetail"
          ref="containerRef"
          class="!bg-transparent"
          color="transparent"
          :style="{
            height: `${totalHeight}px`,
            position: 'relative',
            width: '100%',
            marginTop: `${-offsetTop}px`,
          }"
        >
          <div
            v-for="row in virtualRows"
            :class="row.index < all.length - 1 ? 'pb-2' : ''"
            :key="getKey(row.index)"
            :ref="measureElement"
            :data-index="row.index"
            :style="{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${row.start + 12}px)`,
            }"
          >
            <v-skeleton-loader
              v-if="loading"
              type="list-item-two-line, list-item-two-line"
              class="!bg-transparent"
            />

            <div
              v-else-if="typeof all[row.index] === 'string'"
              class="text-caption mx-4 my-3 flex items-center gap-3 uppercase tracking-wider"
              style="color: rgba(var(--v-theme-on-surface), 0.7)"
            >
              <v-divider class="flex-1" />
              <span>{{
                all[row.index] === 'featured'
                  ? t('modrinth.featuredVersions')
                  : t('modrinth.otherVersions')
              }}</span>
              <v-divider class="flex-1" />
            </div>

            <StoreProjectInstallVersionDialogVersion
              v-else
              class="mx-2"
              data-testid="install-version-item"
              :disabled="loading"
              :version="asAny(all[row.index])"
              @click="onVersionClicked(asAny(all[row.index]))"
            />
          </div>
        </v-list>
      </div>
    </div>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useMarkdown } from '@/composables/markdown'
import { useVirtualizer, VirtualItem, VirtualizerOptions } from '@tanstack/vue-virtual'
import { VueInstance } from '@vueuse/core'
import { getEl } from '@/util/el'
import StoreProjectInstallVersionDialogVersion from './StoreProjectInstallVersionDialogVersion.vue'
import InstanceVersionShiftAlert from './InstanceVersionShiftAlert.vue'
import { injection } from '@/util/inject'
import { kInstance } from '@/composables/instance'

export interface StoreProjectVersion {
  id: string
  name: string
  version_type: string
  game_versions: string[]
  loaders: string[]
  date_published?: string
  serverPack?: boolean
  /** CurseForge: id of the linked server-pack file, when the release has one. */
  serverPackFileId?: number
  /** CurseForge: id of the additional linked server file, when the release links one. */
  alternateFileId?: number
}

export interface StoreProjectVersionDetail {
  version: StoreProjectVersion
  dependencies: Array<{
    title: string
    description: string
    icon: string
    href: string
    dependencyType: string | 'required' | 'optional' | 'incompatible' | 'embedded'
  }>
  changelog: string
}

const props = defineProps<{
  versions: StoreProjectVersion[]
  getVersionDetail: (version: StoreProjectVersion) => Promise<StoreProjectVersionDetail>
  modelValue: boolean
  initialSelectedDetail?: StoreProjectVersion
  noBack?: boolean
  installing?: boolean
}>()

const { t } = useI18n()

const emit = defineEmits(['install', 'install-server', 'update:modelValue'])

const gameVersions = computed(() => {
  const result = [] as string[]
  for (const v of props.versions) {
    for (const gv of v.game_versions) {
      if (!result.includes(gv)) result.push(gv)
    }
  }
  return result
})

const loaders = computed(() => {
  const result = [] as string[]
  for (const v of props.versions) {
    for (const gv of v.loaders) {
      if (!result.includes(gv)) result.push(gv)
    }
  }
  return result
})

const versionTypes = computed(() => {
  const result = [] as string[]
  for (const v of props.versions) {
    if (!result.includes(v.version_type)) result.push(v.version_type)
  }
  return result
    .map((v) => ({ text: t(`versionType.${v}`), value: v }))
    .sort((a, b) => (versionTypePriority[a.value] ?? 99) - (versionTypePriority[b.value] ?? 99))
})

const gameVersion = ref(undefined as string | undefined)
const loader = ref(undefined as string | undefined)
const versionType = ref(undefined as string | undefined)

// release > beta > alpha
const versionTypePriority: Record<string, number> = {
  release: 0,
  beta: 1,
  alpha: 2,
}

/** Featured versions first then other versions */
const all = computed(() => {
  const filtered = props.versions.filter((v) => {
    if (gameVersion.value && !v.game_versions.includes(gameVersion.value)) return false
    if (loader.value && !v.loaders.includes(loader.value)) return false
    if (versionType.value && v.version_type !== versionType.value) return false
    return true
  })

  const latestGameVersion = (v: StoreProjectVersion) => {
    let best = ''
    for (const gv of v.game_versions) {
      if (!best || gv.localeCompare(best, undefined, { numeric: true, sensitivity: 'base' }) > 0) {
        best = gv
      }
    }
    return best
  }

  const publishedTime = (v: StoreProjectVersion) => {
    if (!v.date_published) return 0
    const ts = Date.parse(v.date_published)
    return Number.isNaN(ts) ? 0 : ts
  }

  // Sort by newest supported game version > release date (newest first) > version type
  const compareVersions = (a: StoreProjectVersion, b: StoreProjectVersion) => {
    const gameCompare = latestGameVersion(b).localeCompare(
      latestGameVersion(a),
      undefined,
      { numeric: true, sensitivity: 'base' },
    )
    if (gameCompare !== 0) return gameCompare

    const dateCompare = publishedTime(b) - publishedTime(a)
    if (dateCompare !== 0) return dateCompare

    return (versionTypePriority[a.version_type] ?? 99) - (versionTypePriority[b.version_type] ?? 99)
  }

  const sorted = [...filtered].sort(compareVersions)

  // Group by game versions and loaders
  const groups = new Map<string, StoreProjectVersion[]>()

  for (const v of sorted) {
    const key = `${v.game_versions.join(' ')}|${v.loaders.join(' ')}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(v)
  }

  const featured: StoreProjectVersion[] = []

  for (const versions of groups.values()) {
    // Prefer release; fallback to beta, then alpha
    const ver =
      versions.find((v) => v.version_type === 'release') ??
      versions.find((v) => v.version_type === 'beta') ??
      versions.find((v) => v.version_type === 'alpha')

    if (ver) featured.push(ver)
  }

  // Preserve the sorted order for remaining versions
  const otherVersions = sorted.filter((v) => !featured.includes(v))

  if (otherVersions.length === 0) return featured
  return ['featured', ...featured, 'others', ...otherVersions]
})

// Select versions
const loading = ref(false)
const selectedDetail = shallowRef<StoreProjectVersionDetail | undefined>()
watch(
  () => props.initialSelectedDetail,
  (v) => {
    if (v) {
      onVersionClicked(v)
    } else {
      selectedDetail.value = undefined
    }
  },
  { immediate: true },
)
async function onVersionClicked(version: StoreProjectVersion) {
  try {
    selectedDetail.value = {
      version,
      dependencies: [],
      changelog: '',
    }
    loading.value = true
    const detail = await props.getVersionDetail(version)
    selectedDetail.value = detail
  } finally {
    loading.value = false
  }
}

const { instance } = injection(kInstance)
const newRuntime = computed(() => {
  if (!selectedDetail.value) return {}
  const v = selectedDetail.value
  if (v.version.loaders.includes('fabric')) {
    return { fabricLoader: 1 }
  }
  if (v.version.loaders.includes('forge')) {
    return { forge: 1 }
  }
  if (v.version.loaders.includes('quilt')) {
    return { quiltLoader: 1 }
  }
  if (v.version.loaders.includes('neoforge')) {
    return { neoForged: 1 }
  }
  return {}
})

function asAny(v: unknown): any {
  return v as any
}

function getDepColor(type: string) {
  switch (type) {
    case 'required':
      return 'error'
    case 'optional':
      return 'info'
    case 'incompatible':
      return 'warning'
    case 'embedded':
      return 'success'
    default:
      return 'grey'
  }
}

watch(
  () => props.modelValue,
  (newVal) => {
    if (!newVal) {
      selectedDetail.value = undefined
    } else {
      if (props.initialSelectedDetail) {
        onVersionClicked(props.initialSelectedDetail)
      }
    }
  },
)
const { render } = useMarkdown()

// virtual scroll
const offsetTop = ref(0)
const containerRef = ref<HTMLElement | VueInstance | null>(null)
const scrollElement = ref<VueInstance | HTMLElement | null>(null)

watch(containerRef, (container) => {
  if (container) {
    nextTick().then(() => {
      offsetTop.value = getEl(container)?.offsetTop || 0
    })
  }
})

function getKey(i: number) {
  const v = all.value[i]
  if (!v) return i
  return typeof v === 'string' ? v : v.id
}

const virtualizerOptions = computed(
  () =>
    ({
      count: selectedDetail.value
        ? loading.value
          ? 4
          : selectedDetail.value.dependencies.length
        : all.value.length,
      getScrollElement: () => getEl(scrollElement.value) /* ?.$el */ as any,
      estimateSize: () => (selectedDetail.value ? 62 : 79),
      overscan: 10,
      paddingStart: offsetTop.value,
    }) satisfies Partial<VirtualizerOptions<HTMLElement, HTMLElement>>,
)

const listPadding = 12

const virtualizer = useVirtualizer(virtualizerOptions)
const totalHeight = computed(() => virtualizer.value.getTotalSize() + listPadding * 2)
const virtualRows = computed(
  () => virtualizer.value.getVirtualItems() as (Omit<VirtualItem, 'key'> & { key: number })[],
)

const measureElement = (el: any) => {
  if (!el) return
  if ('$el' in el) {
    el = el.$el
  }
  virtualizer.value.measureElement(el)
}

watch(selectedDetail, () => {
  nextTick().then(() => {
    const el = getEl(containerRef.value)
    if (el) {
      virtualizer.value.scrollToIndex(0)
      offsetTop.value = 0
    }
  })
})
</script>

<style scoped>
.scroll-element {
  margin: 0px 8px;
}

.scroll-element::-webkit-scrollbar-track {
  margin-top: 8px;
  margin-bottom: 32px;
}
</style>
