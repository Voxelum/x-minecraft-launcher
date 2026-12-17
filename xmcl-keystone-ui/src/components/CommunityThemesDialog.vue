<template>
  <v-dialog
    :model-value="modelValue"
    max-width="1160"
    width="92vw"
    scrollable
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="community-themes-dialog">
      <v-toolbar density="compact" color="transparent">
        <v-icon class="ml-4 mr-2">palette</v-icon>
        <v-toolbar-title>{{ t('setting.communityThemes.title') }}</v-toolbar-title>
        <v-spacer />
        <v-btn
          variant="text"
          size="small"
          prepend-icon="folder_zip"
          @click="onExportZip"
        >
          {{ t('setting.communityThemes.exportZip') }}
        </v-btn>
        <v-btn
          variant="text"
          size="small"
          prepend-icon="open_in_new"
          @click="openSubmitPage"
        >
          {{ t('setting.communityThemes.submit') }}
        </v-btn>
        <v-btn
          icon="refresh"
          variant="text"
          size="small"
          :loading="loading"
          @click="loadCatalog"
        />
        <v-btn
          icon="close"
          variant="text"
          size="small"
          @click="emit('update:modelValue', false)"
        />
      </v-toolbar>

      <v-divider />

      <div class="px-4 pt-4 pb-2 flex flex-col gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <v-text-field
            v-model="query"
            density="compact"
            variant="outlined"
            hide-details
            clearable
            prepend-inner-icon="search"
            :placeholder="t('setting.communityThemes.searchPlaceholder')"
            class="flex-1 min-w-[240px]"
          />
          <v-btn-toggle
            v-model="sortBy"
            mandatory
            density="compact"
            color="primary"
            variant="outlined"
          >
            <v-btn value="newest" size="small" prepend-icon="schedule">
              {{ t('setting.communityThemes.sortNewest') }}
            </v-btn>
            <v-btn value="oldest" size="small" prepend-icon="history">
              {{ t('setting.communityThemes.sortOldest') }}
            </v-btn>
            <v-btn value="downloads" size="small" prepend-icon="trending_up">
              {{ t('setting.communityThemes.sortDownloads') }}
            </v-btn>
          </v-btn-toggle>
        </div>

        <div v-if="tags.length > 0" class="flex flex-wrap gap-1.5">
          <v-chip
            size="small"
            :variant="selectedTag === '' ? 'flat' : 'outlined'"
            :color="selectedTag === '' ? 'primary' : undefined"
            @click="selectedTag = ''"
          >
            {{ t('setting.communityThemes.allTags') }}
          </v-chip>
          <v-chip
            v-for="tag in tags"
            :key="tag"
            size="small"
            :variant="selectedTag === tag ? 'flat' : 'outlined'"
            :color="selectedTag === tag ? 'primary' : undefined"
            @click="selectedTag = selectedTag === tag ? '' : tag"
          >
            {{ tag }}
          </v-chip>
        </div>
      </div>

      <v-card-text class="pa-4" style="min-height: 440px; max-height: 76vh">
        <v-alert
          v-if="errorMessage"
          type="error"
          variant="tonal"
          density="compact"
          class="mb-4"
          closable
          @click:close="errorMessage = ''"
        >
          {{ errorMessage }}
        </v-alert>

        <div v-if="loading && themes.length === 0" class="flex flex-col items-center justify-center py-12 gap-3">
          <v-progress-circular indeterminate color="primary" />
          <div class="text-caption text-medium-emphasis">{{ t('setting.communityThemes.loading') }}</div>
        </div>

        <div v-else-if="visibleThemes.length === 0" class="text-center py-12 text-medium-emphasis">
          {{ themes.length === 0 ? t('setting.communityThemes.empty') : t('setting.communityThemes.noMatch') }}
        </div>

        <div v-else class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <v-card
            v-for="theme in visibleThemes"
            :key="getKey(theme)"
            variant="outlined"
            class="flex flex-col overflow-hidden"
          >
            <div class="relative bg-black/40">
              <div
                class="preview-clickable"
                role="button"
                tabindex="0"
                @click="openLightbox(theme)"
                @keydown.enter.prevent="openLightbox(theme)"
              >
                <v-img
                  :src="getActivePreview(theme)"
                  :aspect-ratio="16 / 9"
                  cover
                />
                <div class="preview-zoom-badge">
                  <v-icon size="18">zoom_in</v-icon>
                </div>
              </div>
              <div
                v-if="getPreviewList(theme).length > 1"
                class="flex gap-1.5 pa-2 bg-black/50"
              >
                <button
                  v-for="(src, idx) in getPreviewList(theme)"
                  :key="src"
                  type="button"
                  class="thumb-btn"
                  :class="{ active: getActivePreviewIndex(theme) === idx }"
                  @click="setActivePreview(theme, idx)"
                >
                  <img :src="src" :alt="theme.name" />
                </button>
              </div>
            </div>

            <v-card-text class="flex flex-col flex-1 gap-2">
              <div class="text-subtitle-1 font-weight-bold">{{ theme.name }}</div>

              <div class="text-caption text-medium-emphasis flex flex-wrap items-center gap-2">
                <span>{{ theme.author }}</span>
                <span>·</span>
                <span>{{ formatBytes(theme.bytes) }}</span>
                <span>·</span>
                <span class="inline-flex items-center gap-1">
                  <v-icon size="14">download</v-icon>
                  {{ t('setting.communityThemes.downloads', { count: getDownloadCount(theme) }) }}
                </span>
              </div>

              <div class="text-body-2 text-medium-emphasis flex-1">
                {{ theme.description }}
              </div>

              <div class="flex flex-wrap gap-1 pt-1">
                <v-chip
                  v-for="tag in theme.tags"
                  :key="tag"
                  size="x-small"
                  variant="outlined"
                >
                  {{ tag }}
                </v-chip>
                <v-chip
                  v-for="media in (theme.mediaTypes || [])"
                  :key="media"
                  size="x-small"
                  color="primary"
                  variant="tonal"
                >
                  {{ media }}
                </v-chip>
                <v-chip
                  v-if="theme.hasCustomCss"
                  size="x-small"
                  color="primary"
                  variant="tonal"
                >
                  css
                </v-chip>
              </div>
            </v-card-text>

            <v-card-actions class="px-4 pb-3 pt-0">
              <v-btn
                block
                color="primary"
                variant="flat"
                :loading="installingKey === getKey(theme)"
                :disabled="installingKey !== ''"
                prepend-icon="download"
                @click="onInstall(theme)"
              >
                {{
                  isInstalled(theme)
                    ? t('setting.communityThemes.reapply')
                    : t('setting.communityThemes.install')
                }}
              </v-btn>
            </v-card-actions>
          </v-card>
        </div>
      </v-card-text>
    </v-card>
  </v-dialog>

  <v-dialog
    :model-value="lightbox !== null"
    max-width="1280"
    width="94vw"
    @update:model-value="(v) => { if (!v) closeLightbox() }"
  >
    <v-card v-if="lightbox" class="overflow-hidden">
      <v-toolbar density="compact" color="transparent">
        <v-toolbar-title class="text-subtitle-1">
          {{ lightbox.theme.name }}
          <span v-if="getPreviewList(lightbox.theme).length > 1" class="text-caption text-medium-emphasis ml-2">
            {{ lightbox.index + 1 }} / {{ getPreviewList(lightbox.theme).length }}
          </span>
        </v-toolbar-title>
        <v-spacer />
        <v-btn
          icon="close"
          variant="text"
          size="small"
          @click="closeLightbox"
        />
      </v-toolbar>
      <v-divider />
      <div class="lightbox-stage">
        <v-btn
          v-if="getPreviewList(lightbox.theme).length > 1"
          icon="chevron_left"
          variant="tonal"
          class="lightbox-nav-btn left"
          @click="stepLightbox(-1)"
        />
        <img
          :src="getPreviewList(lightbox.theme)[lightbox.index]"
          :alt="lightbox.theme.name"
          class="lightbox-image"
        />
        <v-btn
          v-if="getPreviewList(lightbox.theme).length > 1"
          icon="chevron_right"
          variant="tonal"
          class="lightbox-nav-btn right"
          @click="stepLightbox(1)"
        />
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { useService } from '@/composables/service'
import { kTheme } from '@/composables/theme'
import { injection } from '@/util/inject'
import { BaseServiceKey, CommunityTheme, ThemeServiceKey } from '@xmcl/runtime-api'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const SUBMIT_URL = 'https://github.com/Voxelum/theme-xmcl/issues/new?template=theme-submission.yml'
const LOCAL_COUNTS_KEY = 'xmcl_community_theme_downloads_v1'

type SortMode = 'newest' | 'oldest' | 'downloads'

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
}>()

const { t } = useI18n()
const { openInBrowser } = useService(BaseServiceKey)
const { exportTheme } = useService(ThemeServiceKey)
const { storedThemes, getCommunityThemes, getCommunityThemeDownloads, installFromCommunity } = injection(kTheme)

const themes = ref<CommunityTheme[]>([])
const loading = ref(false)
const errorMessage = ref('')
const query = ref('')
const selectedTag = ref('')
const sortBy = ref<SortMode>('newest')
const installingKey = ref('')
const activePreviews = ref<Record<string, number>>({})
const downloadCounts = ref<Record<string, number>>({})
const lightbox = ref<{ theme: CommunityTheme; index: number } | null>(null)

const tags = computed(() => [...new Set(themes.value.flatMap((theme) => theme.tags))].sort())

const visibleThemes = computed(() => {
  const q = query.value.trim().toLowerCase()
  const indexed = themes.value
    .map((theme, index) => ({ theme, index }))
    .filter(({ theme }) => {
      if (selectedTag.value && !theme.tags.includes(selectedTag.value)) return false
      if (!q) return true
      return (
        theme.name.toLowerCase().includes(q)
        || theme.author.toLowerCase().includes(q)
        || theme.description.toLowerCase().includes(q)
        || theme.tags.some((tag) => tag.toLowerCase().includes(q))
      )
    })

  if (sortBy.value === 'downloads') {
    indexed.sort((a, b) => {
      const diff = (downloadCounts.value[getKey(b.theme)] || 0) - (downloadCounts.value[getKey(a.theme)] || 0)
      return diff !== 0 ? diff : b.index - a.index
    })
  } else if (sortBy.value === 'newest') {
    indexed.sort((a, b) => b.index - a.index)
  } else {
    indexed.sort((a, b) => a.index - b.index)
  }

  return indexed.map((item) => item.theme)
})

function getKey(theme: CommunityTheme): string {
  return `${theme.id}@${theme.version}`
}

function getPreviewList(theme: CommunityTheme): string[] {
  return theme.previewUrls && theme.previewUrls.length ? theme.previewUrls : [theme.previewUrl]
}

function getActivePreviewIndex(theme: CommunityTheme): number {
  return activePreviews.value[getKey(theme)] || 0
}

function getActivePreview(theme: CommunityTheme): string {
  const list = getPreviewList(theme)
  return list[getActivePreviewIndex(theme)] || list[0]
}

function setActivePreview(theme: CommunityTheme, index: number) {
  activePreviews.value[getKey(theme)] = index
}

function openLightbox(theme: CommunityTheme) {
  lightbox.value = { theme, index: getActivePreviewIndex(theme) }
}

function closeLightbox() {
  lightbox.value = null
}

function stepLightbox(delta: number) {
  if (!lightbox.value) return
  const list = getPreviewList(lightbox.value.theme)
  const next = (lightbox.value.index + delta + list.length) % list.length
  lightbox.value = { theme: lightbox.value.theme, index: next }
}

function onKeydown(event: KeyboardEvent) {
  if (!lightbox.value) return
  if (event.key === 'ArrowRight') stepLightbox(1)
  else if (event.key === 'ArrowLeft') stepLightbox(-1)
  else if (event.key === 'Escape') closeLightbox()
}

function isInstalled(theme: CommunityTheme): boolean {
  const storeName = `${theme.id}-${theme.version}`
  return storedThemes.value.some((item) => item.name === storeName)
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function readLocalCounts(): Record<string, number> {
  try {
    const raw = localStorage.getItem(LOCAL_COUNTS_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeLocalCounts(counts: Record<string, number>) {
  try {
    localStorage.setItem(LOCAL_COUNTS_KEY, JSON.stringify(counts))
  } catch {
  }
}

function getDownloadCount(theme: CommunityTheme): number {
  return downloadCounts.value[getKey(theme)] || 0
}

async function loadDownloadCounts(list: CommunityTheme[]) {
  const local = readLocalCounts()
  const fallback: Record<string, number> = {}
  for (const theme of list) {
    const key = getKey(theme)
    fallback[key] = local[key] || 0
  }
  downloadCounts.value = fallback
  if (!list.length) return
  try {
    const remote = await getCommunityThemeDownloads(list.map(getKey))
    if (Object.keys(remote).length > 0) {
      const next: Record<string, number> = {}
      for (const theme of list) {
        const key = getKey(theme)
        next[key] = Number(remote[key]) || 0
      }
      downloadCounts.value = next
      writeLocalCounts(next)
    }
  } catch {
  }
}

async function loadCatalog() {
  loading.value = true
  errorMessage.value = ''
  try {
    themes.value = await getCommunityThemes()
    loadDownloadCounts(themes.value)
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : t('setting.communityThemes.loadFailed')
  } finally {
    loading.value = false
  }
}

async function onInstall(theme: CommunityTheme) {
  const key = getKey(theme)
  installingKey.value = key
  errorMessage.value = ''
  try {
    await installFromCommunity(theme)
    const next = {
      ...downloadCounts.value,
      [key]: (downloadCounts.value[key] || 0) + 1,
    }
    downloadCounts.value = next
    writeLocalCounts(next)
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : t('setting.communityThemes.installFailed')
  } finally {
    installingKey.value = ''
  }
}

function openSubmitPage() {
  openInBrowser(SUBMIT_URL)
}

async function onExportZip() {
  const result = await windowController.showSaveDialog({
    title: t('setting.themeExportZip'),
    filters: [
      {
        name: 'zip',
        extensions: ['zip'],
      },
    ],
  })
  if (result.filePath) {
    const target = result.filePath.toLowerCase().endsWith('.zip') ? result.filePath : `${result.filePath}.zip`
    await exportTheme(target)
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (open && themes.value.length === 0 && !loading.value) {
      loadCatalog()
    }
  },
)

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped>
.preview-clickable {
  position: relative;
  cursor: zoom-in;
}

.preview-zoom-badge {
  position: absolute;
  right: 8px;
  bottom: 8px;
  width: 30px;
  height: 30px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.65);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.16s ease;
}

.preview-clickable:hover .preview-zoom-badge {
  opacity: 1;
}

.thumb-btn {
  width: 56px;
  height: 32px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 4px;
  overflow: hidden;
  cursor: pointer;
  opacity: 0.7;
  background: transparent;
}

.thumb-btn.active {
  border-color: rgb(var(--v-theme-primary));
  opacity: 1;
}

.thumb-btn img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.lightbox-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #0a0a0a;
  padding: 16px;
  min-height: 320px;
}

.lightbox-image {
  max-width: 100%;
  max-height: 78vh;
  object-fit: contain;
  display: block;
}

.lightbox-nav-btn {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 2;
}

.lightbox-nav-btn.left {
  left: 16px;
}

.lightbox-nav-btn.right {
  right: 16px;
}
</style>
