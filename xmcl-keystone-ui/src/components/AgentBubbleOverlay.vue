<template>
  <div
    v-if="!chatStatus.shown.value && bubbles.length > 0"
    class="agent-bubble-stack"
    aria-live="polite"
    data-testid="agent-bubble-stack"
  >
    <transition-group name="agent-bubble-item" tag="div" class="agent-bubble-stack__list">
      <div
        v-for="(item, index) in bubbles"
        :key="item.id"
        class="agent-bubble"
        :class="[
          `agent-bubble--${item.tone || 'chat'}`,
          { 'agent-bubble--aged': index < bubbles.length - 1 },
        ]"
        role="button"
        tabindex="0"
        data-testid="agent-bubble"
        @mouseenter="pause(item.id)"
        @mouseleave="resume(item.id)"
        @click="onBubbleClick(item)"
        @keydown.enter.prevent="onBubbleClick(item)"
      >
        <div class="agent-bubble__avatar">
          <v-icon size="16" :color="toneColor(item.tone)">{{ toneIcon(item.tone) }}</v-icon>
        </div>

        <div class="agent-bubble__body">
          <p class="agent-bubble__text">{{ item.text }}</p>
          <div v-if="item.actionLabel || item.route" class="agent-bubble__footer">
            <span class="agent-bubble__action">
              {{ item.actionLabel || t('agent.bubbleReply') }}
            </span>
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
    </transition-group>
  </div>
</template>

<script lang="ts" setup>
import type { AgentBubblePayload, AgentBubbleTone } from '@xmcl/runtime-api'
import { useAgentBubbles } from '@/composables/agent/bubbles'
import { useAgentChatOpen, useAgentChatStatus } from '@/composables/agentChat'

const { t } = useI18n()
const router = useRouter()
const chatStatus = useAgentChatStatus()
const { open: openAgentChat } = useAgentChatOpen()
const { bubbles, dismiss, pause, resume } = useAgentBubbles()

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

async function onBubbleClick(item: AgentBubblePayload) {
  dismiss(item.id)
  if (item.route) {
    await router.push(item.route).catch(() => undefined)
  } else {
    openAgentChat()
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
  width: 340px;
  max-width: calc(100vw - 40px);
}

.agent-bubble-stack__list {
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
  background: rgba(var(--v-theme-surface), 0.92);
  backdrop-filter: blur(16px);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.32);
  cursor: pointer;
  transition: transform 0.25s ease, opacity 0.25s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}

.agent-bubble:hover {
  border-color: rgba(var(--v-theme-primary), 0.55);
  box-shadow: 0 10px 28px rgb(0 0 0 / 0.4);
  transform: translateY(-1px);
  opacity: 1 !important;
}

.agent-bubble--aged {
  opacity: 0.78;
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

.agent-bubble__footer {
  margin-top: 4px;
  display: flex;
  align-items: center;
}

.agent-bubble__action {
  font-size: 11px;
  font-weight: 600;
  color: rgb(var(--v-theme-primary));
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

.agent-bubble:hover .agent-bubble__close,
.agent-bubble:focus-within .agent-bubble__close {
  opacity: 1;
}

.agent-bubble__close:hover {
  background: rgba(var(--v-theme-on-surface), 0.1);
  color: rgb(var(--v-theme-on-surface));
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
