<template>
  <div ref="root" class="flex min-w-0 flex-col gap-2 py-2">
    <UserSkinMosaicaryBanner :href="fromXmcl('https://mosaicary.com/skins')" />
    <div class="flex min-w-0 items-start gap-2">
      <v-text-field
        v-model="query"
        class="min-w-0 flex-1"
        :label="t('userSkin.mosaicarySearch')"
        prepend-inner-icon="search"
        density="compact"
        variant="outlined"
        clearable
        hide-details
        @keydown.enter.prevent="searchNow"
      />
      <v-autocomplete
        v-model="tags"
        class="min-w-0 flex-1"
        :items="tagItems"
        :label="t('userSkin.mosaicaryTags')"
        prepend-inner-icon="sell"
        density="compact"
        variant="outlined"
        multiple
        chips
        closable-chips
        clearable
        hide-details
        :menu-props="{ maxHeight: 320, scrollStrategy: 'close' }"
      >
        <template #item="{ props: itemProps, item }">
          <v-list-item v-bind="itemProps" density="compact">
            <template #prepend="{ isSelected }">
              <v-checkbox-btn :model-value="isSelected" density="compact" tabindex="-1" />
            </template>
            <template #append>
              <span class="ms-3 text-xs tabular-nums opacity-60">{{ formatCount(item.count) }}</span>
            </template>
          </v-list-item>
        </template>
      </v-autocomplete>
    </div>
    <div class="flex min-w-0 flex-wrap items-center gap-1.5">
      <v-menu v-for="filter in menus" :key="filter.key" location="bottom start" scroll-strategy="close">
        <template #activator="{ props: menuProps }">
          <v-btn
            v-bind="menuProps"
            size="small"
            variant="tonal"
            class="catalog-filter"
            :class="{ 'catalog-filter--set': filter.model.value !== filter.initial }"
            :prepend-icon="filter.icon"
            append-icon="expand_more"
            :title="filter.label"
            :aria-label="`${filter.label}: ${titleOf(filter)}`"
          >
            {{ titleOf(filter) }}
          </v-btn>
        </template>
        <v-list density="compact" :aria-label="filter.label">
          <v-list-subheader>{{ filter.label }}</v-list-subheader>
          <v-list-item
            v-for="item in filter.items.value"
            :key="item.value"
            :active="filter.model.value === item.value"
            color="primary"
            @click="filter.model.value = item.value"
          >
            {{ item.title }}
          </v-list-item>
        </v-list>
      </v-menu>
      <v-spacer />
      <v-btn-toggle v-if="tags.length > 1" v-model="tagMode" mandatory density="compact" variant="outlined" divided color="primary" class="catalog-mode">
        <v-btn value="any" size="small">{{ t('userSkin.mosaicaryTagsAny') }}</v-btn>
        <v-btn value="all" size="small">{{ t('userSkin.mosaicaryTagsAll') }}</v-btn>
      </v-btn-toggle>
      <span v-if="total > 0" class="text-xs tabular-nums opacity-60">{{ t('userSkin.mosaicaryCount', { count: formatCount(total) }) }}</span>
    </div>
    <div :aria-busy="loading">
      <v-alert v-if="failed && !skins.length" type="error" variant="tonal" density="compact">
        {{ t('userSkin.mosaicaryFailed') }}
        <template #append>
          <v-btn size="small" variant="text" @click="searchNow">{{ t('userSkin.mosaicaryRetry') }}</v-btn>
        </template>
      </v-alert>
      <p v-else-if="!loading && !skins.length" role="status" class="py-4 text-center text-sm opacity-70">{{ t('userSkin.noSkinsFound') }}</p>
      <ul v-if="skins.length || loading" class="catalog-grid grid p-1" :class="{ 'catalog-grid--refreshing': refreshing && skins.length }">
        <li v-for="skin in skins" :key="skin.id" class="catalog-card min-w-0" :class="{ 'catalog-card--selected': selectedId === skin.id }">
          <button
            type="button"
            class="catalog-choice"
            :aria-pressed="selectedId === skin.id"
            :title="skin.by ? `${skin.name} · ${skin.by}` : skin.name"
            @click="emit('select', { id: skin.id, name: skin.name, url: skin.png, slim: skin.arms === 'slim' })"
          >
            <span class="catalog-stage">
              <img :src="skin.picture" alt="" width="256" height="256" loading="lazy" decoding="async" draggable="false" class="catalog-picture">
              <!-- Only the slim model is marked: classic is the usual one, and a pill on every card covers heads. -->
              <span v-if="skin.arms === 'slim'" class="catalog-pill catalog-pill--slim">Slim</span>
            </span>
            <span class="catalog-text">
              <span class="catalog-name">{{ skin.name }}</span>
              <span v-if="skin.by" class="catalog-by">{{ skin.by }}</span>
            </span>
          </button>
          <span v-if="selectedId === skin.id" class="catalog-check" aria-hidden="true">
            <v-icon size="12" color="white">check</v-icon>
          </span>
        </li>
        <template v-if="loading && !skins.length">
          <li v-for="n in 15" :key="`placeholder-${n}`" class="catalog-card catalog-card--placeholder" aria-hidden="true">
            <div class="catalog-choice">
              <div class="catalog-stage catalog-shimmer" />
              <div class="catalog-text">
                <div class="catalog-shimmer mx-auto h-2.5 w-2/3 rounded" />
                <div class="catalog-shimmer mx-auto mt-1.5 h-2 w-1/3 rounded" />
              </div>
            </div>
          </li>
        </template>
      </ul>
      <div ref="sentinel" class="flex h-10 items-center justify-center">
        <v-progress-circular v-if="loading && skins.length" indeterminate size="20" width="2" color="primary" />
        <v-btn v-else-if="failed && skins.length" size="small" variant="text" @click="loadMore">{{ t('userSkin.mosaicaryRetry') }}</v-btn>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Ref } from 'vue'
import UserSkinMosaicaryBanner from '@/components/UserSkinMosaicaryBanner.vue'

interface CatalogSkin {
  id: string
  name: string
  arms: 'classic' | 'slim'
  /** The one name a card carries: the player seen wearing a found skin, or who drew a published one. */
  by: string | null
  png: string
  /** The picture Mosaicary recommends for lists (today the skin worn and turned, 256 px). */
  picture: string
  page: string
}

interface CatalogTag {
  tag: string
  count: number
}

defineProps<{ selectedId: string }>()
const emit = defineEmits<{
  (event: 'select', skin: { id: string; name: string; url: string; slim: boolean }): void
}>()

const { t, locale } = useI18n()
const models = computed(() => [
  { title: t('userSkin.mosaicaryAllModels'), value: '' },
  { title: t('userSkin.classic'), value: 'classic' },
  { title: t('userSkin.slim'), value: 'slim' },
])
const categories = computed(() => [
  { title: t('userSkin.mosaicaryAnyCategory'), value: '' },
  { title: t('userSkin.mosaicaryGirls'), value: 'girls' },
  { title: t('userSkin.mosaicaryBoys'), value: 'boys' },
  { title: t('userSkin.mosaicaryCharacters'), value: 'characters' },
  { title: t('userSkin.mosaicaryCreatures'), value: 'creatures' },
])
const sorts = computed(() => [
  { title: t('userSkin.mosaicaryPopular'), value: 'popular' },
  { title: t('userSkin.mosaicaryNewest'), value: 'new' },
])

const query = ref<string | null>('')
const arms = ref('')
const category = ref('')
const sort = ref('popular')
/** Up to ten tags; `any` finds skins with one of them, `all` only those with every one. */
const MAX_TAGS = 10
const tags = ref<string[]>([])
const tagMode = ref<'any' | 'all'>('any')
const tagItems = ref<{ title: string; value: string; count: number }[]>([])
const skins = ref<CatalogSkin[]>([])
const total = ref(0)
const loading = ref(false)
const failed = ref(false)
/** A new search is on its way: the old results stay, dimmed, until it comes. */
const refreshing = ref(false)
const root = ref<HTMLElement>()
const sentinel = ref<HTMLElement>()

/** Pages are asked for one after another as the list nears its end. */
const PER_PAGE = 24
let page = 0
let pages = 1
let filters = { q: '', arms: '', category: '', sort: 'popular', tag: '', all: false }
let request: AbortController | undefined

interface FilterMenu {
  key: string
  label: string
  icon: string
  model: Ref<string>
  initial: string
  items: Ref<{ title: string; value: string }[]>
}

/**
 * Model, category and order as small buttons that open a list, in one low row: three outlined
 * fields with labels took two rows above the skins. Mosaicary itself is credited once, by the
 * banner over the list; a card carries only `by`.
 */
const menus = computed<FilterMenu[]>(() => [
  { key: 'arms', label: t('userSkin.mosaicaryModel'), icon: 'accessibility_new', model: arms, initial: '', items: models },
  { key: 'category', label: t('userSkin.mosaicaryCategory'), icon: 'category', model: category, initial: '', items: categories },
  { key: 'sort', label: t('userSkin.mosaicarySort'), icon: 'sort', model: sort, initial: 'popular', items: sorts },
])

function titleOf(filter: FilterMenu) {
  return filter.items.value.find(item => item.value === filter.model.value)?.title ?? ''
}

function formatCount(count: number) {
  try {
    return count.toLocaleString(locale.value)
  } catch {
    return String(count)
  }
}

/** Links to the site say they come from XMCL: a launcher sends no referrer of its own. */
function fromXmcl(href: string) {
  const url = new URL(href)
  url.searchParams.set('from', 'xmcl')
  return url.href
}

function isMosaicaryUrl(value: unknown) {
  return typeof value === 'string' && value.startsWith('https://mosaicary.com/')
}

function isSkin(skin: CatalogSkin) {
  return /^[a-z\d]{12}$/i.test(skin.id) && typeof skin.name === 'string' &&
    (skin.by === null || typeof skin.by === 'string') &&
    (skin.arms === 'classic' || skin.arms === 'slim') &&
    isMosaicaryUrl(skin.png) && isMosaicaryUrl(skin.picture) && isMosaicaryUrl(skin.page)
}

/** The tags the catalogue offers, the commonest first: asked for once, when the tab opens. */
async function loadTags() {
  try {
    const response = await fetch('https://mosaicary.com/api/skins/tags?size=64', { credentials: 'omit' })
    if (!response.ok) return
    const result: { tags: CatalogTag[] } = await response.json()
    tagItems.value = result.tags
      .filter(one => typeof one.tag === 'string' && one.tag && Number.isFinite(one.count))
      .map(one => ({ title: one.tag, value: one.tag, count: one.count }))
  } catch {
    // Without the list the field stays empty; the search box still finds skins by tag.
  }
}

async function load(next: number) {
  request?.abort()
  const current = new AbortController()
  request = current
  const params = new URLSearchParams({ size: '64', per: String(PER_PAGE), page: String(next), sort: filters.sort })
  if (filters.q) params.set('q', filters.q)
  if (filters.arms) params.set('arms', filters.arms)
  if (filters.category) params.set('category', filters.category)
  if (filters.tag) params.set('tag', filters.tag)
  if (filters.all) params.set('tags', 'all')
  loading.value = true
  failed.value = false
  try {
    const response = await fetch(`https://mosaicary.com/api/skins?${params}`, { signal: current.signal, credentials: 'omit' })
    if (!response.ok) throw new Error(`Mosaicary HTTP ${response.status}`)
    const result: { skins: CatalogSkin[]; pages: number; total: number } = await response.json()
    if (current.signal.aborted) return
    const fresh = result.skins.filter(isSkin)
    if (next === 1) {
      skins.value = fresh
    } else {
      // With sort=new a skin added meanwhile pushes the next page along by one: skip repeats.
      const seen = new Set(skins.value.map(skin => skin.id))
      skins.value = skins.value.concat(fresh.filter(skin => !seen.has(skin.id)))
    }
    page = next
    pages = result.pages
    total.value = result.total
  } catch {
    if (!current.signal.aborted) {
      failed.value = true
      if (next === 1) {
        skins.value = []
        total.value = 0
      }
    }
  } finally {
    if (!current.signal.aborted) {
      loading.value = false
      refreshing.value = false
      // The page that came may not fill the view yet: keep going while the end is in sight.
      nextTick(fillIfShort)
    }
  }
}

function loadMore() {
  if (loading.value || page >= pages) return
  load(page + 1)
}

function searchNow() {
  clearTimeout(typing)
  filters = {
    q: (query.value || '').trim(),
    arms: arms.value,
    category: category.value,
    sort: sort.value,
    tag: tags.value.join(','),
    all: tagMode.value === 'all' && tags.value.length > 1,
  }
  page = 0
  pages = 1
  refreshing.value = true
  scroller?.scrollTo({ top: 0 })
  load(1)
}

// Typing searches once it pauses, so a word is one request and not one per letter.
let typing: ReturnType<typeof setTimeout> | undefined
watch(query, () => {
  clearTimeout(typing)
  typing = setTimeout(searchNow, 400)
})
watch([arms, category, sort], searchNow)
watch(tags, (chosen) => {
  if (chosen.length > MAX_TAGS) {
    tags.value = chosen.slice(0, MAX_TAGS)
    return
  }
  searchNow()
})
// The mode matters only while two or more tags are chosen.
watch(tagMode, () => {
  if (tags.value.length > 1) searchNow()
})

/** The element the catalogue scrolls in: the dialog's panel, not the window. */
function scrollParent(): HTMLElement | undefined {
  let element = root.value?.parentElement
  while (element) {
    const overflow = getComputedStyle(element).overflowY
    if (overflow === 'auto' || overflow === 'scroll') return element
    element = element.parentElement
  }
  return undefined
}

/** How far below the visible part the next page is asked for. */
const AHEAD_PX = 600
let scroller: HTMLElement | undefined
let observer: IntersectionObserver | undefined

function nearEnd() {
  if (!sentinel.value) return false
  const bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight
  return sentinel.value.getBoundingClientRect().top < bottom + AHEAD_PX
}

function fillIfShort() {
  if (!failed.value && nearEnd()) loadMore()
}

onMounted(() => {
  scroller = scrollParent()
  observer = new IntersectionObserver((entries) => {
    if (entries.some(entry => entry.isIntersecting)) fillIfShort()
  }, { root: scroller ?? null, rootMargin: `0px 0px ${AHEAD_PX}px 0px` })
  if (sentinel.value) observer.observe(sentinel.value)
  searchNow()
  loadTags()
})

onBeforeUnmount(() => {
  clearTimeout(typing)
  observer?.disconnect()
  request?.abort()
})
</script>

<style scoped>
.catalog-filter {
  text-transform: none;
  letter-spacing: normal;
}

.catalog-filter.catalog-filter--set {
  color: rgb(var(--v-theme-primary));
}

.catalog-grid {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 9rem), 1fr));
  gap: 0.75rem;
  margin: 0;
  list-style: none;
}

.catalog-grid--refreshing {
  opacity: 0.5;
  transition: opacity 150ms ease;
}

/*
 * The card is the launcher's own skin card (UserSkinCard.vue): no outline, a faint fill that grows on
 * hover, the primary colour with a ring when chosen, the model as a small pill in the corner. The
 * catalogue then reads as part of the wardrobe rather than a page set into it.
 */
.catalog-card {
  position: relative;
  overflow: hidden;
  border-radius: 0.75rem;
  background: rgba(var(--v-theme-on-surface), 0.03);
  transition: background 0.3s ease, box-shadow 0.3s ease;
}

.catalog-card:hover {
  background: rgba(var(--v-theme-on-surface), 0.07);
}

.catalog-card.catalog-card--selected {
  background: rgba(var(--v-theme-primary), 0.1);
  box-shadow: inset 0 0 0 1.5px rgba(var(--v-theme-primary), 0.5);
}

.catalog-choice {
  display: flex;
  width: 100%;
  flex-direction: column;
  border: 0;
  border-radius: 0.75rem;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.catalog-choice:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: -2px;
}

/*
 * The skin worn and turned, as Mosaicary draws it for lists (256 px square). The figure takes the
 * middle 46% of that square's width and 90% of its height, so the stage is three wide to four high
 * and the empty sides are cut: the figure fills the card from head to feet.
 */
.catalog-stage {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 3 / 4;
  overflow: hidden;
}

.catalog-picture {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.3));
  transform: scale(1.04);
  transition: transform 0.4s cubic-bezier(0.25, 0.8, 0.25, 1);
}

.catalog-card:hover .catalog-picture {
  transform: scale(1.1);
}

.catalog-pill {
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  padding: 1px 0.375rem;
  border-radius: 0.375rem;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.025em;
  text-transform: uppercase;
}

.catalog-pill--slim {
  background: rgb(168 85 247 / 0.2);
  color: rgb(216 180 254);
}

.catalog-text {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
  padding: 0.375rem 0.625rem 0.625rem;
  text-align: center;
}

.catalog-name,
.catalog-by {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.catalog-name {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  opacity: 0.88;
}

.catalog-by {
  font-size: 11px;
  line-height: 1.3;
  opacity: 0.5;
}

.catalog-check {
  position: absolute;
  top: 0.5rem;
  left: 0.5rem;
  display: flex;
  width: 1.25rem;
  height: 1.25rem;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background: rgb(var(--v-theme-primary));
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  pointer-events: none;
}

.catalog-mode .v-btn {
  min-width: 0;
  padding: 0 0.625rem;
  text-transform: none;
}

.catalog-card--placeholder {
  pointer-events: none;
}

.catalog-shimmer {
  background: rgba(var(--v-theme-on-surface), 0.08);
  animation: catalog-pulse 1.2s ease-in-out infinite;
}

@keyframes catalog-pulse {
  50% {
    opacity: 0.45;
  }
}

@media (prefers-reduced-motion: reduce) {
  .catalog-shimmer {
    animation: none;
  }

  .catalog-picture {
    transition: none;
  }

  .catalog-card:hover .catalog-picture {
    transform: scale(1.04);
  }
}
</style>
