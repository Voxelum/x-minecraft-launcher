<template>
  <div
    ref="storeViewport"
    class="store-entry h-full w-full flex flex-col overflow-y-auto custom-scrollbar lg:(flex-row overflow-hidden)"
  >
    <v-progress-linear
      class="absolute left-0 top-0 z-20 m-0 p-0"
      :active="loading"
      height="3"
      :indeterminate="true"
    />

    <!--#region Sidebar Filters -->
    <aside
      id="store-filters"
      ref="filterSidebar"
      class="store-sidebar w-auto lg:(w-88 h-full overflow-y-auto pb-4) flex-none border-b lg:(border-b-0 border-r) border-divider/40 px-4 pt-6 flex flex-col gap-6 custom-scrollbar"
    >
      <div class="flex flex-col gap-4 flex-shrink-0">
        <!-- Sources -->
        <div class="filter-group">
          <h3 class="filter-title">
            {{ t('modrinth.modpackSource.source') }}
          </h3>
          <div class="flex gap-2">
            <button
              v-for="source in sourcesList"
              :key="source.id"
              type="button"
              :aria-label="source.text"
              :aria-pressed="!omitSources.includes(source.id)"
              class="source-button surface-card-row rounded-xl relative flex-1 flex flex-col items-center justify-center p-3"
              :class="{ omitted: omitSources.includes(source.id) }"
              @click="toggleSource(source.id)"
              :style="{
                backgroundColor: cardColor,
                backdropFilter: `blur(${blurCard}px)`,
              }"
            >
              <component :is="source.component" class="source-logo w-6 h-6 fill-current" />
              <span class="text-xs font-bold mt-2">{{ source.text }}</span>
              <v-icon
                class="source-status"
                :color="omitSources.includes(source.id) ? undefined : 'primary'"
                size="16"
                aria-hidden="true"
                >{{
                  omitSources.includes(source.id) ? 'radio_button_unchecked' : 'check_circle'
                }}</v-icon
              >
            </button>
          </div>
        </div>

        <div>
          <!-- Sort -->
          <div class="filter-group">
            <h3 class="filter-title">{{ t('modrinth.sort.title') }}</h3>
            <v-select
              v-model="sort"
              :items="sortBy"
              :disabled="sources.length === 0 || (sources.length === 1 && sources[0] === 'ftb')"
              :aria-label="t('modrinth.sort.title')"
              item-title="text"
              item-value="value"
              variant="solo"
              density="compact"
              rounded="lg"
              hide-details
              class="card-themed-field"
              :placeholder="t('modrinth.sort.title')"
            />
          </div>
          <!-- Game Version -->
          <div class="filter-group">
            <div class="game-version-heading mb-3 flex items-center justify-between">
              <h3 class="filter-title">{{ t('modrinth.gameVersions.name') }}</h3>
              <div class="flex items-center">
                <v-btn
                  v-shared-tooltip="() => t('modrinth.gameVersions.releases')"
                  icon="check_circle"
                  variant="text"
                  size="small"
                  :color="versionFilters.releases ? 'primary' : undefined"
                  :aria-label="t('modrinth.gameVersions.releases')"
                  :aria-pressed="versionFilters.releases"
                  @click="versionFilters.releases = !versionFilters.releases"
                />
                <v-btn
                  v-shared-tooltip="() => t('modrinth.gameVersions.oldVersions')"
                  icon="history"
                  variant="text"
                  size="small"
                  :color="versionFilters.old ? 'primary' : undefined"
                  :aria-label="t('modrinth.gameVersions.oldVersions')"
                  :aria-pressed="versionFilters.old"
                  @click="versionFilters.old = !versionFilters.old"
                />
                <v-btn
                  v-shared-tooltip="() => t('modrinth.gameVersions.snapshots')"
                  icon="bug_report"
                  variant="text"
                  size="small"
                  :color="versionFilters.snapshots ? 'primary' : undefined"
                  :aria-label="t('modrinth.gameVersions.snapshots')"
                  :aria-pressed="versionFilters.snapshots"
                  @click="versionFilters.snapshots = !versionFilters.snapshots"
                />
              </div>
            </div>
            <div class="relative game-version-wrap">
              <v-autocomplete
                v-model="gameVersion"
                :items="visibleGameVersions"
                item-title="version"
                item-value="version"
                variant="solo"
                density="compact"
                rounded="lg"
                :clearable="!!gameVersion"
                hide-details
                eager
                class="card-themed-field"
                :placeholder="t('modrinth.gameVersions.any')"
              />
              <span v-if="!gameVersion" class="game-version-placeholder" aria-hidden="true">
                {{ t('modrinth.gameVersions.any') }}
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- ModLoaders -->
      <FilterCard
        :title="t('modrinth.modLoaders.name')"
        :items="
          catModLoaders.map((loader) => ({
            id: loader.name,
            text: loader.name[0].toUpperCase() + loader.name.slice(1),
            iconHTML: loader.icon,
          }))
        "
        :selected="modLoaders"
        :selected-count="modLoaders.length"
        @toggle="toggleModLoader"
        @clear="modLoaders = []"
      />
      <!-- Modrinth Categories -->
      <FilterCard
        :title="`${t('curseforge.category')} (Modrinth)`"
        :items="modrinthCategoriesDisplay"
        :selected="_modrinthCategories"
        :selected-count="_modrinthCategories.length"
        :auto-expand="expandModrinthCategories"
        @toggle="toggleModrinthCategory"
        @clear="_modrinthCategories = []"
        @expansion-change="requestCategoryExpansion"
      />
      <!-- CurseForge Categories -->
      <FilterCard
        :title="`${t('curseforge.category')} (CurseForge)`"
        :items="curseforgeCategoriesDisplay"
        :selected="curseforgeCategory ? [curseforgeCategory.toString()] : []"
        :selected-count="curseforgeCategory ? 1 : 0"
        :auto-expand="expandCurseforgeCategories"
        @toggle="toggleCurseforgeCategory"
        @clear="curseforgeCategory = undefined"
        @expansion-change="requestCategoryExpansion"
      />
    </aside>

    <!-- Right pane: on narrow it collapses (display:contents) so the search
         bar and content become direct children of store-entry, letting the
         search bar sit above the filters and stick to the top. -->
    <div class="contents lg:(flex flex-col flex-1 overflow-hidden relative)">
      <div
        id="store-search"
        class="store-search-bar order-first lg:order-none flex-none px-6 lg:px-10 py-5 sticky top-0 z-10"
      >
        <div class="max-w-3xl mx-auto">
          <v-text-field
            ref="filter"
            v-model="keyword"
            data-testid="store-search"
            variant="solo"
            flat
            hide-details
            rounded="xl"
            density="comfortable"
            :placeholder="t('store.searchHint')"
            prepend-inner-icon="search"
            class="elevated-search card-themed-field"
          >
            <template #append-inner>
              <v-slide-x-transition>
                <v-icon v-if="keyword" class="cursor-pointer" @click="onClose">close</v-icon>
              </v-slide-x-transition>
            </template>
          </v-text-field>
        </div>
      </div>

      <!-- Main Content -->
      <div
        id="store-content"
        class="p-6 lg:(flex-1 overflow-y-auto p-10) custom-scrollbar relative"
        ref="container"
      >
        <!-- Featured Carousel -->
        <div v-if="!keyword && selectedCount === 0" class="mb-12">
          <h2 class="text-2xl font-bold mb-6 flex items-center gap-3">
            <v-icon color="orange" size="large">local_fire_department</v-icon>
            {{ t('store.trending') }}
          </h2>
          <v-carousel
            cycle
            height="400"
            hide-delimiter-background
            show-arrows="hover"
            color="white"
            class="rounded-3xl overflow-hidden"
            interval="6000"
          >
            <template #prev="{ props: btnProps }">
              <v-btn
                variant="plain"
                icon="chevron_left"
                :color="arrowColor"
                @click="btnProps.onClick"
              />
            </template>
            <template #next="{ props: btnProps }">
              <v-btn
                variant="plain"
                icon="chevron_right"
                :color="arrowColor"
                @click="btnProps.onClick"
              />
            </template>
            <v-carousel-item v-for="(g, i) in popularItems" :key="i">
              <StoreGallery :gallery="g" @enter="enter(g.type, g.id)" />
            </v-carousel-item>
          </v-carousel>
        </div>

        <!-- Latest Minecraft Section -->
        <section
          v-if="!keyword && selectedCount === 0"
          class="mb-12"
          role="region"
          :aria-labelledby="latestMinecraftHeadingId"
        >
          <h2
            :id="latestMinecraftHeadingId"
            class="text-2xl font-bold mb-6 flex items-center gap-3"
          >
            <v-icon color="green" size="large" aria-hidden="true">xmcl:minecraft</v-icon>
            {{ t('store.latestMinecraft') }}
            <v-btn
              class="ml-2"
              icon="refresh"
              variant="text"
              size="small"
              :aria-label="t('shared.refresh')"
              @click="refreshRecentMinecraft"
            />
          </h2>
          <div
            v-roving-tabindex
            role="group"
            :aria-labelledby="latestMinecraftHeadingId"
            class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
          >
            <StoreExploreCardModern
              v-for="item in recentMinecraftItems"
              :key="`minecraft-${item.id}`"
              :value="item"
              @click="enter(item.type, item.id)"
            />
          </div>
        </section>

        <!-- Grid -->
        <section class="min-h-screen" role="region" :aria-labelledby="discoverHeadingId">
          <div class="flex items-end justify-between mb-6 gap-2">
            <div>
              <h2
                :id="discoverHeadingId"
                class="text-2xl mb-3 font-bold text-gray-900 dark:text-white flex items-center gap-3"
              >
                <v-icon color="primary" size="large" aria-hidden="true">{{
                  hasFilters ? 'search' : 'explore'
                }}</v-icon>
                {{ hasFilters ? t('store.searchResult') : t('store.discover') }}
              </h2>
              <p class="text-gray-500 dark:text-gray-300 text-sm mt-1 whitespace-nowrap">
                {{ t('modrinth.projects', { count: items.length }) }}
              </p>
            </div>
            <!-- Active Filters -->
            <div v-if="hasFilters" class="flex justify-end items-center gap-2">
              <div class="flex gap-2 flex-wrap items-center">
                <v-chip
                  v-for="tag in activeTags"
                  :key="`${tag.type}-${tag.id}`"
                  size="small"
                  variant="outlined"
                  class="filter-button"
                  closable
                  @click:close="removeTag(tag)"
                >
                  {{ tag.text }}
                </v-chip>
              </div>
              <v-btn
                v-if="hasFilters"
                color="error"
                size="small"
                variant="outlined"
                class="filter-button"
                prepend-icon="clear"
                @click="clearAllFilters"
              >
                {{ t('shared.clear') }}
              </v-btn>
            </div>
          </div>
          <div
            v-if="items.length === 0"
            class="flex flex-col justify-center items-center h-96 text-center opacity-50"
          >
            <v-icon size="96" color="grey">mood_bad</v-icon>
            <h3 class="text-2xl font-bold mt-4">{{ t('store.empty') }}</h3>
            <p class="text-gray-400 mt-2">{{ t('store.emptyHint') }}</p>
          </div>
          <div
            v-else
            v-roving-tabindex
            role="group"
            :aria-labelledby="discoverHeadingId"
            class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-6 pb-10"
          >
            <StoreExploreCardModern
              v-for="mod in items"
              :key="`${mod.type}:${mod.id}`"
              :value="mod"
              @click="enter(mod.type, mod.id)"
            />
          </div>

          <!-- Pagination -->
          <div
            v-if="pageCount > 1"
            class="store-pagination hover:scale-100 sticky bottom-1 z-10 w-full scale-95 transform transition duration-200"
          >
            <v-pagination
              v-model="page"
              :length="pageCount"
              active-color="primary"
              :disabled="isSearching"
              :total-visible="12"
              rounded="circle"
              density="comfortable"
            />
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import CurseforgeIcon from '@/components/CurseforgeIcon.vue'
import FilterCard from '@/components/FilterCard.vue'
import FTBIcon from '@/components/FTBIcon.vue'
import ModrinthIcon from '@/components/ModrinthIcon.vue'
import StoreExploreCardModern from '@/components/StoreExploreCardModern.vue'
import StoreGallery from '@/components/StoreGallery.vue'
import { kCurseforgeCategories, useCurseforgeCategoryI18n } from '@/composables/curseforge'
import { fitCategoryExpansion } from '@/composables/fitCategoryExpansion'
import { kModrinthTags } from '@/composables/modrinth'
import { useQuery, useQueryNumber, useQueryStringArray } from '@/composables/query'
import { useSortByItems } from '@/composables/sortBy'
import { normalizeMarketSort } from '@/composables/marketSort'
import { useTextFieldBehavior } from '@/composables/textfieldBehavior'
import { kTheme } from '@/composables/theme'
import { usePopularItems } from '@/composables/usePopularItems'
import { useRecentMinecraftItems } from '@/composables/useRecentMinecraftItems'
import { useSearchedItems } from '@/composables/useSearchedItems'
import { useGamepadInnerNav } from '@/composables/gamepad'
import { vRovingTabindex } from '@/directives/rovingTabindex'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { filterMarketGameVersions } from '@/util/gameVersion'
import { injection } from '@/util/inject'
import { useTutorial } from '@/composables/tutorial'
import { useFocus, useResizeObserver } from '@vueuse/core'
import { useId } from 'vue'

const { push, replace } = useRouter()
const route = useRoute()
const { t } = useI18n()
const { cardColor, blurCard, isDark } = injection(kTheme)
const arrowColor = computed(() => (isDark.value ? 'white' : 'black'))

const latestMinecraftHeadingId = useId()
const discoverHeadingId = useId()

// --- Query State ---
function ensureQuery(query: Record<string, string | (string | null)[] | null | undefined>) {
  query.page = '1'
  delete query.sortOrder
}

const query = useQuery('query', ensureQuery)
const gameVersion = useQuery('gameVersion', ensureQuery)
const modLoaders = useQueryStringArray('modLoaders', ensureQuery)
const sortQuery = useQuery('sort', ensureQuery)
const sort = computed({
  get: () => normalizeMarketSort(sortQuery.value || (query.value ? 'relevance' : 'downloads')),
  set: (value: string) => {
    sortQuery.value = value
  },
})
const page = useQueryNumber('page', 1)
const omitSources = useQueryStringArray('omitSources', ensureQuery)
const keyword = ref(query)
const _modrinthCategories = useQueryStringArray('modrinthCategories', ensureQuery)
const curseforgeCategory = useQueryNumber(
  'curseforgeCategory',
  undefined as undefined | number,
  ensureQuery,
)
const pageSize = 20

// --- Data Fetching Logic ---
const tCategory = useCurseforgeCategoryI18n()
const galleryMappings = ref<Record<string, { name: string; description: string }>>({})

const { items, isSearching, pageCount, sources } = useSearchedItems({
  query,
  gameVersion,
  modLoaders,
  sort,
  page,
  omitSources,
  modrinthCategories: _modrinthCategories,
  curseforgeCategory,
  pageSize,
  tCategory,
})

// Gamepad triggers (L2/R2) turn store result pages.
useGamepadInnerNav({
  handler: (dir) => {
    if (pageCount.value <= 1) return
    page.value =
      dir === 'next' ? Math.min(page.value + 1, pageCount.value) : Math.max(page.value - 1, 1)
    // scroll to top of discoverHeadingId
    const element = document.getElementById(discoverHeadingId)
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' })
    }
  },
  disabled: () => pageCount.value <= 1,
})

const { popularItems } = usePopularItems(galleryMappings)

const { recentMinecraftItems: allRecentMinecraftItems } = useRecentMinecraftItems(galleryMappings)

// Display only 8 items, with rotation support
const recentMinecraftOffset = ref(0)

const recentMinecraftItems = computed(() => {
  const items = allRecentMinecraftItems.value
  if (items.length === 0) return []
  const offset = recentMinecraftOffset.value % items.length
  // Rotate items starting from offset and take 8
  const rotated = [...items.slice(offset), ...items.slice(0, offset)]
  return rotated.slice(0, 8)
})

const refreshRecentMinecraft = () => {
  recentMinecraftOffset.value += 8
}

// Search Logic
const sortByItems = useSortByItems()
const sortBy = computed(() =>
  sortByItems.value.map((item) => ({
    ...item,
    text: item.value === 'follows' ? t('store.popularity') : item.text,
  })),
)

const loading = computed(() => isSearching.value)

// Mappings for results
const mappings = ref<Record<string, { name: string; description: string }>>({})
const {
  refreshing: refreshingTag,
  categories: modrinthCategories,
  modLoaders: modrinthModloaders,
  gameVersions,
} = injection(kModrinthTags)
const versionFilters = reactive({ releases: true, old: false, snapshots: false })
const visibleGameVersions = computed(() =>
  filterMarketGameVersions(gameVersions.value, versionFilters),
)
const { categories: curseforgeCategories } = injection(kCurseforgeCategories)
const catModLoaders = computed(() =>
  modrinthModloaders.value.filter((v) => v.supported_project_types.includes('modpack')),
)

const enter = (type: string, id: string) => {
  push(`/store/${type}/${id}`)
}

// --- UI Logic for Filters ---
const sourcesList = [
  { id: 'modrinth', text: 'Modrinth', component: ModrinthIcon },
  { id: 'curseforge', text: 'CurseForge', component: CurseforgeIcon },
  { id: 'ftb', text: 'FTB', component: FTBIcon },
]

function toggleSource(id: string) {
  if (omitSources.value.includes(id)) {
    omitSources.value = omitSources.value.filter((s) => s !== id)
  } else {
    omitSources.value = [...omitSources.value, id]
  }
}

// Categories Display
const modrinthCategoriesDisplay = computed(() => {
  return modrinthCategories.value
    .filter((v) => v.project_type === 'modpack')
    .map((c) => ({
      id: c.name,
      text: t(`modrinth.categories.${c.name}`, c.name),
      iconHTML: c.icon,
    }))
})

function toggleModLoader(name: string) {
  if (modLoaders.value.includes(name)) {
    modLoaders.value = modLoaders.value.filter((n) => n !== name)
  } else {
    modLoaders.value = [...modLoaders.value, name]
  }
}

// CurseForge Categories Display
const curseforgeCategoriesDisplay = computed(() => {
  return (curseforgeCategories.value?.filter((c) => c.parentCategoryId === 4471) || []).map(
    (c) => ({
      id: c.id.toString(),
      text: tCategory(c.name),
      icon: c.iconUrl,
    }),
  )
})

const storeViewport = ref<HTMLElement>()
const filterSidebar = ref<HTMLElement>()
const expandModrinthCategories = ref(false)
const expandCurseforgeCategories = ref(false)
let expansionRevision = 0
let calculatingExpansion = false

function requestCategoryExpansion() {
  expansionRevision++
  if (!calculatingExpansion) void updateCategoryExpansion()
}

async function updateCategoryExpansion() {
  calculatingExpansion = true
  let revision: number
  do {
    revision = expansionRevision
    expandModrinthCategories.value = false
    expandCurseforgeCategories.value = false
    await nextTick()
    const sidebar = filterSidebar.value
    const viewport = storeViewport.value
    if (!sidebar || !viewport || !sidebar.clientHeight || !viewport.clientHeight) continue

    await fitCategoryExpansion([expandModrinthCategories, expandCurseforgeCategories], () =>
      getComputedStyle(sidebar).overflowY === 'auto'
        ? sidebar.scrollHeight <= sidebar.clientHeight
        : sidebar.getBoundingClientRect().bottom + viewport.scrollTop <=
          viewport.getBoundingClientRect().bottom,
    )
  } while (revision !== expansionRevision)
  calculatingExpansion = false
}

watch([modrinthCategoriesDisplay, curseforgeCategoriesDisplay], requestCategoryExpansion, {
  immediate: true,
  flush: 'post',
})
useResizeObserver(storeViewport, requestCategoryExpansion)

function toggleModrinthCategory(id: string) {
  if (_modrinthCategories.value.includes(id)) {
    _modrinthCategories.value = _modrinthCategories.value.filter((c) => c !== id)
  } else {
    _modrinthCategories.value = [..._modrinthCategories.value, id]
  }
}

function toggleCurseforgeCategory(id: string | number) {
  id = Number(id)
  if (curseforgeCategory.value === id) {
    curseforgeCategory.value = undefined
  } else {
    curseforgeCategory.value = id
  }
}

// Active Filter Chips
const activeTags = computed(() => {
  const tags: {
    id: string
    text: string
    type: 'source' | 'version' | 'sort' | 'loader' | 'category'
  }[] = []

  omitSources.value.forEach((s) =>
    tags.push({ id: s, text: sourcesList.find((x) => x.id === s)?.text || s, type: 'source' }),
  )
  if (gameVersion.value)
    tags.push({ id: gameVersion.value, text: gameVersion.value, type: 'version' })
  if (sortQuery.value) {
    const label = sortBy.value.find((item) => item.value === sort.value)?.text || ''
    tags.push({
      id: sort.value,
      text: label,
      type: 'sort',
    })
  }
  modLoaders.value.forEach((l) => tags.push({ id: l, text: l, type: 'loader' }))
  _modrinthCategories.value.forEach((c) =>
    tags.push({
      id: c,
      text: modrinthCategoriesDisplay.value.find((x) => x.id === c)?.text || c,
      type: 'category',
    }),
  )
  if (curseforgeCategory.value) {
    const name = curseforgeCategoriesDisplay.value.find(
      (x) => x.id === curseforgeCategory.value?.toString(),
    )?.text
    tags.push({
      id: curseforgeCategory.value.toString(),
      text: name || 'Category',
      type: 'category',
    })
  }

  return tags
})

const selectedCount = computed(() => activeTags.value.length)

function removeTag(tag: (typeof activeTags.value)[number]) {
  if (tag.type === 'sort') {
    replace({ query: { ...route.query, sort: undefined, sortOrder: undefined, page: '1' } })
  }
  if (tag.type === 'source') toggleSource(tag.id)
  if (tag.type === 'version') gameVersion.value = ''
  if (tag.type === 'loader') modLoaders.value = modLoaders.value.filter((l) => l !== tag.id)
  if (tag.type === 'category') {
    if (_modrinthCategories.value.includes(tag.id)) toggleModrinthCategory(tag.id)
    else toggleCurseforgeCategory(Number(tag.id))
  }
}

function clearAllFilters() {
  replace({
    query: {
      ...route.query,
      omitSources: undefined,
      gameVersion: undefined,
      modLoaders: undefined,
      modrinthCategories: undefined,
      curseforgeCategory: undefined,
      sort: undefined,
      sortOrder: undefined,
      page: '1',
    },
  })
}

function onClose() {
  query.value = ''
  keyword.value = ''
}

const hasFilters = computed(() => selectedCount.value > 0 || !!keyword.value)

const filter = ref<HTMLElement | null>(null)
const { focused } = useFocus(filter)
useTextFieldBehavior(filter, focused)

useTutorial(
  computed(() => [
    {
      element: '#store-search',
      popover: {
        title: t('modSearch.searchInMarket'),
        description: t('tutorial.storeSearchDescription'),
      },
    },
    {
      element: '#store-filters',
      popover: {
        title: t('curseforge.category'),
        description: t('tutorial.storeSearchCategoryDescription'),
      },
    },
    {
      element: '#store-content',
      popover: {
        title: t('store.trending'),
        description: t('tutorial.storePoupularModpackDescription'),
      },
    },
  ]),
)
</script>

<style scoped>
.store-entry {
  user-select: none;
}

.card-themed-field :deep(.v-field) {
  background: var(--surface-bg);
  -webkit-backdrop-filter: blur(var(--surface-blur));
  backdrop-filter: blur(var(--surface-blur));
}

.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}

.store-entry::-webkit-scrollbar-track,
.store-sidebar::-webkit-scrollbar-track {
  margin-top: 8px;
}

.store-entry::-webkit-scrollbar-track,
.store-sidebar::-webkit-scrollbar-track,
#store-content::-webkit-scrollbar-track {
  margin-bottom: 8px;
}

.custom-scrollbar::-webkit-scrollbar-thumb {
  border-radius: 20px;
}

.filter-button {
  -webkit-backdrop-filter: blur(var(--surface-blur));
  backdrop-filter: blur(var(--surface-blur));
}

/* Elevated Search Input */
.elevated-search :deep(.v-field) {
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15) !important;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.elevated-search.v-input--focused :deep(.v-field),
.elevated-search :deep(.v-field--focused) {
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.2) !important;
  transform: translateY(-1px);
}

.theme--dark .elevated-search :deep(.v-field) {
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3) !important;
}

.theme--dark .elevated-search :deep(.v-field--focused) {
  box-shadow: 0 8px 30px rgba(var(--v-theme-primary), 0.2) !important;
}

/* Pagination styling */
.store-pagination :deep(.v-pagination__item .v-btn),
.store-pagination :deep(.v-pagination__prev .v-btn),
.store-pagination :deep(.v-pagination__next .v-btn) {
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  background-color: color-mix(in srgb, var(--color-card-bg) 40%, transparent);
  backdrop-filter: blur(var(--blur-card));
  border: 1px solid var(--color-border, rgba(var(--v-border-color), var(--v-border-opacity)));
}

.store-pagination:hover :deep(.v-pagination__item .v-btn),
.store-pagination:hover :deep(.v-pagination__prev .v-btn),
.store-pagination:hover :deep(.v-pagination__next .v-btn) {
  background-color: color-mix(in srgb, var(--color-card-bg) 65%, transparent);
}

.game-version-placeholder {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  inset-inline-start: 14px;
  pointer-events: none;
  font-size: 0.875rem;
  opacity: 0.5;
}

.game-version-wrap:focus-within .game-version-placeholder {
  display: none;
}

.filter-title {
  @apply font-bold mb-3 text-xs uppercase text-gray-700 dark:text-gray-200 tracking-wider ml-1;
}

.game-version-heading .filter-title {
  margin-block: 0;
}

.filter-group {
  @apply mb-2;
}

/* Source Button Styles — shape + border + hover-border come from the
   shared `.surface-card-row` utility. Only the colour-tone bits and
   the omitted (off) override live here. */
.source-button {
  @apply text-gray-600 dark:text-gray-400;
}

.source-status {
  position: absolute;
  top: 6px;
  right: 6px;
}

.source-logo {
  transition: opacity 0.2s ease;
}

/* Off-state: transparent shell, no border swap on hover */
.source-button.omitted,
.source-button.omitted:hover {
  background: transparent;
  border-color: transparent;
}

.source-button.omitted {
  @apply text-gray-400 dark:text-gray-500;
}

.source-button.omitted .source-logo {
  opacity: 0.4;
}
</style>
