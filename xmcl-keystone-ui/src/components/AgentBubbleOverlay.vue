<template>
  <div
    v-if="!chatStatus.shown.value && (bubbles.length > 0 || showQuickReply || isRunning)"
    class="agent-bubble-stack"
    aria-live="polite"
    data-testid="agent-bubble-stack"
    @mouseenter="onStackEnter"
    @mouseleave="onStackLeave"
  >
    <transition-group name="agent-bubble-item" tag="div" class="agent-bubble-stack__list">
      <div
        v-for="(item, index) in bubbles"
        :key="item.id"
        class="agent-bubble"
        :class="[
          `agent-bubble--${item.tone || 'chat'}`,
          { 'agent-bubble--aged': index < bubbles.length - 1 && !showQuickReply },
        ]"
        role="button"
        tabindex="0"
        data-testid="agent-bubble"
        @mouseenter="pause(item.id)"
        @mouseleave="resume(item.id)"
        @click="onBubbleClick(item)"
        @keydown.enter.prevent="onBubbleClick(item)"
      >
        <div v-if="item.tone !== 'user'" class="agent-bubble__avatar">
          <v-icon size="16" :color="toneColor(item.tone)">{{ toneIcon(item.tone) }}</v-icon>
        </div>

        <div class="agent-bubble__body">
          <p class="agent-bubble__text">{{ item.text }}</p>
          <div v-if="item.tone !== 'user'" class="agent-bubble__footer">
            <button
              v-if="item.route"
              type="button"
              class="agent-bubble__action-btn"
              @click.stop="onRouteAction(item)"
            >
              {{ item.actionLabel || t('agent.bubbleReply') }}
            </button>
            <button
              v-if="agent.available.value"
              type="button"
              class="agent-bubble__action-btn agent-bubble__action-btn--reply"
              data-testid="agent-bubble-reply-btn"
              @click.stop="openQuickReply()"
            >
              <v-icon size="12">reply</v-icon>
              <span>{{ t('agent.bubbleQuickReply') }}</span>
            </button>
            <button
              type="button"
              class="agent-bubble__action-btn agent-bubble__action-btn--muted"
              data-testid="agent-bubble-open-chat-btn"
              @click.stop="openFullChat(item.id)"
            >
              {{ t('agent.bubbleReply') }}
            </button>
          </div>
        </div>

        <img
          v-if="item.imageSrc"
          :src="item.imageSrc"
          alt=""
          class="agent-bubble__thumb"
        />

        <button
          type="button"
          class="agent-bubble__close"
          :aria-label="t('shared.close')"
          @click.stop="dismiss(item.id)"
        >
          <v-icon size="14">close</v-icon>
        </button>
      </div>

      <!-- Live working/thinking pill while Personal Agent is processing a background or quick-reply turn -->
      <div
        v-if="isRunning"
        key="__agent_working_bubble__"
        class="agent-bubble agent-bubble--working"
        role="button"
        tabindex="0"
        data-testid="agent-bubble-working"
        @click="openFullChat()"
      >
        <div class="agent-bubble__avatar">
          <v-progress-circular indeterminate size="14" width="2" color="primary" />
        </div>
        <div class="agent-bubble__body">
          <p class="agent-bubble__text agent-bubble__text--working">
            {{ activeToolLabel || t('agent.thinking') }}
          </p>
        </div>
        <button
          type="button"
          class="agent-bubble__close agent-bubble__close--visible"
          :title="t('agent.abort')"
          :aria-label="t('agent.abort')"
          @click.stop="agent.abort()"
        >
          <v-icon size="14">stop</v-icon>
        </button>
      </div>
    </transition-group>

    <!-- Compact inline Quick-Reply Bar anchored right beneath the newest bubble -->
    <transition name="agent-bubble-item">
      <form
        v-if="showQuickReply"
        class="agent-bubble-reply"
        data-testid="agent-bubble-quick-reply"
        @submit.prevent="submitQuickReply"
      >
        <input
          ref="replyInputRef"
          v-model="replyText"
          type="text"
          class="agent-bubble-reply__input"
          :placeholder="t('agent.bubbleQuickReplyPlaceholder')"
          :disabled="isRunning"
          data-testid="agent-bubble-quick-reply-input"
          @focus="inputFocused = true"
          @blur="onInputBlur"
          @keydown.esc.stop.prevent="closeQuickReply"
        />
        <button
          type="button"
          class="agent-bubble-reply__icon-btn"
          :title="t('agent.bubbleReply')"
          :aria-label="t('agent.bubbleReply')"
          @click="expandToFullChat"
        >
          <v-icon size="15">open_in_full</v-icon>
        </button>
        <button
          type="submit"
          class="agent-bubble-reply__send"
          :disabled="!canSend"
          :aria-label="t('agent.bubbleQuickReplySend')"
          data-testid="agent-bubble-quick-reply-send"
        >
          <v-icon size="15">send</v-icon>
        </button>
      </form>
    </transition>
  </div>
</template>

<script lang="ts" setup>
import type { AgentBubblePayload, AgentBubbleTone } from '@xmcl/runtime-api'
import { kAgent } from '@/composables/agent'
import { useAgentBubbles } from '@/composables/agent/bubbles'
import { useAgentChatOpen, useAgentChatStatus } from '@/composables/agentChat'
import { injection } from '@/util/inject'
import { computed, nextTick, ref, watch } from 'vue'

const { t } = useI18n()
const router = useRouter()
const agent = injection(kAgent)
const chatStatus = useAgentChatStatus()
const { open: openAgentChat } = useAgentChatOpen()
const { bubbles, push, dismiss, pause, resume, setPinned } = useAgentBubbles()

const showQuickReply = ref(false)
const replyText = ref('')
const inputFocused = ref(false)
const stackHovered = ref(false)
const replyInputRef = ref<HTMLInputElement | null>(null)

const isRunning = computed(() => agent.running.value)
const canSend = computed(() => !!replyText.value.trim() && !isRunning.value && agent.available.value)

const activeToolLabel = computed(() => {
  const evts = agent.events.value
  for (let i = evts.length - 1; i >= 0; i--) {
    const e = evts[i]
    if (e.type === 'tool_end') return ''
    if (e.type === 'tool_start' && e.toolCall?.name) {
      const toolName = e.toolCall.name === 'invoke_tool' && typeof e.toolCall.arguments?.name === 'string'
        ? e.toolCall.arguments.name
        : e.toolCall.name
      return t('agent.callingTool', { name: toolName })
    }
  }
  return ''
})

// Keep bubble stack pinned whenever hovered, composing a quick reply, or while a run is active
watch(
  [stackHovered, showQuickReply, inputFocused, isRunning],
  ([hovered, open, focused, running]) => {
    setPinned(hovered || open || focused || running)
  },
  { immediate: true },
)

// Close inline quick reply automatically if the full chat opens
watch(
  () => chatStatus.shown.value,
  (shown) => {
    if (shown) {
      showQuickReply.value = false
      inputFocused.value = false
    }
  },
)

function onStackEnter() {
  stackHovered.value = true
}

function onStackLeave() {
  stackHovered.value = false
}

function toneColor(tone?: AgentBubbleTone) {
  switch (tone) {
    case 'success': return 'success'
    case 'warning': return 'warning'
    case 'info': return 'info'
    default: return 'primary'
  }
}

function toneIcon(tone?: AgentBubbleTone) {
  switch (tone) {
    case 'success': return 'check_circle'
    case 'warning': return 'warning_amber'
    case 'info': return 'auto_awesome'
    default: return 'smart_toy'
  }
}

async function openQuickReply() {
  showQuickReply.value = true
  await nextTick()
  replyInputRef.value?.focus()
}

function closeQuickReply() {
  showQuickReply.value = false
  inputFocused.value = false
}

function onInputBlur() {
  inputFocused.value = false
  if (!replyText.value.trim() && !stackHovered.value && !isRunning.value) {
    showQuickReply.value = false
  }
}

async function submitQuickReply() {
  const text = replyText.value.trim()
  if (!text || isRunning.value || !agent.available.value) return
  replyText.value = ''
  push({
    text,
    tone: 'user',
    durationMs: 9000,
  })
  try {
    await agent.send(text)
  } catch (err) {
    push({
      text: err instanceof Error ? err.message : String(err),
      tone: 'warning',
      durationMs: 8000,
    })
  }
}

function expandToFullChat() {
  const draft = replyText.value.trim()
  replyText.value = ''
  showQuickReply.value = false
  openAgentChat(draft ? { prompt: draft, kind: 'common' } : { kind: 'common' })
}

async function onRouteAction(item: AgentBubblePayload) {
  dismiss(item.id)
  if (item.route) {
    await router.push(item.route).catch(() => undefined)
  }
}

function openFullChat(dismissId?: string) {
  if (dismissId) dismiss(dismissId)
  showQuickReply.value = false
  openAgentChat({ kind: 'common' })
}

async function onBubbleClick(item: AgentBubblePayload) {
  if (item.tone === 'user') {
    openFullChat()
    return
  }
  if (item.route) {
    await onRouteAction(item)
  } else if (agent.available.value) {
    await openQuickReply()
  } else {
    openFullChat(item.id)
  }
}
</script>

<style scoped>
.agent-bubble-stack {
  position: fixed;
  right: 20px;
  bottom: 24px;
  z-index: 2100;
  pointer-events: none;
  width: 356px;
  max-width: calc(100vw - 40px);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

.agent-bubble-stack__list {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

.agent-bubble {
  pointer-events: auto;
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  max-width: 100%;
  padding: 10px 12px;
  border-radius: 16px 16px 4px 16px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.14);
  background: rgba(var(--v-theme-surface), 0.94);
  backdrop-filter: blur(16px);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.34);
  cursor: pointer;
  transition: transform 0.25s ease, opacity 0.25s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}

.agent-bubble:hover {
  border-color: rgba(var(--v-theme-primary), 0.55);
  box-shadow: 0 10px 28px rgb(0 0 0 / 0.42);
  transform: translateY(-1px);
  opacity: 1 !important;
}

.agent-bubble--aged {
  opacity: 0.78;
}

.agent-bubble--user {
  border-radius: 16px 16px 16px 4px;
  background: rgba(var(--v-theme-primary), 0.22);
  border-color: rgba(var(--v-theme-primary), 0.45);
  padding: 8px 12px;
}

.agent-bubble--working {
  align-items: center;
  padding: 8px 12px;
  border-color: rgba(var(--v-theme-primary), 0.35);
}

.agent-bubble--success {
  border-color: rgba(var(--v-theme-success), 0.35);
}

.agent-bubble--warning {
  border-color: rgba(var(--v-theme-warning), 0.4);
}

.agent-bubble__avatar {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(var(--v-theme-primary), 0.14);
  margin-top: 1px;
}

.agent-bubble--working .agent-bubble__avatar {
  margin-top: 0;
}

.agent-bubble__body {
  flex: 1;
  min-width: 0;
}

.agent-bubble__text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: rgb(var(--v-theme-on-surface));
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.agent-bubble__text--working {
  font-size: 12px;
  opacity: 0.85;
  -webkit-line-clamp: 1;
}

.agent-bubble__footer {
  margin-top: 5px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.agent-bubble__action-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0;
  border: none;
  background: transparent;
  font-size: 11px;
  font-weight: 600;
  color: rgb(var(--v-theme-primary));
  cursor: pointer;
  transition: opacity 0.15s ease;
}

.agent-bubble__action-btn:hover {
  text-decoration: underline;
}

.agent-bubble__action-btn--muted {
  color: rgba(var(--v-theme-on-surface), 0.62);
  font-weight: 500;
}

.agent-bubble__action-btn--muted:hover {
  color: rgb(var(--v-theme-on-surface));
}

.agent-bubble__thumb {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  border-radius: 8px;
  object-fit: cover;
  image-rendering: pixelated;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background: #1b1f2a;
}

.agent-bubble__close {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: rgba(var(--v-theme-on-surface), 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease, background-color 0.15s ease;
}

.agent-bubble__close--visible,
.agent-bubble:hover .agent-bubble__close,
.agent-bubble:focus-within .agent-bubble__close {
  opacity: 1;
}

.agent-bubble__close:hover {
  background: rgba(var(--v-theme-on-surface), 0.1);
  color: rgb(var(--v-theme-on-surface));
}

/* Inline Quick-Reply Composer */
.agent-bubble-reply {
  pointer-events: auto;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px 6px 12px;
  border-radius: 14px;
  border: 1px solid rgba(var(--v-theme-primary), 0.45);
  background: rgba(var(--v-theme-surface), 0.96);
  backdrop-filter: blur(18px);
  box-shadow: 0 10px 28px rgb(0 0 0 / 0.4);
}

.agent-bubble-reply__input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: rgb(var(--v-theme-on-surface));
  font-size: 12.5px;
  line-height: 1.4;
}

.agent-bubble-reply__input::placeholder {
  color: rgba(var(--v-theme-on-surface), 0.48);
}

.agent-bubble-reply__icon-btn,
.agent-bubble-reply__send {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.15s ease, opacity 0.15s ease;
}

.agent-bubble-reply__icon-btn {
  background: transparent;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.agent-bubble-reply__icon-btn:hover {
  background: rgba(var(--v-theme-on-surface), 0.1);
  color: rgb(var(--v-theme-on-surface));
}

.agent-bubble-reply__send {
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}

.agent-bubble-reply__send:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

/* Game-style speech bubble stack animations: new enters from bottom, older glides upward, fades out upward */
.agent-bubble-item-enter-active {
  transition: opacity 0.24s ease, transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}

.agent-bubble-item-leave-active {
  transition: opacity 0.38s ease, transform 0.38s ease;
}

.agent-bubble-item-move {
  transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}

.agent-bubble-item-enter-from {
  opacity: 0;
  transform: translateY(14px) scale(0.96);
}

.agent-bubble-item-leave-to {
  opacity: 0;
  transform: translateY(-16px) scale(0.95);
}
</style>
