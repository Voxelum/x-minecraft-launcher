<template>
  <TransitionGroup
    name="notifier"
    tag="div"
    class="app-notifier"
    :class="{ 'app-notifier--bp': isBigPicture, 'app-notifier--stacked': stack.visible.length > 1 }"
    :style="stackPosition"
  >
    <v-btn
      v-if="stack.visible.length > 1 || stack.hiddenCount > 0"
      key="notifier-clear-all"
      class="app-notifier__clear"
      size="x-small"
      variant="text"
      rounded="pill"
      prepend-icon="clear_all"
      @click="clearAll"
    >
      {{ t('notifier.clearAll') }}
    </v-btn>
    <AppNotifierCard
      v-for="notification in stack.visible"
      :key="keyOf(notification)"
      :notification="notification"
      @dismiss="dismiss(notification)"
    />
    <v-btn
      v-if="!expanded && stack.hiddenCount > 0"
      key="notifier-more"
      class="app-notifier__more"
      size="x-small"
      variant="tonal"
      rounded="pill"
      @click="expanded = true"
    >
      {{ t('notifier.more', { count: stack.hiddenCount }) }}
    </v-btn>
  </TransitionGroup>
</template>

<script lang="ts" setup>
import AppNotifierCard from '../components/AppNotifierCard.vue'
import { kNotificationQueue, LocalNotification } from '../composables/notifier'
import { NOTIFIER_STACK_CAP, visibleSlice } from '../composables/notifierStack'
import { injection } from '@/util/inject'
import { useBigPicture } from '@/composables/bigPicture'

const { isBigPicture } = useBigPicture()
const { t } = useI18n()

const queue = injection(kNotificationQueue)

// The queue stays the single source of truth; the renderer is a pure
// projection of it (newest-first window + collapsed overflow). The old
// consume/dropCurrent drain watchers are gone with the single snackbar.
const stack = computed(() =>
  visibleSlice(queue.value, expanded.value ? queue.value.length : NOTIFIER_STACK_CAP),
)
const expanded = ref(false)
// Collapse back once the queue fits the cap again so the chip never lingers.
watch(() => queue.value.length, (length) => {
  if (length <= NOTIFIER_STACK_CAP) expanded.value = false
})

function dismiss(notification: LocalNotification) {
  const idx = queue.value.indexOf(notification)
  if (idx >= 0) queue.value.splice(idx, 1)
}

// Clears the entire queue, including entries collapsed behind the chip.
function clearAll() {
  queue.value.splice(0, queue.value.length)
}

// The old v-snackbar got its top clearance from `padding: var(--v-layout-top)`
// and its stacking order from `z-index: 10000` inside Vuetify's own CSS. The
// plain fixed container owns neither, so measure the system bar and anchor the
// stack below it (the bar is in normal flow at the viewport top, and its
// height follows the theme rem scaling, so measure rather than hardcode).
const topOffset = ref(12)
const stackPosition = computed(() =>
  isBigPicture.value
    ? undefined
    : { top: `${topOffset.value}px`, maxHeight: `calc(100vh - ${topOffset.value + 12}px)` },
)
function measureBar() {
  const bar = document.querySelector('.v-system-bar')
  const bottom = bar?.getBoundingClientRect().bottom ?? 0
  topOffset.value = Math.max(12, bottom + 8)
}
onMounted(() => {
  measureBar()
  window.addEventListener('resize', measureBar)
})
onUnmounted(() => {
  window.removeEventListener('resize', measureBar)
})

// TransitionGroup keys must be primitives, but card identity (and therefore
// the move transitions) must follow the queue entry, not its position.
// A WeakMap stamps each entry with a stable numeric id for as long as it
// lives in the queue.
const stackKeys = new WeakMap<LocalNotification, number>()
let nextStackKey = 0
function keyOf(notification: LocalNotification): number {
  let key = stackKeys.get(notification)
  if (key === undefined) {
    key = ++nextStackKey
    stackKeys.set(notification, key)
  }
  return key
}
</script>

<style scoped>
.app-notifier {
  position: fixed;
  top: 12px;
  right: 12px;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  max-height: calc(100vh - 24px);
}

/* Big Picture anchors the stack to the bottom-right corner instead. */
.app-notifier--bp {
  top: auto;
  bottom: 24px;
  right: 24px;
}

.notifier-enter-active,
.notifier-leave-active {
  transition: all 0.25s ease;
}

/* Leaving nodes stay in flow (fading in place) instead of going absolute:
   with the clear-all button also leaving, every child would be absolute and
   the shrink-to-fit fixed container would collapse to zero width, squeezing
   the button's label. Reflow is handled by the move transition once the
   leaving nodes are removed. */

.notifier-enter-from,
.notifier-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

.app-notifier--bp .notifier-enter-from,
.app-notifier--bp .notifier-leave-to {
  transform: translateY(8px);
}

.notifier-move {
  transition: transform 0.25s ease;
}

/* Body height caps: viewport-proportional so the 800x400 minimum window
   never clips the stack, with a design-px hard cap for very tall ones. A
   stacked stack tightens per-card caps so three cards plus the chip fit. */
.app-notifier :deep(.notifier-body) {
  max-height: min(60vh, 540px);
}

.app-notifier--stacked :deep(.notifier-body) {
  max-height: min(24vh, 240px);
}

/* Clear-all button: a flat pill that stays readable over busy content. */
.app-notifier__clear {
  background: rgba(var(--v-theme-surface), 0.9);
  backdrop-filter: blur(8px);
  opacity: 0.8;
}

.app-notifier__clear:hover {
  opacity: 1;
}

/* Big Picture Console Notification Style */
.app-notifier--bp :deep(.notifier-card) {
  background: rgba(18, 22, 28, 0.96) !important;
  backdrop-filter: blur(20px);
  border: 1px solid var(--color-border, rgba(255, 255, 255, 0.15)) !important;
  border-left: 5px solid rgba(var(--v-theme-primary), 0.9) !important;
  border-radius: 18px !important;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7), 0 0 24px rgba(0, 0, 0, 0.4) !important;
}

.app-notifier--bp :deep(.level-error) {
  border-left-color: rgba(var(--v-theme-error), 0.9) !important;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7), 0 0 24px rgba(239, 68, 68, 0.25) !important;
}

.app-notifier--bp :deep(.level-warning) {
  border-left-color: rgba(var(--v-theme-warning), 0.9) !important;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7), 0 0 24px rgba(245, 158, 11, 0.25) !important;
}

.app-notifier--bp :deep(.level-success) {
  border-left-color: rgba(var(--v-theme-success), 0.9) !important;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7), 0 0 24px rgba(34, 197, 94, 0.25) !important;
}

.app-notifier--bp :deep(.level-badge) {
  width: 42px !important;
  height: 42px !important;
  border-radius: 14px !important;
}

.app-notifier--bp :deep(.notifier-card .text-sm) {
  font-size: 15px !important;
  font-weight: 700 !important;
  letter-spacing: 0.01em;
}

.app-notifier--bp :deep(.notifier-card .text-caption) {
  font-size: 13px !important;
  opacity: 0.85;
}
</style>