<template>
  <v-dialog
    :model-value="modelValue"
    max-width="1160"
    width="92vw"
    scrollable
    :persistent="!!installingKey"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="community-themes-dialog pb-2">
      <v-toolbar density="compact" color="transparent" class="pt-2 px-2">
        <v-icon color="primary" class="ml-4 mr-2">palette</v-icon>
        <v-toolbar-title>{{ t('setting.communityThemes.title') }}</v-toolbar-title>
        <v-spacer />
        <v-btn
          variant="text"
          size="small"
          prepend-icon="folder_zip"
          :disabled="!!installingKey"
          @click="onExportZip"
        >
          {{ t('setting.themeExportZip') }}
        </v-btn>
        <v-btn
          variant="text"
          size="small"
          prepend-icon="open_in_new"
          :href="SUBMIT_URL"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ t('setting.communityThemes.submit') }}
        </v-btn>
        <v-btn
          icon="refresh"
          variant="text"
          size="small"
          rounded="pill"
          :loading="loading"
          :aria-label="t('shared.refresh')"
          :disabled="!!installingKey"
          @click="loadCatalog"
        />
        <v-btn
          icon="close"
          :aria-label="t('shared.close')"
          variant="text"
          size="small"
          rounded="pill"
          :disabled="!!installingKey"
          @click="emit('update:modelValue', false)"
        />
      </v-toolbar>

      <v-divider class="mx-4" />

      <v-alert
        v-if="errorMessage"
        type="error"
        variant="tonal"
        density="compact"
        class="mx-4 mt-3 flex-shrink-0"
        closable
        @click:close="errorMessage = ''"
      >
        {{ errorMessage }}
      </v-alert>

      <v-card-text class="pa-4">
        <div class="flex flex-col gap-3 mb-4">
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
              <v-btn value="ascending" size="small">
                {{ t('setting.communityThemes.sortAscending') }}
              </v-btn>
              <v-btn value="descending" size="small">
                {{ t('setting.communityThemes.sortDescending') }}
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

        <div
          v-if="loading && themes.length === 0"
          class="flex flex-col items-center justify-center py-12 gap-3"
        >
          <v-progress-circular indeterminate color="primary" />
          <div class="text-caption text-medium-emphasis">
            {{ t('setting.communityThemes.loading') }}
          </div>
        </div>

        <div v-else-if="visibleThemes.length === 0" class="text-center py-12 text-medium-emphasis">
          {{
            themes.length === 0
              ? t('setting.communityThemes.empty')
              : t('setting.communityThemes.noMatch')
          }}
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
                :aria-label="theme.name"
                @keydown.space.prevent="openLightbox(theme)"
                @click="openLightbox(theme)"
                @keydown.enter.prevent="openLightbox(theme)"
              >
                <img
                  class="preview-image"
                  loading="lazy"
                  :src="getActivePreview(theme)"
                  :alt="theme.name"
                  @error="retryPreview"
                />
                <div class="preview-zoom-badge">
                  <v-icon size="18">zoom_in</v-icon>
                </div>
              </div>
              <div v-if="getPreviewList(theme).length > 1" class="flex gap-1.5 pa-2 bg-black/50">
                <button
                  v-for="(src, idx) in getPreviewList(theme)"
                  :key="src"
                  type="button"
                  class="thumb-btn"
                  :class="{ active: getActivePreviewIndex(theme) === idx }"
                  @click="setActivePreview(theme, idx)"
                >
                  <img loading="lazy" :src="src" :alt="theme.name" @error="retryPreview" />
                </button>
              </div>
            </div>

            <v-card-text class="flex flex-col flex-1 gap-2">
              <div class="text-subtitle-1 font-weight-bold">{{ theme.name }}</div>

              <div class="text-caption text-medium-emphasis flex flex-wrap items-center gap-2">
                <span>{{ theme.author }}</span>
                <span>·</span>
                <span>{{ formatBytes(theme.bytes) }}</span>
                <span
                  v-if="downloadCounts[getKey(theme)] !== undefined"
                  class="inline-flex items-center gap-1"
                >
                  <v-icon size="14">download</v-icon>
                  {{
                    t('setting.communityThemes.downloads', { count: downloadCounts[getKey(theme)] })
                  }}
                </span>
              </div>

              <div class="text-body-2 text-medium-emphasis flex-1">
                {{ theme.description }}
              </div>

              <div class="flex flex-wrap gap-1 pt-1">
                <v-chip v-for="tag in theme.tags" :key="tag" size="x-small" variant="outlined">
                  {{ tag }}
                </v-chip>
                <v-chip
                  v-for="media in theme.mediaTypes || []"
                  :key="media"
                  size="x-small"
                  color="primary"
                  variant="tonal"
                >
                  {{ media }}
                </v-chip>
                <v-chip v-if="theme.hasCustomCss" size="x-small" color="primary" variant="tonal">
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
                :disabled="!!installingKey || loading"
                prepend-icon="download"
                @click="pending = theme"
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

  <v-dialog :model-value="!!pending" max-width="440" @update:model-value="pending = null">
    <v-card v-if="pending" class="pt-1">
      <v-card-title class="position-relative text-center text-base font-bold tracking-tight py-4">
        <v-avatar size="32" color="primary" class="title-icon" variant="tonal">
          <v-icon>palette</v-icon>
        </v-avatar>
        {{ t('setting.themeStore.loadConfirmTitle') }}
      </v-card-title>

      <v-divider class="mx-4" />

      <v-card-text>
        <strong class="d-block text-center">{{ pending.name }} · {{ pending.version }}</strong>

        <p>{{ t('setting.themeStore.loadConfirmMessage') }}</p>

        <v-alert v-if="pending.hasCustomCss" type="warning" variant="tonal" class="mt-3">
          {{ t('setting.customCss.warning') }}
        </v-alert>
      </v-card-text>

      <v-divider class="mx-4" />

      <v-card-actions>
        <v-spacer />

        <v-btn class="px-4" @click="pending = null">{{ t('shared.cancel') }}</v-btn>
        <v-btn color="primary" variant="tonal" class="px-4" @click="onInstall(pending)">
          {{
            isInstalled(pending)
              ? t('setting.communityThemes.reapply')
              : t('setting.communityThemes.install')
          }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <v-dialog
    :model-value="lightbox !== null"
    max-width="1280"
    width="94vw"
    @update:model-value="
      (v) => {
        if (!v) closeLightbox()
      }
    "
  >
    <v-card v-if="lightbox" class="overflow-hidden">
      <v-toolbar density="compact" color="transparent" class="pt-2 px-2">
        <v-toolbar-title class="text-subtitle-1">
          {{ lightbox.theme.name }}
          <span
            v-if="getPreviewList(lightbox.theme).length > 1"
            class="text-caption text-medium-emphasis ml-2"
          >
            {{ lightbox.index + 1 }} / {{ getPreviewList(lightbox.theme).length }}
          </span>
        </v-toolbar-title>
        <v-spacer />
        <v-btn
          icon="close"
          :aria-label="t('shared.close')"
          variant="text"
          size="small"
          rounded="pill"
          @click="closeLightbox"
        />
      </v-toolbar>
      <v-divider class="mx-4" />
      <div class="lightbox-stage">
        <v-btn
          v-if="getPreviewList(lightbox.theme).length > 1"
          icon="chevron_left"
          :aria-label="t('shared.previous')"
          variant="tonal"
          class="lightbox-nav-btn left"
          @click="stepLightbox(-1)"
        />
        <img
          :src="getPreviewList(lightbox.theme)[lightbox.index]"
          :alt="lightbox.theme.name"
          class="lightbox-image"
          @error="retryPreview"
        />
        <v-btn
          v-if="getPreviewList(lightbox.theme).length > 1"
          icon="chevron_right"
          :aria-label="t('shared.next')"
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
import { CommunityTheme, ThemeServiceKey } from '@xmcl/runtime-api'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const SUBMIT_URL = 'https://github.com/Voxelum/theme-xmcl/issues/new?template=theme-submission.yml'

type SortMode = 'ascending' | 'descending' | 'downloads'

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
}>()

const { t } = useI18n()
const { exportTheme, getCommunityThemes, getCommunityThemeDownloads, installCommunityTheme } =
  useService(ThemeServiceKey)
const { storedThemes, saveCurrentTheme, applyTheme, refreshStoredThemes } = injection(kTheme)
const pending = ref<CommunityTheme | null>(null)
const themes = ref<CommunityTheme[]>([])
const loading = ref(false)
const errorMessage = ref('')
const query = ref('')
const selectedTag = ref('')
const sortBy = ref<SortMode>('ascending')
const installingKey = ref('')
const activePreviews = ref<Record<string, number>>({})
const downloadCounts = ref<Record<string, number>>({})
const lightbox = ref<{ theme: CommunityTheme; index: number } | null>(null)

const tags = computed(() => [...new Set(themes.value.flatMap((theme) => theme.tags))].sort())

const visibleThemes = computed(() => {
  const q = query.value?.trim().toLowerCase()
  return themes.value
    .filter((theme) => {
      if (selectedTag.value && !theme.tags.includes(selectedTag.value)) return false
      return (
        !q ||
        [theme.name, theme.author, theme.description, ...theme.tags].some((text) =>
          text.toLowerCase().includes(q),
        )
      )
    })
    .sort((a, b) => {
      if (sortBy.value === 'downloads') {
        const diff =
          (downloadCounts.value[getKey(b)] ?? -1) - (downloadCounts.value[getKey(a)] ?? -1)
        if (diff) return diff
      }
      return a.name.localeCompare(b.name) * (sortBy.value === 'descending' ? -1 : 1)
    })
})

function getKey(theme: CommunityTheme): string {
  return `${theme.id}@${theme.version}`
}

const previews = ref<Record<string, string>>({})
const pendingPreviews = new Set<string>()

// Match the runtime repository fallback when the raw GitHub domain is unavailable.
async function retryPreview(event: Event) {
  const src = (event.target as HTMLImageElement).src
  const prefix = 'https://raw.githubusercontent.com/Voxelum/theme-xmcl/main/'
  if (!src.startsWith(prefix) || pendingPreviews.has(src)) return
  pendingPreviews.add(src)
  const current = request
  try {
    const response = await fetch(
      `https://api.github.com/repos/Voxelum/theme-xmcl/contents/${src.slice(prefix.length)}?ref=main`,
      {
        headers: { accept: 'application/vnd.github.raw+json' },
        signal: AbortSignal.timeout(60_000),
        redirect: 'error',
      },
    )
    if (!response.ok) return
    const image = await response.blob()
    if (current === request)
      previews.value[src] = URL.createObjectURL(image.slice(0, image.size, 'image/png'))
  } catch {
    // The image alt text remains available when both hosts are unreachable.
  } finally {
    pendingPreviews.delete(src)
  }
}

function resetPreviews() {
  for (const url of Object.values(previews.value)) URL.revokeObjectURL(url)
  previews.value = {}
}

function getPreviewList(theme: CommunityTheme): string[] {
  const urls = theme.previewUrls?.length ? theme.previewUrls : [theme.previewUrl]
  return urls.map((url) => previews.value[url] || url)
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

let request = 0
async function loadCatalog() {
  if (loading.value || installingKey.value) return
  loading.value = true
  errorMessage.value = ''
  const current = ++request
  try {
    themes.value = await getCommunityThemes()
    resetPreviews()
    activePreviews.value = {}
    if (!tags.value.includes(selectedTag.value)) selectedTag.value = ''
    downloadCounts.value = {}
    getCommunityThemeDownloads()
      .then((counts) => {
        if (current === request) downloadCounts.value = counts
      })
      .catch(() => {})
  } catch {
    errorMessage.value = t('setting.communityThemes.loadFailed')
  } finally {
    loading.value = false
  }
}

async function onInstall(theme: CommunityTheme) {
  pending.value = null
  const key = getKey(theme)
  installingKey.value = key
  errorMessage.value = ''
  try {
    const { data, downloaded } = await installCommunityTheme(key)
    applyTheme(data)
    await refreshStoredThemes()
    if (downloaded && downloadCounts.value[key] !== undefined) downloadCounts.value[key]++
  } catch {
    errorMessage.value = t('setting.communityThemes.installFailed')
  } finally {
    installingKey.value = ''
  }
}

async function onExportZip() {
  try {
    const result = await windowController.showSaveDialog({
      title: t('setting.themeExportZip'),
      defaultPath: 'theme.zip',
      filters: [{ name: 'zip', extensions: ['zip'] }],
    })
    if (!result.filePath) return
    await saveCurrentTheme()
    await exportTheme(/\.zip$/i.test(result.filePath) ? result.filePath : `${result.filePath}.zip`)
  } catch {
    errorMessage.value = t('shared.failed')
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
  request++
  resetPreviews()
  window.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped>
.preview-image {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
}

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

.title-icon {
  position: absolute;
  left: 16px;
  top: 50%;
  transform: translateY(-50%);
}

.lightbox-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  min-height: 0;
}

.lightbox-image {
  max-width: 100%;
  max-height: calc(100vh - 140px);
  object-fit: contain;
  display: block;
}

.lightbox-nav-btn {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 2;
  -webkit-backdrop-filter: blur(var(--surface-blur));
  backdrop-filter: blur(var(--surface-blur));
}

.lightbox-nav-btn.left {
  left: 24px;
}

.lightbox-nav-btn.right {
  right: 24px;
}
</style>
