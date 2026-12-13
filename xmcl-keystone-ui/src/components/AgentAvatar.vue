<template>
  <span
    class="sparkx-avatar"
    :class="{
      'sparkx-avatar--mono': variant === 'mono',
      'sparkx-avatar--circle': rounded === 'circle',
      'sparkx-avatar--rounded': rounded === 'rounded',
    }"
    :data-state="activeState"
    :style="rootStyle"
    :role="ariaLabel ? 'img' : undefined"
    :aria-label="ariaLabel || undefined"
    :aria-hidden="ariaLabel ? undefined : 'true'"
  >
    <svg
      class="sparkx-svg"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      fill="none"
    >
      <defs v-if="variant !== 'mono'">
        <linearGradient
          :id="gradientId"
          x1="25"
          y1="25"
          x2="103"
          y2="103"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" class="sparkx-stop-from" />
          <stop offset="100%" class="sparkx-stop-to" />
        </linearGradient>
      </defs>
      <rect v-if="variant === 'badge'" class="sparkx-bg" width="128" height="128" />
      <g class="sparkx-root">
        <line
          class="sparkx-slash-main"
          :x1="isMono ? 32 : 34"
          :y1="isMono ? 32 : 34"
          :x2="isMono ? 96 : 94"
          :y2="isMono ? 96 : 94"
          pathLength="1"
          :stroke="isMono ? undefined : `url(#${gradientId})`"
          :stroke-width="isMono ? 19 : 18"
          stroke-linecap="round"
        />
        <line
          class="sparkx-slash-sub"
          :x1="isMono ? 32 : 34"
          :y1="isMono ? 96 : 94"
          :x2="46"
          :y2="82"
          pathLength="1"
          :stroke="isMono ? undefined : `url(#${gradientId})`"
          :stroke-width="isMono ? 19 : 18"
          stroke-linecap="round"
        />
        <circle
          class="sparkx-pulse-ring"
          cx="85"
          cy="43"
          :r="isMono ? 19 : 18"
        />
        <g class="sparkx-star-wrap">
          <path
            class="sparkx-star"
            :d="isMono
              ? 'M85 21 Q89 39 107 43 Q89 47 85 65 Q81 47 63 43 Q81 39 85 21 Z'
              : 'M85 24 Q88 40 104 43 Q88 46 85 62 Q82 46 66 43 Q82 40 85 24 Z'"
          />
        </g>
      </g>
    </svg>
  </span>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'

export type AgentAvatarState =
  | 'static'
  | 'enter'
  | 'exit'
  | 'idle'
  | 'thinking'
  | 'working'
  | 'confirm'
  | 'error'

export type AgentAvatarVariant = 'badge' | 'mono'

const props = withDefaults(defineProps<{
  /** Visual state driving SparkX CSS animations. */
  state?: AgentAvatarState
  /** `badge`: full-color circular/rounded badge on dark surface; `mono`: currentColor icon for sidebar/buttons. */
  variant?: AgentAvatarVariant
  /** Pixel size (or CSS length string). */
  size?: number | string
  /** Corner clipping when `variant === 'badge'`. */
  rounded?: 'circle' | 'rounded' | 'none'
  /** Play the 480ms diagonal enter animation once on mount before settling into `state`. */
  enterOnMount?: boolean
  /** Accessible label; omitted marks the graphic decorative (`aria-hidden="true"`). */
  ariaLabel?: string
}>(), {
  state: 'idle',
  variant: 'badge',
  size: 24,
  rounded: 'circle',
  enterOnMount: false,
  ariaLabel: '',
})

const uid = useId()
const gradientId = computed(() => `sparkx-grad-${uid}`)
const isMono = computed(() => props.variant === 'mono')

const entering = ref(props.enterOnMount)
let enterTimer: ReturnType<typeof setTimeout> | undefined

function scheduleEnterSettle() {
  if (enterTimer) clearTimeout(enterTimer)
  entering.value = true
  enterTimer = setTimeout(() => {
    entering.value = false
    enterTimer = undefined
  }, 540)
}

onMounted(() => {
  if (props.enterOnMount) {
    scheduleEnterSettle()
  }
})

watch(() => props.state, (next) => {
  // Explicit urgent/exit states preempt any initial enter transition immediately.
  if (entering.value && next !== 'idle' && next !== 'static' && next !== 'enter') {
    if (enterTimer) {
      clearTimeout(enterTimer)
      enterTimer = undefined
    }
    entering.value = false
  }
})

onBeforeUnmount(() => {
  if (enterTimer) clearTimeout(enterTimer)
})

const activeState = computed<AgentAvatarState>(() => (entering.value ? 'enter' : props.state))

const rootStyle = computed(() => {
  const dim = typeof props.size === 'number' ? `${props.size}px` : props.size
  return {
    width: dim,
    height: dim,
  }
})
</script>

<style scoped>
.sparkx-avatar {
  /* Design tokens mapped to Vuetify / XMCL runtime theme colors with emerald fallback */
  --sparkx-bg: #12171a;
  --sparkx-accent-from: color-mix(in srgb, rgb(var(--v-theme-primary, 52, 211, 153)) 86%, #ffffff);
  --sparkx-accent-to: color-mix(in srgb, rgb(var(--v-theme-primary, 22, 163, 74)) 82%, #000000);
  --sparkx-star: #f8fafc;
  --sparkx-glow: rgba(var(--v-theme-primary, 52, 211, 153), 0.32);
  --sparkx-confirm-ring: rgba(var(--v-theme-primary, 52, 211, 153), 0.58);
  --sparkx-error: rgb(var(--v-theme-error, 248, 113, 113));
  --sparkx-error-from: color-mix(in srgb, rgb(var(--v-theme-error, 248, 113, 113)) 76%, #ffffff);
  --sparkx-error-to: color-mix(in srgb, rgb(var(--v-theme-error, 220, 38, 38)) 82%, #000000);

  /* Motion curves */
  --ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-out-quart: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-in-quint: cubic-bezier(0.4, 0, 1, 1);
  --ease-in-out-sine: cubic-bezier(0.37, 0, 0.63, 1);
  --ease-overshoot-crisp: cubic-bezier(0.22, 1.24, 0.36, 1);

  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  line-height: 1;
  vertical-align: middle;
  overflow: hidden;
  user-select: none;
}

.sparkx-avatar--circle {
  border-radius: 50%;
}

.sparkx-avatar--rounded {
  border-radius: 26%;
}

.sparkx-avatar--mono {
  overflow: visible;
  border-radius: 0;
}

.sparkx-svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
  shape-rendering: geometricPrecision;
}

.sparkx-stop-from {
  stop-color: var(--sparkx-accent-from);
  transition: stop-color 260ms var(--ease-out-quart);
}

.sparkx-stop-to {
  stop-color: var(--sparkx-accent-to);
  transition: stop-color 260ms var(--ease-out-quart);
}

.sparkx-root {
  transform-origin: 64px 64px;
  will-change: transform, opacity;
}

.sparkx-bg {
  fill: var(--sparkx-bg);
}

.sparkx-slash-main,
.sparkx-slash-sub {
  stroke-dasharray: 1.05;
  stroke-dashoffset: 0;
  transform-origin: 64px 64px;
  transition: opacity 220ms ease, stroke 240ms ease;
}

.sparkx-star-wrap {
  transform-origin: 85px 43px;
  will-change: transform, opacity;
}

.sparkx-star {
  fill: var(--sparkx-star);
  transform-origin: 85px 43px;
  transition: fill 220ms var(--ease-out-quart), opacity 220ms ease;
  will-change: transform, opacity;
}

.sparkx-pulse-ring {
  fill: none;
  stroke: var(--sparkx-confirm-ring);
  stroke-width: 2.4;
  opacity: 0;
  transform-origin: 85px 43px;
  pointer-events: none;
}

/* Monochrome sidebar / button icon uses currentColor */
.sparkx-avatar--mono .sparkx-slash-main,
.sparkx-avatar--mono .sparkx-slash-sub {
  stroke: currentColor;
}

.sparkx-avatar--mono .sparkx-star {
  fill: currentColor;
}

.sparkx-avatar--mono .sparkx-pulse-ring {
  stroke: currentColor;
}

/* ---------- ENTER (480ms) ---------- */
.sparkx-avatar[data-state='enter'] .sparkx-root {
  animation: sparkx-enter-root 480ms var(--ease-out-expo) both;
}

.sparkx-avatar[data-state='enter'] .sparkx-slash-main {
  animation: sparkx-enter-slash-main 320ms var(--ease-out-expo) 20ms both;
}

.sparkx-avatar[data-state='enter'] .sparkx-slash-sub {
  animation: sparkx-enter-slash-sub 240ms var(--ease-out-expo) 120ms both;
}

.sparkx-avatar[data-state='enter'] .sparkx-star {
  animation: sparkx-enter-star 300ms var(--ease-overshoot-crisp) 180ms both;
}

@keyframes sparkx-enter-root {
  0% {
    opacity: 0;
    transform: scale(0.92);
  }
  35% {
    opacity: 1;
  }
  100% {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes sparkx-enter-slash-main {
  0% {
    stroke-dashoffset: 1.05;
    opacity: 0;
  }
  18% {
    opacity: 1;
  }
  100% {
    stroke-dashoffset: 0;
    opacity: 1;
  }
}

@keyframes sparkx-enter-slash-sub {
  0% {
    stroke-dashoffset: 1.05;
    opacity: 0;
  }
  25% {
    opacity: 1;
  }
  100% {
    stroke-dashoffset: 0;
    opacity: 1;
  }
}

@keyframes sparkx-enter-star {
  0% {
    opacity: 0;
    transform: scale(0.2) rotate(-45deg);
  }
  65% {
    opacity: 1;
  }
  100% {
    opacity: 1;
    transform: scale(1) rotate(0deg);
  }
}

/* ---------- EXIT (280ms) ---------- */
.sparkx-avatar[data-state='exit'] .sparkx-root {
  animation: sparkx-exit-root 280ms var(--ease-in-quint) both;
}

.sparkx-avatar[data-state='exit'] .sparkx-star {
  animation: sparkx-exit-star 150ms var(--ease-in-quint) 0ms both;
}

.sparkx-avatar[data-state='exit'] .sparkx-slash-sub {
  animation: sparkx-exit-slash 190ms var(--ease-in-quint) 55ms both;
}

.sparkx-avatar[data-state='exit'] .sparkx-slash-main {
  animation: sparkx-exit-slash 210ms var(--ease-in-quint) 70ms both;
}

@keyframes sparkx-exit-root {
  0% {
    opacity: 1;
    transform: scale(1);
  }
  55% {
    opacity: 1;
    transform: scale(0.97);
  }
  100% {
    opacity: 0;
    transform: scale(0.9);
  }
}

@keyframes sparkx-exit-star {
  0% {
    opacity: 1;
    transform: scale(1) rotate(0deg);
  }
  100% {
    opacity: 0;
    transform: scale(0.15) rotate(45deg);
  }
}

@keyframes sparkx-exit-slash {
  0% {
    stroke-dashoffset: 0;
    opacity: 1;
  }
  100% {
    stroke-dashoffset: -1.05;
    opacity: 0;
  }
}

/* ---------- IDLE (7.2s cycle, 82% still) ---------- */
.sparkx-avatar[data-state='idle'] .sparkx-star {
  animation: sparkx-idle-glint 7200ms var(--ease-out-quart) infinite;
}

.sparkx-avatar[data-state='idle'] .sparkx-star-wrap {
  animation: sparkx-idle-sheen 7200ms linear infinite;
}

@keyframes sparkx-idle-glint {
  0%,
  82% {
    transform: rotate(0deg) scale(1);
    opacity: 1;
  }
  86% {
    transform: rotate(12deg) scale(0.9);
    opacity: 0.92;
  }
  92% {
    transform: rotate(90deg) scale(1.06);
    opacity: 1;
  }
  96%,
  100% {
    transform: rotate(90deg) scale(1);
    opacity: 1;
  }
}

@keyframes sparkx-idle-sheen {
  0%,
  84%,
  98%,
  100% {
    filter: drop-shadow(0 0 0 rgba(248, 250, 252, 0));
  }
  91% {
    filter: drop-shadow(0 0 6px rgba(248, 250, 252, 0.55));
  }
}

/* ---------- THINKING (2.2s gentle 45deg calibration) ---------- */
.sparkx-avatar[data-state='thinking'] .sparkx-star {
  animation: sparkx-thinking-star 2200ms var(--ease-in-out-sine) infinite;
}

.sparkx-avatar[data-state='thinking'] .sparkx-slash-main {
  animation: sparkx-thinking-slash 2200ms var(--ease-in-out-sine) infinite;
}

.sparkx-avatar[data-state='thinking'] .sparkx-slash-sub {
  animation: sparkx-thinking-slash 2200ms var(--ease-in-out-sine) 260ms infinite;
}

@keyframes sparkx-thinking-star {
  0%,
  100% {
    transform: rotate(0deg) scale(0.92);
    opacity: 0.72;
  }
  50% {
    transform: rotate(45deg) scale(1.06);
    opacity: 1;
  }
}

@keyframes sparkx-thinking-slash {
  0%,
  100% {
    opacity: 0.84;
  }
  50% {
    opacity: 1;
  }
}

/* ---------- WORKING (1.35s 90deg mechanical ratchet) ---------- */
.sparkx-avatar[data-state='working'] .sparkx-star {
  animation: sparkx-working-step 1350ms var(--ease-out-expo) infinite;
}

.sparkx-avatar[data-state='working'] .sparkx-pulse-ring {
  animation: sparkx-working-ring 1350ms var(--ease-out-quart) infinite;
}

.sparkx-avatar[data-state='working'] .sparkx-slash-sub {
  animation: sparkx-working-sub 1350ms var(--ease-out-expo) infinite;
}

@keyframes sparkx-working-step {
  0% {
    transform: rotate(0deg) scale(1);
  }
  38% {
    transform: rotate(90deg) scale(0.94);
  }
  52% {
    transform: rotate(90deg) scale(1.04);
  }
  68%,
  100% {
    transform: rotate(90deg) scale(1);
  }
}

@keyframes sparkx-working-ring {
  0% {
    opacity: 0;
    transform: scale(0.45);
  }
  18% {
    opacity: 0.52;
  }
  72%,
  100% {
    opacity: 0;
    transform: scale(1.22);
  }
}

@keyframes sparkx-working-sub {
  0%,
  100% {
    transform: translate(0, 0);
    opacity: 0.92;
  }
  38% {
    transform: translate(1.8px, -1.8px);
    opacity: 1;
  }
  68% {
    transform: translate(0, 0);
    opacity: 0.92;
  }
}

/* ---------- CONFIRM (single crisp bloom + hold) ---------- */
.sparkx-avatar[data-state='confirm'] .sparkx-star {
  animation: sparkx-confirm-star 520ms var(--ease-overshoot-crisp) both;
}

.sparkx-avatar:not(.sparkx-avatar--mono)[data-state='confirm'] .sparkx-star {
  fill: #ffffff;
}

.sparkx-avatar[data-state='confirm'] .sparkx-star-wrap {
  animation: sparkx-confirm-glow 1600ms var(--ease-out-quart) both;
}

.sparkx-avatar[data-state='confirm'] .sparkx-pulse-ring {
  animation: sparkx-confirm-ring 680ms var(--ease-out-expo) 60ms both;
}

.sparkx-avatar[data-state='confirm'] .sparkx-root {
  animation: sparkx-confirm-nod 460ms var(--ease-out-expo) both;
}

@keyframes sparkx-confirm-nod {
  0% {
    transform: scale(0.98);
  }
  45% {
    transform: scale(1.025);
  }
  100% {
    transform: scale(1);
  }
}

@keyframes sparkx-confirm-star {
  0% {
    transform: scale(0.84) rotate(-22deg);
  }
  55% {
    transform: scale(1.16) rotate(4deg);
  }
  100% {
    transform: scale(1.03) rotate(0deg);
  }
}

@keyframes sparkx-confirm-ring {
  0% {
    opacity: 0;
    transform: scale(0.55);
    stroke-width: 3;
  }
  28% {
    opacity: 0.72;
  }
  100% {
    opacity: 0;
    transform: scale(1.38);
    stroke-width: 1;
  }
}

@keyframes sparkx-confirm-glow {
  0% {
    filter: drop-shadow(0 0 0 var(--sparkx-glow));
  }
  30% {
    filter: drop-shadow(0 0 9px var(--sparkx-accent-from));
  }
  100% {
    filter: drop-shadow(0 0 4px var(--sparkx-glow));
  }
}

/* ---------- ERROR (380ms damped shake + error tint) ---------- */
.sparkx-avatar[data-state='error'] .sparkx-stop-from {
  stop-color: var(--sparkx-error-from);
}

.sparkx-avatar[data-state='error'] .sparkx-stop-to {
  stop-color: var(--sparkx-error-to);
}

.sparkx-avatar[data-state='error'] .sparkx-root {
  animation: sparkx-error-shake 380ms var(--ease-out-quart) both;
}

.sparkx-avatar[data-state='error'] .sparkx-star {
  fill: var(--sparkx-error);
  animation: sparkx-error-star 380ms var(--ease-out-quart) both;
}

.sparkx-avatar.sparkx-avatar--mono[data-state='error'] {
  color: var(--sparkx-error);
}

@keyframes sparkx-error-shake {
  0% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-3.2px);
  }
  45% {
    transform: translateX(2.6px);
  }
  70% {
    transform: translateX(-1.4px);
  }
  100% {
    transform: translateX(0);
  }
}

@keyframes sparkx-error-star {
  0% {
    transform: rotate(0deg) scale(1);
  }
  35% {
    transform: rotate(45deg) scale(0.76);
  }
  100% {
    transform: rotate(45deg) scale(0.84);
  }
}

/* ---------- Reduced Motion ---------- */
@media (prefers-reduced-motion: reduce) {
  .sparkx-avatar *,
  .sparkx-avatar[data-state] * {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 120ms !important;
  }

  .sparkx-avatar[data-state='exit'] .sparkx-root {
    opacity: 0;
    transform: none;
  }

  .sparkx-avatar[data-state='thinking'] .sparkx-star {
    opacity: 0.78;
    transform: none;
  }

  .sparkx-avatar[data-state='working'] .sparkx-star {
    transform: rotate(45deg);
  }

  .sparkx-avatar[data-state='error'] .sparkx-star {
    transform: rotate(45deg) scale(0.84);
  }
}
</style>
