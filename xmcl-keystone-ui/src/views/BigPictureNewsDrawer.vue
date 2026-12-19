<template>
  <v-dialog
    :model-value="modelValue"
    max-width="960"
    content-class="elevation-0"
    transition="dialog-transition"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="bp-subpage-card !m-0 !p-6 max-h-[86vh] flex flex-col overflow-hidden">
      <div class="flex items-center justify-between gap-3 pb-4 border-b border-[var(--color-border)] flex-wrap">
        <div class="flex items-center gap-3">
          <div class="w-11 h-11 rounded-2xl bg-primary/20 flex items-center justify-center">
            <v-icon size="24" color="primary">article</v-icon>
          </div>
          <div>
            <h2 class="text-xl font-black text-white">{{ t('news.name') }}</h2>
            <div class="text-xs text-white/60">{{ t('bigPicture.newsSubtitle') }}</div>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <button
            v-for="tab in sourceTabs"
            :key="tab.id"
            type="button"
            class="bp-folder-tab"
            :class="{ active: newsSource === tab.id }"
            data-gamepad-focusable
            @click="onSelectSource(tab.id)"
          >
            {{ tab.label }}
          </button>

          <button
            type="button"
            class="w-10 h-10 rounded-full border-0 bg-white/5 hover:bg-white/15 flex items-center justify-center transition-colors text-white/70 ml-1"
            :aria-label="t('shared.close')"
            data-gamepad-focusable
            @click="$emit('update:modelValue', false)"
          >
            <span v-if="gamepadActive" class="bp-glyph bp-glyph--b !mr-0">{{ buttonBLabel }}</span>
            <v-icon v-else size="20">close</v-icon>
          </button>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto pt-4 custom-scrollbar">
        <div v-if="displayedNews.length === 0" class="flex flex-col items-center justify-center py-14 text-white/50 gap-2">
          <v-icon size="44" class="opacity-50">newspaper</v-icon>
          <div class="text-sm font-semibold">{{ t('bigPicture.newsEmpty') }}</div>
        </div>

        <div v-else class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            v-for="(item, idx) in displayedNews"
            :key="`${item.link}-${idx}`"
            type="button"
            class="text-left rounded-2xl overflow-hidden border border-[var(--color-border)] bg-white/[0.03] hover:bg-white/[0.08] transition-all cursor-pointer flex flex-col p-0"
            data-gamepad-focusable
            @click="openNewsLink(item.link)"
          >
            <div class="w-full h-36 bg-black/40 relative overflow-hidden">
              <div
                v-if="item.images && item.images.length >= 2"
                class="grid grid-cols-2 w-full h-full gap-0.5"
              >
                <img
                  v-for="(imgUrl, i) in item.images.slice(0, 2)"
                  :key="`${imgUrl}-${i}`"
                  :src="imgUrl"
                  class="w-full h-full object-cover block"
                  loading="lazy"
                  alt=""
                />
              </div>
              <img
                v-else-if="item.image.url"
                :src="item.image.url"
                class="w-full h-full object-cover block"
                loading="lazy"
                alt=""
              />
              <div
                v-else
                class="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/25 to-black/60"
              >
                <v-icon size="36" color="primary">auto_stories</v-icon>
              </div>
            </div>

            <div class="p-4 flex flex-col gap-1.5 flex-1">
              <div class="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider">
                <span :class="item.source === 'xmcl' ? 'text-primary' : 'text-white/70'">
                  {{ item.source === 'xmcl' ? t('news.sourceXmcl') : t('news.sourceMinecraft') }}
                </span>
                <span class="text-white/30">•</span>
                <span class="text-white/60">{{ item.category }}</span>
                <template v-if="formatDate(item)">
                  <span class="text-white/30">•</span>
                  <span class="text-white/50 font-normal normal-case">{{ formatDate(item) }}</span>
                </template>
              </div>
              <div class="text-base font-bold text-white line-clamp-2 leading-snug">
                {{ item.title }}
              </div>
              <div class="text-xs text-white/60 line-clamp-2 leading-relaxed">
                {{ item.description }}
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalStorage } from '@vueuse/core'
import { useLauncherNews, type LauncherNews } from '@/composables/launcherNews'
import { useMojangNews } from '@/composables/mojangNews'
import { useDateString } from '@/composables/date'
import { useGamepad } from '@/composables/gamepad'
import { useBigPicture } from '@/composables/bigPicture'

withDefaults(
  defineProps<{
    modelValue?: boolean
  }>(),
  {
    modelValue: false,
  },
)

defineEmits<{
  (e: 'update:modelValue', val: boolean): void
}>()

const { t } = useI18n()
const { playSound } = useBigPicture()
const { getDateString } = useDateString()
const { news: xmclNews } = useLauncherNews()
const { news: mojangRaw } = useMojangNews()
const gamepad = useGamepad()
const gamepadActive = gamepad.isActive
const buttonBLabel = gamepad.buttonB

type NewsTab = 'all' | 'minecraft' | 'xmcl'
const newsSource = useLocalStorage<NewsTab>('bpNewsSource', 'all')

const sourceTabs = computed<Array<{ id: NewsTab; label: string }>>(() => [
  { id: 'all', label: t('news.sourceAll') },
  { id: 'minecraft', label: t('news.sourceMinecraft') },
  { id: 'xmcl', label: t('news.sourceXmcl') },
])

const mojangNews = computed<LauncherNews[]>(() =>
  mojangRaw.value.map((n) => ({
    title: n.title,
    category: n.tag,
    date: n.date,
    description: n.text,
    source: 'mojang',
    image: {
      url: n.newsPageImage.url,
      width: n.newsPageImage.dimensions.width,
      height: n.newsPageImage.dimensions.height,
    },
    link: n.readMoreLink,
  })),
)

const displayedNews = computed<LauncherNews[]>(() => {
  if (newsSource.value === 'minecraft') return mojangNews.value.slice(0, 10)
  if (newsSource.value === 'xmcl') return xmclNews.value.slice(0, 10)
  const merged: LauncherNews[] = []
  const maxLen = Math.max(xmclNews.value.length, mojangNews.value.length)
  for (let i = 0; i < maxLen && merged.length < 12; i++) {
    if (i < xmclNews.value.length && merged.length < 12) merged.push(xmclNews.value[i])
    if (i < mojangNews.value.length && merged.length < 12) merged.push(mojangNews.value[i])
  }
  return merged
})

function onSelectSource(tab: NewsTab) {
  newsSource.value = tab
  playSound('tab')
}

function formatDate(item: LauncherNews): string {
  if (item.dateLabel) return item.dateLabel
  if (item.date && !Number.isNaN(Date.parse(item.date))) {
    return getDateString(item.date, { dateStyle: 'medium' })
  }
  return item.date || ''
}

function openNewsLink(url: string) {
  playSound('confirm')
  window.open(url, 'browser')
}
</script>
