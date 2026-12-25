<template>
  <v-card
    class="notifier-card select-none"
    :class="notification.level ? `level-${notification.level}` : ''"
    elevation="8"
    rounded="lg"
    color="surface"
    :min-width="isBigPicture ? 380 : 200"
    :max-width="isBigPicture ? 540 : 480"
  >
    <div class="flex flex-col gap-1.5 p-3">
      <div class="flex items-center gap-3">
        <div
          v-if="notification.level"
          class="level-badge flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full"
          :style="{ backgroundColor: `rgba(var(--v-theme-${colors[notification.level]}), 0.18)` }"
        >
          <v-icon
            :color="colors[notification.level]"
            size="small"
          >
            {{ icons[notification.level] }}
          </v-icon>
        </div>

        <div
          v-if="notification.title || displayedCount > 1"
          class="min-w-0 flex translate-y-[1.5px] items-center gap-2 text-sm font-medium leading-snug"
        >
          <span v-if="notification.title" class="min-w-0 break-words">{{ notification.title }}</span>
          <span
            v-if="displayedCount > 1"
            class="count-badge flex-shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold opacity-80"
          >
            × {{ displayedCount }}
          </span>
        </div>

        <div class="ml-auto flex flex-shrink-0 items-center gap-1.5">
          <div
            v-if="isBigPicture"
            class="mr-1 flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 font-mono text-xs font-semibold text-white/80 select-none"
          >
            <v-icon size="13" color="primary">schedule</v-icon>
            <span>{{ remainingSeconds }}s</span>
          </div>
          <v-btn
            v-if="notification.more"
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
            @click="emit('dismiss')"
          />
        </div>
      </div>

      <div
        v-if="notification.body"
        class="notifier-body visible-scroll text-caption leading-relaxed opacity-80 overflow-y-auto pr-2 break-words"
      >
        {{ notification.body }}
      </div>

      <div
        v-if="operations.length > 0"
        class="flex flex-wrap items-center gap-2"
      >
        <v-btn
          v-for="op in operations"
          :key="op.text"
          :color="op.color || colors[notification.level || 'info']"
          :prepend-icon="op.icon"
          size="small"
          variant="tonal"
          @click="op.handler(); emit('dismiss')"
        >
          {{ op.text }}
        </v-btn>
      </div>
    </div>

    <!-- 10s Countdown progress bar for Big Picture -->
    <div
      v-if="isBigPicture"
      class="absolute bottom-0 left-0 right-0 h-1 overflow-hidden rounded-b-2xl bg-white/10"
    >
      <div
        class="h-full bg-primary transition-all duration-200"
        :style="{ width: `${(remainingSeconds / 10) * 100}%` }"
      />
    </div>
  </v-card>
</template>

<script lang="ts" setup>
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { LocalNotification } from '../composables/notifier'
import { useBigPicture } from '@/composables/bigPicture'

const props = defineProps<{ notification: LocalNotification }>()
const emit = defineEmits<{ dismiss: [] }>()

const { isBigPicture } = useBigPicture()
const { t } = useI18n()

// Live count from the queue entry — updates reactively when the notifier
// merges more duplicates into the same record while the card is visible.
const displayedCount = computed(() => props.notification.count ?? 1)

// Copying is a diagnostics affordance (stack traces, paths); success and
// info toasts are short statements where the button just adds noise.
const canCopy = computed(() =>
  !!(props.notification.title || props.notification.body) &&
  props.notification.level !== 'success' &&
  props.notification.level !== 'info',
)
const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | null = null
async function copyMessage() {
  const text = [props.notification.title, props.notification.body].filter(Boolean).join('\n')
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

function more() {
  props.notification.more?.()
  emit('dismiss')
}

const operations = computed(() => props.notification.operations ?? [])

// Per-card timers replace the single snackbar's: Big Picture counts down and
// dismisses at zero, errors and warnings stay until dismissed (they ask for
// attention), everything else auto-hides.
const remainingSeconds = ref(10)
let timerInterval: ReturnType<typeof setInterval> | null = null
let autoDismiss: ReturnType<typeof setTimeout> | null = null
function clearTimers() {
  if (timerInterval) clearInterval(timerInterval)
  timerInterval = null
  if (autoDismiss) clearTimeout(autoDismiss)
  autoDismiss = null
}
function startCountdown() {
  remainingSeconds.value = 10
  const startTime = Date.now()
  timerInterval = setInterval(() => {
    const elapsed = Date.now() - startTime
    const left = Math.max(0, Math.ceil((10000 - elapsed) / 1000))
    remainingSeconds.value = left
    if (elapsed >= 10000) {
      clearTimers()
      emit('dismiss')
    }
  }, 250)
}
onMounted(() => {
  if (isBigPicture.value) startCountdown()
  else if (props.notification.level !== 'error' && props.notification.level !== 'warning') {
    autoDismiss = setTimeout(() => emit('dismiss'), 6000)
  }
})
onUnmounted(clearTimers)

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
</script>

<style scoped>
.notifier-card {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.count-badge {
  background: rgba(var(--v-theme-on-surface), 0.08);
}
</style>
