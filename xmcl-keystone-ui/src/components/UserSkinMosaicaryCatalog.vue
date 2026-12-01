<template>
  <div ref="root" class="flex flex-col gap-2 py-2">
    <div class="flex flex-wrap items-center gap-2">
      <v-text-field
        v-model="query"
        class="min-w-48 flex-1"
        :label="t('userSkin.mosaicarySearch')"
        prepend-inner-icon="search"
        density="compact"
        variant="outlined"
        clearable
        hide-details
        @keydown.enter.prevent="searchNow"
      />
      <v-select v-model="arms" class="flex-[0_0_10.5rem]" :items="models" :label="t('userSkin.mosaicaryModel')" density="compact" variant="outlined" hide-details />
      <v-select v-model="sort" class="flex-[0_0_10.5rem]" :items="sorts" :label="t('userSkin.mosaicarySort')" density="compact" variant="outlined" hide-details />
    </div>
    <div class="flex items-center justify-between gap-3 text-xs">
      <a class="text-primary hover:underline" :href="fromXmcl('https://mosaicary.com/skins')" target="_blank" rel="noopener noreferrer">{{ t('userSkin.mosaicarySource') }}</a>
      <span v-if="total > 0" class="tabular-nums opacity-60">{{ t('userSkin.mosaicaryCount', { count: formatCount(total) }) }}</span>
    </div>
    <div :aria-busy="loading">
      <v-alert v-if="failed && !skins.length" type="error" variant="tonal" density="compact">
        {{ t('userSkin.mosaicaryFailed') }}
        <template #append>
          <v-btn size="small" variant="text" @click="searchNow">{{ t('userSkin.mosaicaryRetry') }}</v-btn>
        </template>
      </v-alert>
      <p v-else-if="!loading && !skins.length" role="status" class="py-4 text-center text-sm opacity-70">{{ t('userSkin.noSkinsFound') }}</p>
      <ul v-if="skins.length || loading" class="catalog-grid grid gap-2 p-1" :class="{ 'catalog-grid--refreshing': refreshing && skins.length }">
        <li v-for="skin in skins" :key="skin.id" class="catalog-card min-w-0 rounded-lg" :class="{ 'catalog-card--selected': selectedId === skin.id }">
          <button
            type="button"
            class="catalog-choice relative flex w-full flex-col items-center gap-0.5 rounded-lg px-2 pt-2 text-center"
            :aria-pressed="selectedId === skin.id"
            @click="emit('select', { id: skin.id, name: skin.name, url: skin.png, slim: skin.arms === 'slim' })"
          >
            <v-icon v-if="selectedId === skin.id" class="absolute end-2 top-2" color="primary" size="18" aria-hidden="true">check_circle</v-icon>
            <img :src="skin.render" alt="" width="256" height="256" loading="lazy" decoding="async" draggable="false" class="catalog-picture">
            <span class="max-w-full truncate text-sm font-semibold" :title="skin.name">{{ skin.name }}</span>
          </button>
          <a :href="fromXmcl(skin.page)" target="_blank" rel="noopener noreferrer" class="catalog-credit block truncate px-2 pb-2 text-center text-xs" :title="credit(skin)">{{ credit(skin) }}</a>
        </li>
        <template v-if="loading && !skins.length">
          <li v-for="n in 12" :key="`placeholder-${n}`" class="catalog-card catalog-card--placeholder rounded-lg" aria-hidden="true">
            <div class="catalog-picture catalog-shimmer mx-auto mt-2 rounded" />
            <div class="catalog-shimmer mx-auto mt-2 h-3 w-3/4 rounded" />
            <div class="catalog-shimmer mx-auto mb-3 mt-2 h-2 w-1/2 rounded" />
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
interface CatalogSkin {
  id: string
  name: string
  arms: 'classic' | 'slim'
  png: string
  render: string
  page: string
  found: boolean
  author: { name: string } | null
  publisher: { name: string } | null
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
const sorts = computed(() => [
  { title: t('userSkin.mosaicaryPopular'), value: 'popular' },
  { title: t('userSkin.mosaicaryNewest'), value: 'new' },
])

const query = ref<string | null>('')
const arms = ref('')
const sort = ref('popular')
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
let filters = { q: '', arms: '', sort: 'popular' }
let request: AbortController | undefined

function credit(skin: CatalogSkin) {
  // A skin found on a player names nobody: its publisher is the site's own account, not who drew it.
  if (skin.found) return t('userSkin.mosaicaryFound')
  const name = skin.author?.name || skin.publisher?.name
  return name ? t('userSkin.mosaicaryAuthor', { author: name }) : t('userSkin.mosaicarySource')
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
    (skin.arms === 'classic' || skin.arms === 'slim') &&
    isMosaicaryUrl(skin.png) && isMosaicaryUrl(skin.render) && isMosaicaryUrl(skin.page)
}

async function load(next: number) {
  request?.abort()
  const current = new AbortController()
  request = current
  const params = new URLSearchParams({ size: '64', per: String(PER_PAGE), page: String(next), sort: filters.sort })
  if (filters.q) params.set('q', filters.q)
  if (filters.arms) params.set('arms', filters.arms)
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
  filters = { q: (query.value || '').trim(), arms: arms.value, sort: sort.value }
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
watch([arms, sort], searchNow)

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
})

onBeforeUnmount(() => {
  clearTimeout(typing)
  observer?.disconnect()
  request?.abort()
})
</script>

<style scoped>
.catalog-grid {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 8.5rem), 1fr));
  margin: 0;
  list-style: none;
}

.catalog-grid--refreshing {
  opacity: 0.5;
  transition: opacity 150ms ease;
}

.catalog-card {
  border: 1px solid rgba(var(--v-theme-on-surface), 0.1);
  transition: background-color 150ms ease, border-color 150ms ease;
}

.catalog-card:hover {
  background: rgba(var(--v-theme-on-surface), 0.04);
}

.catalog-card.catalog-card--selected {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.1);
}

.catalog-card .catalog-choice {
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.catalog-choice:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: -2px;
}

/* The skin worn and turned, as Mosaicary draws it for lists: 256 px, shown at most at 96. */
.catalog-picture {
  width: 100%;
  max-width: 6rem;
  height: auto;
  aspect-ratio: 1;
  object-fit: contain;
}

.catalog-credit {
  color: rgba(var(--v-theme-on-surface), 0.6);
  text-decoration: none;
}

.catalog-credit:hover,
.catalog-credit:focus-visible {
  color: rgb(var(--v-theme-primary));
  text-decoration: underline;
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
}
</style>
