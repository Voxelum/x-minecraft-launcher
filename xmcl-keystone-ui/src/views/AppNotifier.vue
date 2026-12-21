<template>
  <v-snackbar
    v-model="data.show"
    :location="isBigPicture ? 'bottom end' : 'top end'"
    :timeout="timeout"
    :color="surfaceColor"
    rounded="lg"
    :min-width="isBigPicture ? 380 : 200"
    :max-width="isBigPicture ? 540 : 480"
    elevation="8"
    class="select-none app-notifier"
    :class="{ 'app-notifier--bp': isBigPicture, [`level-${data.level}`]: !!data.level }"
  >
    <div class="flex flex-col gap-1.5 py-1">
      <div class="flex items-center gap-3">
        <div
          v-if="data.level"
          class="level-badge flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full"
          :style="{ backgroundColor: `rgba(var(--v-theme-${colors[data.level]}), 0.18)` }"
        >
          <v-icon
            :color="colors[data.level]"
            size="small"
          >
            {{ icons[data.level] }}
          </v-icon>
        </div>

        <div
          v-if="data.title || displayedCount > 1"
          class="min-w-0 flex translate-y-[1.5px] items-center gap-2 text-sm font-medium leading-snug"
        >
          <span v-if="data.title" class="min-w-0 break-words">{{ data.title }}</span>
          <span
            v-if="displayedCount > 1"
            class="count-badge flex-shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold opacity-80"
          >
            × {{ displayedCount }}
          </span>
        </div>

        <div class="ml-auto flex flex-shrink-0 items-center gap-1.5">
          <div
            v-if="isBigPicture && data.show"
            class="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-white/80 font-mono text-xs font-semibold select-none mr-1"
          >
            <v-icon size="13" color="primary">schedule</v-icon>
            <span>{{ remainingSeconds }}s</span>
          </div>
          <v-btn
            v-if="data.more"
            v-shared-tooltip="() => t('shared.next')"
            icon="arrow_right"
            variant="text"
            size="small"
            @click="more"
          />
          <v-btn
            v-if="canCopy"
            :icon="copied ? 'check' : 'content_copy'"
            variant="text"
            size="small"
            @click="copyMessage"
          />
          <v-btn
            icon="close"
            variant="text"
            size="small"
            @click="close"
          />
        </div>
      </div>

      <div
        v-if="data.body"
        class="notifier-body visible-scroll text-caption leading-relaxed opacity-80 overflow-y-auto pr-2 break-words"
      >
        {{ data.body }}
      </div>

      <div
        v-if="data.operations.length > 0"
        class="flex flex-wrap items-center gap-2"
      >
        <v-btn
          v-for="op in data.operations"
          :key="op.text"
          :color="op.color || colors[data.level || 'info']"
          :prepend-icon="op.icon"
          size="small"
          variant="tonal"
          @click="op.handler(); close()"
        >
          {{ op.text }}
        </v-btn>
      </div>
    </div>

    <!-- 10s Countdown progress bar for Big Picture -->
    <div
      v-if="isBigPicture && data.show"
      class="absolute bottom-0 left-0 right-0 h-1 bg-white/10 overflow-hidden rounded-b-2xl"
    >
      <div
        class="h-full bg-primary transition-all duration-200"
        :style="{ width: `${(remainingSeconds / 10) * 100}%` }"
      />
    </div>
  </v-snackbar>
</template>

<script lang="ts" setup>
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { Level, LocalNotification, kNotificationQueue } from '../composables/notifier'
import { injection } from '@/util/inject'
import { useBigPicture } from '@/composables/bigPicture'

const { isBigPicture } = useBigPicture()

const timeout = computed(() => {
  if (isBigPicture.value) {
    return 10000
  }
  return data.level === 'error' ? -1 : 6000
})

const remainingSeconds = ref(10)
let timerInterval: any = null

function startCountdown() {
  clearCountdown()
  remainingSeconds.value = 10
  const startTime = Date.now()
  timerInterval = setInterval(() => {
    const elapsed = Date.now() - startTime
    const left = Math.max(0, Math.ceil((10000 - elapsed) / 1000))
    remainingSeconds.value = left
    if (elapsed >= 10000) {
      clearCountdown()
      close()
    }
  }, 250)
}

function clearCountdown() {
  if (timerInterval) {
    clearInterval(timerInterval)
    timerInterval = null
  }
}

const data = reactive({
  show: false,
  level: '' as Level | '',
  title: '',
  body: '',
  more: (() => { }) as ((() => void) | undefined),
  operations: [] as {
    text: string
    icon?: string
    color?: string
    handler: () => void
  }[],
})

const queue = injection(kNotificationQueue)

const copied = ref(false)
// Copying is a diagnostics affordance (stack traces, paths); success and
// info toasts are short statements where the button just adds noise.
const canCopy = computed(() =>
  !!(data.title || data.body) && data.level !== 'success' && data.level !== 'info',
)
let copyTimer: ReturnType<typeof setTimeout> | null = null
async function copyMessage() {
  const text = [data.title, data.body].filter(Boolean).join('\n')
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    return
  }
  copied.value = true
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copied.value = false
  }, 1500)
}
const queueLength = computed(() => queue.value.length)
// Remove the currently-shown entry from the queue. Without this the watcher
// below would immediately re-show the same notification.
const dropCurrent = () => {
  if (!currentRef.value) return
  const idx = queue.value.indexOf(currentRef.value)
  if (idx >= 0) queue.value.splice(idx, 1)
  currentRef.value = null
}
const close = () => {
  clearCountdown()
  data.show = false
  dropCurrent()
}
const more = () => {
  if (data.more) {
    data.more()
    close()
  }
}

// Reference to the notification object currently being shown. Held so that
// (a) new duplicates can merge into its `count` while it is still visible and
// (b) `close()` can remove it from the queue.
const currentRef = shallowRef<LocalNotification | null>(null)
// Live count from the underlying queue entry — updates reactively when the
// notifier merges more duplicates into the same record while the toast is up.
const displayedCount = computed(() => currentRef.value?.count ?? 1)

function consume() {
  // Show the most recently added notification (LIFO) but keep it in the queue
  // until the user dismisses it, so further duplicates can merge in.
  const last = queue.value[queue.value.length - 1]
  if (last) {
    currentRef.value = last
    data.level = last.level ?? ''
    data.title = last.title
    data.show = true
    data.more = last.more
    data.body = last.body ?? ''
    data.operations = last.operations ?? []
    if (isBigPicture.value) {
      startCountdown()
    }
  }
}
watch(queueLength, (newLength, oldLength) => {
  if (newLength > oldLength && !data.show) {
    consume()
  }
})

// Pull next item from the queue when the user dismisses the current one
watch(() => data.show, (shown) => {
  if (!shown) {
    clearCountdown()
    // The snackbar also hides on its own timeout without going through
    // close(); in that case the entry is still queued and consume() would
    // show the exact same toast again, forever. Drop it here as well.
    dropCurrent()
    if (queue.value.length > 0) {
      setTimeout(consume, 200)
    }
  }
})

const { t } = useI18n()

onMounted(() => { })
onUnmounted(() => {
  clearCountdown()
})

const icons = {
  success: 'check_circle',
  info: 'info',
  warning: 'warning',
  error: 'error',
}
const colors = {
  success: 'success',
  error: 'error',
  info: 'info',
  warning: 'warning',
}

// Subtle surface tint based on level so the snackbar feels themed but not loud
const surfaceColor = computed(() => 'surface')
</script>

<style scoped>
.app-notifier :deep(.v-snackbar__wrapper) {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  /* Keep title + actions on one row; a long title wraps inside its own box. */
  flex-wrap: nowrap;
}

.app-notifier :deep(.v-snackbar__content) {
  padding: 12px 14px;
  /* Allow the flex item to shrink below its intrinsic width so the actions
     column (close button) is never pushed to the next line. */
  min-width: 0;
}

/* Body height cap: viewport-proportional so the 800x400 minimum window
   never clips the toast, with a design-px hard cap for very tall ones.
   The visitor in vite.config.ts turns px literals into rem (the theme
   font-size scales the whole UI), so the cap scales along with it. */
.notifier-body {
  max-height: min(60vh, 540px);
}

.count-badge {
  background: rgba(var(--v-theme-on-surface), 0.08);
}

/* Big Picture Console Notification Style */
.app-notifier--bp :deep(.v-snackbar__wrapper) {
  background: rgba(18, 22, 28, 0.96) !important;
  backdrop-filter: blur(20px);
  border: 1px solid var(--color-border, rgba(255, 255, 255, 0.15)) !important;
  border-left: 5px solid rgba(var(--v-theme-primary), 0.9) !important;
  border-radius: 18px !important;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7), 0 0 24px rgba(0, 0, 0, 0.4) !important;
  margin-bottom: 24px !important;
  margin-right: 24px !important;
}

.app-notifier--bp.level-error :deep(.v-snackbar__wrapper) {
  border-left-color: rgba(var(--v-theme-error), 0.9) !important;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7), 0 0 24px rgba(239, 68, 68, 0.25) !important;
}

.app-notifier--bp.level-warning :deep(.v-snackbar__wrapper) {
  border-left-color: rgba(var(--v-theme-warning), 0.9) !important;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7), 0 0 24px rgba(245, 158, 11, 0.25) !important;
}

.app-notifier--bp.level-success :deep(.v-snackbar__wrapper) {
  border-left-color: rgba(var(--v-theme-success), 0.9) !important;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7), 0 0 24px rgba(34, 197, 94, 0.25) !important;
}

.app-notifier--bp :deep(.level-badge) {
  width: 42px !important;
  height: 42px !important;
  border-radius: 14px !important;
}

.app-notifier--bp .text-sm {
  font-size: 15px !important;
  font-weight: 700 !important;
  letter-spacing: 0.01em;
}

.app-notifier--bp .text-caption {
  font-size: 13px !important;
  opacity: 0.85 !important;
}
</style>
