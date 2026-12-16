<template>
  <v-dialog
    :model-value="modelValue"
    max-width="960"
    content-class="elevation-0"
    transition="dialog-transition"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="bp-subpage-card !m-0 !p-6 max-h-[86vh] flex flex-col overflow-hidden">
      <div class="flex items-center justify-between pb-4 border-b border-[var(--color-border)]">
        <div class="flex items-center gap-3">
          <div class="w-11 h-11 rounded-2xl bg-primary/20 flex items-center justify-center">
            <v-icon size="24" color="primary">photo_library</v-icon>
          </div>
          <div>
            <h2 class="text-xl font-black text-white">
              {{ t('screenshots.gallery') }}
            </h2>
            <div class="text-xs text-white/60">
              {{ instanceName }} · {{ urls.length }}
            </div>
          </div>
        </div>

        <button
          type="button"
          class="w-10 h-10 rounded-full border-0 bg-white/5 hover:bg-white/15 flex items-center justify-center transition-colors text-white/70"
          :aria-label="t('shared.close')"
          data-gamepad-focusable
          @click="$emit('update:modelValue', false)"
        >
          <span v-if="gamepadActive" class="bp-glyph bp-glyph--b !mr-0">{{ buttonBLabel }}</span>
          <v-icon v-else size="20">close</v-icon>
        </button>
      </div>

      <div
        v-if="urls.length === 0"
        class="flex flex-col items-center justify-center py-16 text-center text-white/50 gap-3"
      >
        <v-icon size="48" class="opacity-50">photo_camera</v-icon>
        <div class="text-base font-bold text-white/70">{{ t('bigPicture.screenshotsEmpty') }}</div>
        <div class="text-xs text-white/50 max-w-md">{{ t('bigPicture.screenshotsEmptyHint') }}</div>
      </div>

      <div v-else class="flex-1 overflow-y-auto pt-4 custom-scrollbar">
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div
            v-for="(url, idx) in urls"
            :key="url"
            class="group relative rounded-2xl overflow-hidden border border-[var(--color-border)] bg-black/40 aspect-video cursor-pointer transition-transform hover:scale-[1.02]"
            role="button"
            tabindex="0"
            data-gamepad-focusable
            @click="openPreview(idx)"
            @keydown.enter.prevent="openPreview(idx)"
          >
            <img
              :src="url"
              class="w-full h-full object-cover block"
              loading="lazy"
              alt=""
            />
            <div class="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity">
              <span class="text-[11px] font-semibold text-white/90">#{{ idx + 1 }}</span>
              <button
                type="button"
                class="px-2.5 py-1 rounded-lg bg-primary text-[11px] font-bold text-white border-0 cursor-pointer flex items-center gap-1"
                data-gamepad-skip
                @click.stop="setAsBackground(url)"
              >
                <v-icon size="13">wallpaper</v-icon>
                <span>{{ t('bigPicture.setAsBackground') }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <v-dialog v-model="previewOpen" max-width="1100" content-class="elevation-0">
        <div class="bp-subpage-card !m-0 !p-4 flex flex-col gap-3">
          <div class="relative rounded-xl overflow-hidden bg-black/70 flex items-center justify-center max-h-[70vh]">
            <img
              v-if="activeUrl"
              :src="activeUrl"
              class="max-h-[70vh] w-auto max-w-full object-contain block"
              alt=""
            />
          </div>
          <div class="flex items-center justify-between gap-3 flex-wrap">
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="bp-sec-btn !px-3.5 !py-2 text-sm"
                :disabled="urls.length <= 1"
                data-gamepad-focusable
                @click="stepPreview(-1)"
              >
                <v-icon size="18">chevron_left</v-icon>
              </button>
              <span class="text-xs font-bold text-white/70 px-2">
                {{ previewIndex + 1 }} / {{ urls.length }}
              </span>
              <button
                type="button"
                class="bp-sec-btn !px-3.5 !py-2 text-sm"
                :disabled="urls.length <= 1"
                data-gamepad-focusable
                @click="stepPreview(1)"
              >
                <v-icon size="18">chevron_right</v-icon>
              </button>
            </div>

            <div class="flex items-center gap-2">
              <button
                v-if="activeUrl"
                type="button"
                class="bp-play-btn !px-5 !py-2 text-sm"
                data-gamepad-focusable
                @click="setAsBackground(activeUrl)"
              >
                <v-icon size="18">wallpaper</v-icon>
                <span>{{ t('bigPicture.setAsBackground') }}</span>
              </button>
              <button
                type="button"
                class="bp-sec-btn !px-4 !py-2 text-sm"
                data-gamepad-focusable
                @click="previewOpen = false"
              >
                <span>{{ t('shared.close') }}</span>
              </button>
            </div>
          </div>
        </div>
      </v-dialog>
    </div>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useGamepad } from '@/composables/gamepad'
import { useBigPicture } from '@/composables/bigPicture'
import { useNotifier } from '@/composables/notifier'

const props = withDefaults(
  defineProps<{
    modelValue?: boolean
    urls: string[]
    instancePath: string
    instanceName: string
  }>(),
  {
    modelValue: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', val: boolean): void
  (e: 'set-background', url: string): void
}>()

const { t } = useI18n()
const { notify } = useNotifier()
const { playSound } = useBigPicture()
const gamepad = useGamepad()
const gamepadActive = gamepad.isActive
const buttonBLabel = gamepad.buttonB

const previewOpen = ref(false)
const previewIndex = ref(0)

const activeUrl = computed(() => props.urls[previewIndex.value] || '')

watch(
  () => props.modelValue,
  (open) => {
    if (!open) previewOpen.value = false
  },
)

watch(previewOpen, (open) => {
  if (open) {
    gamepad.registerContext('bp-screenshot-preview', {
      onNavigate: (dir) => {
        if (dir === 'left') stepPreview(-1)
        else if (dir === 'right') stepPreview(1)
      },
      onTab: (dir) => {
        stepPreview(dir === 'next' ? 1 : -1)
      },
      onActionX: () => {
        if (activeUrl.value) setAsBackground(activeUrl.value)
      },
      onCancel: () => {
        previewOpen.value = false
      },
    })
  } else {
    gamepad.unregisterContext('bp-screenshot-preview')
  }
})

onUnmounted(() => {
  gamepad.unregisterContext('bp-screenshot-preview')
})

function openPreview(idx: number) {
  previewIndex.value = idx
  previewOpen.value = true
  playSound('confirm')
}

function stepPreview(delta: number) {
  if (props.urls.length <= 1) return
  previewIndex.value = (previewIndex.value + delta + props.urls.length) % props.urls.length
  playSound('navigate')
}

function setAsBackground(url: string) {
  if (!props.instancePath || !url) return
  try {
    localStorage.setItem(
      `xmcl:bp:bg:${props.instancePath}`,
      JSON.stringify({ mode: 'screenshots', selectedScreenshot: url }),
    )
  } catch {}
  playSound('confirm')
  emit('set-background', url)
  notify({
    level: 'success',
    title: t('bigPicture.backgroundUpdated'),
  })
}
</script>
