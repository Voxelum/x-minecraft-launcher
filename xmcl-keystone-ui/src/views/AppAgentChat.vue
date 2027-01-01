<template>
  <div data-testid="agent-dialog" class="agent-surface">
      <!-- Disabled state -->
      <div
        v-if="!available"
        class="agent-disabled-card"
      >
        <div class="agent-disabled-avatar">
          <AgentAvatar
            variant="badge"
            state="idle"
            :size="72"
            enter-on-mount
          />
          <span class="agent-disabled-badge" aria-hidden="true">
            <v-icon size="16">vpn_key_off</v-icon>
          </span>
        </div>
        <div class="text-lg font-medium">
          {{ t('agent.notConfiguredTitle') }}
        </div>
        <div class="text-sm text-medium-emphasis max-w-xs">
          {{ t('agent.accessRequiredHint') }}
        </div>
        <div class="flex flex-wrap items-center justify-center gap-2 mt-1">
          <v-btn color="primary" variant="flat" prepend-icon="workspace_premium" @click="openSubscription">
            {{ t('agent.subscribeXmcl') }}
          </v-btn>
          <v-btn color="primary" variant="flat" prepend-icon="settings" @click="openSettings">
            {{ t('agent.openSettings') }}
          </v-btn>
        </div>
      </div>

      <!-- Transcript -->
      <div
        v-else
        ref="scrollEl"
        data-testid="agent-transcript"
        class="agent-transcript"
        @scroll.passive="onTranscriptScroll"
      >
        <div
          v-if="transcriptItems.length === 0 && !displayError"
          class="agent-empty-wrap"
        >
          <div class="agent-empty-card">
            <AgentAvatar
              class="agent-empty-avatar mb-3"
              variant="badge"
              state="idle"
              :size="64"
              enter-on-mount
            />
            <div class="text-sm">
              {{ emptyHint }}
            </div>
            <div class="mt-4 flex flex-col gap-2">
              <button
                v-for="s in suggestions"
                :key="s"
                type="button"
                class="suggestion-item"
                @click="quickSend(s)"
              >
                {{ s }}
              </button>
            </div>
          </div>
        </div>

        <template v-for="item in transcriptItems" :key="item.key">
          <!-- User -->
          <div v-if="item.kind === 'message' && item.message.role === 'user'" class="flex justify-end">
            <div class="bubble bubble-user">
              {{ messageText(item.message.content) }}
            </div>
          </div>

          <!-- Assistant text -->
          <div
            v-else-if="item.kind === 'message' && item.message.role === 'assistant' && messageText(item.message.content)"
            class="agent-assistant-row"
          >
            <AgentAvatar
              class="agent-assistant-avatar"
              variant="badge"
              :state="item.key === latestAssistantKey ? liveAvatarState : 'static'"
              :size="28"
            />
            <div
              class="bubble bubble-assistant md-content"
              v-html="renderAssistant(item.message.content)"
            />
          </div>

          <div v-else-if="item.kind === 'reasoning'" class="flex justify-start">
            <details
              class="agent-reasoning"
              :class="{ 'agent-reasoning--running': running && item.key === latestReasoningKey }"
            >
              <summary class="agent-reasoning__summary">
                <v-icon size="16" class="agent-reasoning__chevron">chevron_right</v-icon>
                <v-icon size="16" class="flex-shrink-0">psychology</v-icon>
                <span class="agent-reasoning__title">{{ t('agent.reasoning') }}</span>
                <span v-if="reasoningPreview(item.content)" class="agent-reasoning__preview">
                  {{ reasoningPreview(item.content) }}
                </span>
                <v-spacer />
                <v-progress-circular
                  v-if="running && item.key === latestReasoningKey"
                  indeterminate
                  size="12"
                  width="2"
                  class="flex-shrink-0"
                />
              </summary>
              <div class="agent-reasoning__body">{{ item.content }}</div>
            </details>
          </div>

          <div v-else-if="item.kind === 'passive'" class="flex justify-start">
            <AgentPassiveEventCard :event="item.event" />
          </div>

          <!-- Tool call and its result -->
          <div
            v-else-if="item.kind === 'tool'"
            class="flex flex-col items-start w-full"
          >
            <AgentToolCall :item="item" />
            <AgentMarketList
              v-if="item.presentation?.type === 'market-project-list'"
              :presentation="item.presentation"
              class="mt-2 w-full"
              @navigate="hide"
            />
            <AgentImagePreview
              v-else-if="item.presentation?.type === 'image-preview'"
              :presentation="item.presentation"
              class="mt-2 w-full"
            />
          </div>
        </template>

        <!-- Live progress -->
        <div v-if="running" class="flex justify-start">
          <div data-testid="agent-live-status" class="agent-live-card">
            <AgentAvatar
              variant="badge"
              :state="liveRunningAvatarState"
              :size="22"
            />
            <span>{{ liveStatus }}</span>
          </div>
        </div>

        <!-- User confirmation -->
        <div v-if="confirmationShown" class="flex justify-start">
          <div data-testid="agent-confirm-dialog" class="agent-confirm">
            <div class="agent-confirm__header">
              <div
                class="agent-confirm__icon"
                :class="{ 'agent-confirm__icon--destructive': confirmationRequest?.destructive }"
              >
                <AgentAvatar
                  variant="badge"
                  :state="confirmationRequest?.destructive ? 'error' : 'confirm'"
                  :size="32"
                />
              </div>
              <div class="min-w-0">
                <div class="agent-confirm__title">
                  {{ confirmationRequest?.title || t('agent.confirmTitle') }}
                </div>
                <div class="agent-confirm__message">
                  {{ confirmationRequest?.message }}
                </div>
              </div>
            </div>
            <div v-if="confirmationRequest?.details?.length" class="agent-confirm__details">
              <div v-for="detail in confirmationRequest.details" :key="detail" class="agent-confirm__detail">
                <v-icon size="15" class="flex-shrink-0">subdirectory_arrow_right</v-icon>
                <code>{{ detail }}</code>
              </div>
            </div>
            <div v-if="confirmationRequest?.presentations?.length" class="agent-confirm__presentations">
              <AgentMarketList
                v-for="presentation in confirmationRequest.presentations"
                :key="presentation.source"
                :presentation="presentation"
                readonly
              />
            </div>
            <div class="agent-confirm__actions">
              <v-btn data-testid="agent-confirm-cancel" size="small" variant="text" @click="declineConfirmation">
                {{ t('agent.confirmCancel') }}
              </v-btn>
              <v-btn
                v-if="confirmationRequest?.allowAll"
                data-testid="agent-confirm-allow-all"
                size="small"
                variant="text"
                @click="allowAllConfirmations"
              >
                {{ t('agent.confirmAllowAll') }}
              </v-btn>
              <v-btn
                data-testid="agent-confirm-accept"
                size="small"
                :color="confirmationRequest?.destructive ? 'error' : 'primary'"
                variant="flat"
                :prepend-icon="confirmationRequest?.destructive ? 'delete_outline' : 'check'"
                @click="acceptConfirmation"
              >
                {{ confirmationRequest?.confirmLabel || t('agent.confirmAccept') }}
              </v-btn>
            </div>
          </div>
        </div>

        <!-- Failures belong in the transcript: they are part of the conversation
             and are easy to miss tucked into the footer. -->
        <div v-if="displayError && !running" data-testid="agent-error" class="flex justify-start">
          <div class="agent-error">
            <AgentAvatar
              variant="badge"
              state="error"
              :size="24"
              class="agent-error__icon"
            />
            <div class="min-w-0 flex-1">
              <div class="agent-error__title">
                {{ t('agent.errorTitle') }}
              </div>
              <div class="agent-error__body">
                {{ displayError }}
              </div>
            </div>
            <v-btn
              icon="close"
              size="x-small"
              variant="text"
              class="flex-shrink-0"
              @click="dismissError"
            />
          </div>
        </div>
      </div>

      <Teleport v-if="isShown" defer to="#omni-mode-specific-controls">
        <div class="agent-mode-controls">
          <div class="agent-mode-meta text-xs text-medium-emphasis flex min-w-0 items-center gap-2">
            <span v-if="!available" class="agent-composer-status">{{ t('agent.statusDisabled') }}</span>
            <span v-else-if="developerMode" data-testid="agent-context-usage" class="tabular-nums" :title="contextUsageTitle">
              Context {{ contextUsageLabel }}
            </span>
          </div>
          <v-btn
            class="agent-new-conversation"
            icon="add_comment"
            size="small"
            variant="text"
            :disabled="running || !available"
            :title="t('agent.reset')"
            @click="startNewConversation"
          />
          <v-menu location="bottom end">
            <template #activator="{ props: menuProps }">
              <v-btn
                v-bind="menuProps"
                class="agent-selector"
                size="small"
                variant="text"
                :prepend-icon="selectedAgent === 'css' ? 'code' : undefined"
                append-icon="arrow_drop_down"
                :aria-label="selectedAgent === 'css' ? t('setting.customCss.assistantTitle') : t('agent.title')"
              >
                <template v-if="selectedAgent !== 'css'" #prepend>
                  <AgentAvatar
                    variant="mono"
                    :state="running ? liveRunningAvatarState : 'static'"
                    :size="16"
                  />
                </template>
                {{ selectedAgent === 'css' ? t('setting.customCss.assistantTitle') : t('agent.title') }}
              </v-btn>
            </template>
            <v-list density="compact" nav min-width="180">
              <v-list-item
                data-testid="agent-switch-common"
                :active="selectedAgent === 'common'"
                :aria-label="t('agent.title')"
                @click="selectedAgent = 'common'"
              >
                <template #prepend>
                  <v-icon>
                    <AgentAvatar variant="mono" state="static" :size="20" />
                  </v-icon>
                </template>
                <v-list-item-title>{{ t('agent.title') }}</v-list-item-title>
              </v-list-item>
              <v-list-item
                data-testid="agent-switch-css"
                prepend-icon="code"
                :active="selectedAgent === 'css'"
                :aria-label="t('setting.customCss.assistantTitle')"
                @click="selectedAgent = 'css'"
              >
                <v-list-item-title>{{ t('setting.customCss.assistantTitle') }}</v-list-item-title>
              </v-list-item>
            </v-list>
          </v-menu>
      </div>
      </Teleport>
  </div>
</template>

<script lang="ts" setup>
import AgentAvatar, { type AgentAvatarState } from '@/components/AgentAvatar.vue'
import AgentImagePreview from '@/components/AgentImagePreview.vue'
import AgentMarketList from '@/components/AgentMarketList.vue'
import AgentPassiveEventCard from '@/components/AgentPassiveEventCard.vue'
import AgentToolCall from '@/components/AgentToolCall.vue'
import { kAgent, useCssAgent } from '@/composables/agent'
import { useAgentConfirmation } from '@/composables/agent/confirm'
import { projectAgentTranscript } from '@/composables/agent/projection'
import { useAgentRouteReturn } from '@/composables/agent/routeReturn'
import { useAgentSettings } from '@/composables/agent/settings'
import { useAgentChatStatus, usePendingAgentKind } from '@/composables/agentChat'
import { useMarkdown } from '@/composables/markdown'
import { useOmniDialog } from '@/composables/omniDialog'
import { kSettingsState } from '@/composables/setting'
import { injection } from '@/util/inject'
import { computed, nextTick, ref, watch } from 'vue'
import type { AgentContentPart as ContentPart } from '@xmcl/runtime-api'

const { t } = useI18n()

const commonAgent = injection(kAgent)
const agentSettings = useAgentSettings()
const { state: settingsState } = injection(kSettingsState)
useAgentRouteReturn()

// A global-scope CSS assistant shown side-by-side with the common agent and
// switchable from the dialog header. Reuses the global CSS conversation key so
// it continues the same thread used on the settings page.
const cssAgent = useCssAgent()

const selectedAgent = ref<'common' | 'css'>('common')
const activeAgent = computed(() => (selectedAgent.value === 'css' ? cssAgent : commonAgent))

const available = computed(() => activeAgent.value.available.value)
const running = computed(() => activeAgent.value.running.value)
const runError = computed(() => activeAgent.value.runError.value)
const messages = computed(() => activeAgent.value.messages.value)
const events = computed(() => activeAgent.value.events.value)
const contextUsage = computed(() => activeAgent.value.contextUsage.value)
const developerMode = computed(() => settingsState.value?.developerMode ?? false)
const numberFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const contextUsageLabel = computed(() => {
  const { usedTokens, contextWindow } = contextUsage.value
  const used = usedTokens ? numberFormat.format(usedTokens) : '—'
  const percent = usedTokens ? ` (${Math.round(usedTokens / contextWindow * 100)}%)` : ''
  return `${used} / ${numberFormat.format(contextWindow)}${percent}`
})
const contextUsageTitle = computed(() => {
  const { usedTokens, contextWindow } = contextUsage.value
  return `${usedTokens.toLocaleString('en-US')} / ${contextWindow.toLocaleString('en-US')} tokens`
})

const { render: renderMd } = useMarkdown()
const chatStatus = useAgentChatStatus()
const isShown = chatStatus.shown
const input = useOmniDialog().agentInput
const lastError = ref('')
const scrollEl = ref<HTMLElement | null>(null)
const followTranscript = ref(true)

const pendingAgentKind = usePendingAgentKind()
// Select the requested agent, load its conversation, then scroll to the latest
// message — all in one watcher so the scroll happens after the async load.
watch(isShown, async (visible, wasVisible) => {
  if (!visible || wasVisible) return
  await agentSettings.refreshStatus().catch((error) => {
    lastError.value = error instanceof Error ? error.message : String(error)
  })
  const kind = pendingAgentKind.value
  pendingAgentKind.value = 'common'
  if (kind === 'css') {
    selectedAgent.value = 'css'
  } else {
    selectedAgent.value = 'common'
    if (!commonAgent.running.value) {
      await commonAgent.loadConversationForCurrentInstance()
    }
  }
  followTranscript.value = true
  await nextTick()
  scrollTranscriptToBottom()
}, { immediate: true })

const transcriptItems = computed(() => projectAgentTranscript(messages.value))
const latestReasoningKey = computed(() => transcriptItems.value.findLast(item => item.kind === 'reasoning')?.key)
const latestAssistantKey = computed(() =>
  transcriptItems.value.findLast(
    item => item.kind === 'message' && item.message.role === 'assistant' && Boolean(messageText(item.message.content)),
  )?.key,
)
const {
  request: confirmationRequest,
  shown: confirmationShown,
  accept: acceptConfirmation,
  allowAll: allowAllConfirmations,
  decline: declineConfirmation,
} = useAgentConfirmation()

function formatToolCallLabel(name: string, args: Record<string, unknown> | undefined): string {
  if (name === 'invoke_tool' && typeof args?.name === 'string' && args.name.trim()) {
    return args.name.trim()
  }
  if ((name === 'read' || name === 'write' || name === 'search') && typeof args?.path === 'string' && args.path.trim()) {
    return `${name} ${args.path.trim()}`
  }
  return name
}

function reasoningPreview(content: string): string {
  const firstLine = content.trim().split('\n')[0]?.trim() ?? ''
  return firstLine.length > 90 ? `${firstLine.slice(0, 90)}...` : firstLine
}

const isCallingTool = computed(() => {
  for (let i = events.value.length - 1; i >= 0; i--) {
    const e = events.value[i]
    if (e.type === 'tool_start' && e.toolCall) return true
    if (e.type === 'tool_end' || e.type === 'message_delta') return false
  }
  return false
})

const liveRunningAvatarState = computed<AgentAvatarState>(() => (isCallingTool.value ? 'working' : 'thinking'))

const liveAvatarState = computed<AgentAvatarState>(() => {
  if (running.value) return liveRunningAvatarState.value
  if (confirmationShown.value) return confirmationRequest.value?.destructive ? 'error' : 'confirm'
  if (displayError.value) return 'error'
  return 'idle'
})

const liveStatus = computed(() => {
  for (let i = events.value.length - 1; i >= 0; i--) {
    const e = events.value[i]
    if (e.type === 'tool_start' && e.toolCall) {
      return t('agent.callingTool', { name: formatToolCallLabel(e.toolCall.name, e.toolCall.arguments) })
    }
    if (e.type === 'tool_end' || e.type === 'message_delta') return t('agent.thinking')
  }
  return t('agent.thinking')
})
const displayError = computed(() => {
  const raw = lastError.value || runError.value
  if (!raw) return ''
  if (raw.toLowerCase().includes('ai_balance_insufficient')) {
    return t('agent.aiBalanceInsufficient')
  }
  return raw
})
function dismissError() {
  lastError.value = ''
  activeAgent.value.runError.value = ''
}

const suggestions = computed(() => (selectedAgent.value === 'css'
  ? [
    t('setting.customCss.assistantSuggestion1'),
    t('setting.customCss.assistantSuggestion2'),
  ]
  : [
    t('agent.suggestion1'),
    t('agent.suggestion2'),
    t('agent.suggestion3'),
  ]))

const emptyHint = computed(() => (selectedAgent.value === 'css'
  ? t('setting.customCss.assistantHint')
  : t('agent.emptyHint')))

// Clear any transient error and reload conversation when switching agents.
watch(selectedAgent, async (agent) => {
  lastError.value = ''
  followTranscript.value = true
  if (agent === 'common') {
    await commonAgent.loadConversationForCurrentInstance().catch(() => undefined)
  }
  await nextTick()
  scrollTranscriptToBottom()
})

function messageText(content: string | ContentPart[] | null | undefined): string {
  if (!content) return ''
  if (typeof content === 'string') return content
  return content.map((p) => (p.type === 'text' ? p.text : '[image]')).join('')
}

function renderAssistant(content: string | ContentPart[] | null | undefined): string {
  return renderMd(messageText(content))
}

async function onSend() {
  const text = input.value.trim()
  if (!text || running.value || !available.value) return
  input.value = ''
  lastError.value = ''
  try {
    await activeAgent.value.send(text)
  } catch (err) {
    lastError.value = err instanceof Error ? err.message : String(err)
  }
}

function quickSend(text: string) {
  input.value = text
  onSend()
}

function hide() { isShown.value = false }
async function startNewConversation() {
  lastError.value = ''
  try {
    await activeAgent.value.reset()
  } catch (err) {
    lastError.value = err instanceof Error ? err.message : String(err)
  }
}
function abort() { activeAgent.value.abort() }

defineExpose({
  available,
  running,
  send: onSend,
  abort,
})

const { push } = useRouter()
function openSettings() {
  hide()
  push({ path: '/setting', query: { target: 'agent' } })
}
function openSubscription() {
  hide()
  push({ path: '/multiplayer', query: { target: 'billing' } })
}

function onTranscriptScroll() {
  const el = scrollEl.value
  if (el) followTranscript.value = el.scrollHeight - el.scrollTop - el.clientHeight <= 32
}

function scrollTranscriptToBottom() {
  const el = scrollEl.value
  if (!el) return
  el.scrollTop = el.scrollHeight
  followTranscript.value = true
}

// Follow new output and failures only while the user remains at the bottom.
watch([transcriptItems, events, confirmationShown, displayError], async () => {
  if (!followTranscript.value) return
  await nextTick()
  if (followTranscript.value) scrollTranscriptToBottom()
})

</script>

<style scoped>
.bubble {
  max-width: 100%;
  min-width: 0;
  padding: 9px 13px;
  border-radius: 12px;
  font-size: 13px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.18));
  box-shadow: 0 4px 14px rgb(0 0 0 / 0.22);
}
.bubble-user {
  background: rgba(var(--v-theme-primary), 0.9);
  color: rgb(var(--v-theme-on-primary));
  border-color: rgb(var(--v-theme-primary));
  border-bottom-right-radius: 4px;
  max-width: 85%;
}
.agent-assistant-row {
  display: flex;
  align-items: flex-start;
  justify-content: flex-start;
  gap: 8px;
  min-width: 0;
}
.agent-assistant-avatar {
  margin-top: 3px;
  box-shadow: 0 0 0 1px rgba(var(--v-theme-on-surface), 0.14);
}
.agent-empty-avatar {
  box-shadow:
    0 0 0 1px rgba(var(--v-theme-on-surface), 0.14),
    0 8px 24px rgba(var(--v-theme-primary), 0.18);
}
.bubble-assistant {
  background: rgb(var(--v-theme-surface));
  border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.18));
  border-bottom-left-radius: 4px;
  max-width: calc(95% - 36px);
}
.agent-reasoning {
  width: 100%;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.12));
  border-left: 2px solid rgba(var(--v-theme-primary), 0.5);
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.03);
  overflow: hidden;
}
.agent-reasoning--running {
  border-left-color: rgb(var(--v-theme-primary));
}
.agent-reasoning__summary {
  display: flex;
  align-items: center;
  min-height: 32px;
  gap: 6px;
  padding: 3px 8px;
  color: rgba(var(--v-theme-on-surface), 0.72);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  list-style: none;
  user-select: none;
}
.agent-reasoning__summary::-webkit-details-marker {
  display: none;
}
.agent-reasoning__summary:hover,
.agent-reasoning--running .agent-reasoning__summary {
  color: rgb(var(--v-theme-primary));
}
.agent-reasoning__chevron {
  flex-shrink: 0;
  transition: transform 0.15s ease;
}
.agent-reasoning[open] .agent-reasoning__chevron {
  transform: rotate(90deg);
}
.agent-reasoning__title {
  flex-shrink: 0;
}
.agent-reasoning__preview {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: rgba(var(--v-theme-on-surface), 0.5);
  font-size: 11px;
  font-weight: 400;
}
.agent-reasoning[open] .agent-reasoning__preview {
  display: none;
}
.agent-reasoning__body {
  max-height: 220px;
  overflow-y: auto;
  padding: 8px 10px;
  border-top: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
  color: rgba(var(--v-theme-on-surface), 0.78);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
}
.md-content {
  white-space: normal;
}
.md-content :deep(> *:first-child) {
  margin-top: 0;
}
.md-content :deep(> *:last-child) {
  margin-bottom: 0;
}
.md-content :deep(p) {
  margin: 0 0 8px;
}
.md-content :deep(ul),
.md-content :deep(ol) {
  margin: 0 0 8px;
  padding-left: 20px;
}
.md-content :deep(li) {
  margin: 2px 0;
}
.md-content :deep(li > ul),
.md-content :deep(li > ol) {
  margin: 2px 0;
}
.md-content :deep(h1),
.md-content :deep(h2),
.md-content :deep(h3),
.md-content :deep(h4) {
  margin: 10px 0 6px;
  font-weight: 600;
  line-height: 1.3;
}
.md-content :deep(h1) { font-size: 1.25em; }
.md-content :deep(h2) { font-size: 1.15em; }
.md-content :deep(h3) { font-size: 1.05em; }
.md-content :deep(h4) { font-size: 1em; }
.md-content :deep(code) {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.85em;
  background: rgba(var(--v-theme-on-surface), 0.12);
  padding: 1px 4px;
  border-radius: 4px;
  word-break: break-word;
}
.md-content :deep(pre) {
  margin: 0 0 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.1);
  overflow-x: auto;
  max-width: 100%;
}
.md-content :deep(pre code) {
  background: transparent;
  padding: 0;
  white-space: pre;
  word-break: normal;
  font-size: 0.85em;
}
.md-content :deep(a) {
  color: rgb(var(--v-theme-primary));
  text-decoration: underline;
  word-break: break-word;
}
.md-content :deep(blockquote) {
  margin: 0 0 8px;
  padding-left: 10px;
  border-left: 3px solid rgba(var(--v-theme-on-surface), 0.2);
  color: rgba(var(--v-theme-on-surface), 0.75);
}
.md-content :deep(table) {
  border-collapse: collapse;
  display: block;
  max-width: 100%;
  overflow-x: auto;
  margin: 0 0 8px;
}
.md-content :deep(th),
.md-content :deep(td) {
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.15));
  padding: 4px 8px;
  text-align: left;
}
.md-content :deep(hr) {
  border: none;
  border-top: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.15));
  margin: 10px 0;
}
.md-content :deep(img) {
  max-width: 100%;
  height: auto;
}
.suggestion-item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 8px 12px;
  border-radius: 10px;
  font-size: 13px;
  line-height: 1.4;
  color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.1);
  border: 1px solid rgba(var(--v-theme-primary), 0.25);
  cursor: pointer;
  white-space: normal;
  overflow-wrap: anywhere;
  transition: background 0.15s ease;
}
.suggestion-item:hover {
  background: rgba(var(--v-theme-primary), 0.18);
}
.agent-surface {
  display: flex;
  width: var(--omni-content-width, 720px);
  height: auto;
  max-height: none;
  max-width: 100%;
  min-height: 0;
  flex: 1 1 auto;
  align-self: center;
  flex-direction: column;
  gap: 8px;
  box-sizing: border-box;
  overflow: hidden;
  --surface-blur: 0px;
  --surface-dialog-blur: 0px;
  --surface-border: none;
  --surface-shadow: none;
  --surface-bg: transparent;
  --surface-dialog-bg: transparent;
  --surface-dialog-radius: 0px;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
  background: transparent !important;
  box-shadow: none !important;
}
.agent-empty-card,
.agent-disabled-card,
.agent-live-card {
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.16));
  /* Match the omnidialog input card so the stacked surfaces share corners. */
  border-radius: 18px;
  background: rgb(var(--v-theme-surface));
  box-shadow: 0 6px 20px rgb(0 0 0 / 0.22);
}
.agent-empty-card,
.agent-disabled-card {
  background: var(--color-dialog-bg, var(--color-card-bg, rgb(var(--v-theme-surface))));
  -webkit-backdrop-filter: blur(var(--blur-dialog, var(--blur-card, 0px)));
  backdrop-filter: blur(var(--blur-dialog, var(--blur-card, 0px)));
}
.agent-mode-controls {
  display: flex;
  width: 100%;
  min-height: 32px;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.agent-mode-meta {
  flex: 1 1 260px;
}
.agent-new-conversation {
  margin-inline-start: auto;
}
.agent-composer-status {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agent-transcript {
  display: flex;
  width: calc(100% + 6px);
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  box-sizing: border-box;
  margin-inline: -3px;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 3px;
  scrollbar-gutter: stable;
}
.agent-empty-wrap {
  display: flex;
  min-height: 100%;
  align-items: center;
  justify-content: center;
  padding: 16px;
  text-align: center;
}
.agent-empty-card {
  width: 100%;
  max-width: 420px;
  padding: 24px;
  color: rgba(var(--v-theme-on-surface), 0.72);
}
.agent-disabled-card {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  padding: 32px;
  text-align: center;
}
.agent-disabled-avatar {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  box-shadow:
    0 0 0 1px rgba(var(--v-theme-on-surface), 0.14),
    0 10px 28px rgba(var(--v-theme-primary), 0.16);
}
.agent-disabled-badge {
  position: absolute;
  right: -2px;
  bottom: -2px;
  display: inline-flex;
  width: 26px;
  height: 26px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgb(var(--v-theme-warning));
  color: rgb(var(--v-theme-on-warning, 18, 23, 26));
  box-shadow: 0 0 0 3px rgb(var(--v-theme-surface));
}
.agent-live-card {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 11px;
  color: rgba(var(--v-theme-on-surface), 0.7);
  font-size: 12px;
}
.agent-error {
  display: flex;
  max-width: 85%;
  min-width: 0;
  align-items: flex-start;
  gap: 9px;
  padding: 9px 13px;
  border-radius: 12px;
  border: 1px solid rgba(var(--v-theme-error), 0.5);
  background: rgba(var(--v-theme-error), 0.12);
}
.agent-error__icon {
  margin-top: 1px;
  flex-shrink: 0;
}
.agent-error__title {
  color: rgb(var(--v-theme-error));
  font-size: 13px;
  font-weight: 600;
  line-height: 1.45;
}
.agent-error__body {
  margin-top: 2px;
  color: rgba(var(--v-theme-on-surface), 0.8);
  font-size: 12.5px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
}
.agent-confirm {
  display: flex;
  width: 78%;
  max-width: 640px;
  max-height: calc(100vh - 16px);
  min-width: 0;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.14));
  border-radius: 8px;
  background: rgb(var(--v-theme-surface));
  box-shadow: 0 4px 14px rgb(0 0 0 / 0.22);
}
.agent-confirm__header {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr);
  align-items: start;
  gap: 9px;
  flex-shrink: 0;
  padding: 12px 13px 9px;
}
.agent-confirm__icon {
  display: flex;
  width: 32px;
  height: 32px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  box-shadow: 0 0 0 1px rgba(var(--v-theme-warning), 0.45);
}
.agent-confirm__icon--destructive {
  box-shadow: 0 0 0 1px rgba(var(--v-theme-error), 0.55);
}
.agent-confirm__title {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}
.agent-confirm__message {
  margin-top: 2px;
  color: rgba(var(--v-theme-on-surface), 0.7);
  font-size: 12.5px;
  line-height: 1.45;
}
.agent-confirm__details {
  display: flex;
  max-height: 160px;
  min-height: 0;
  flex-direction: column;
  gap: 4px;
  margin: 0 13px 9px 54px;
  overflow: auto;
}
.agent-confirm__detail {
  display: flex;
  min-height: 32px;
  align-items: flex-start;
  gap: 7px;
  padding: 7px 9px;
  border-radius: 6px;
  color: rgba(var(--v-theme-on-surface), 0.72);
  background: rgba(var(--v-theme-on-surface), 0.055);
}
.agent-confirm__detail code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.agent-confirm__presentations {
  display: flex;
  max-height: 280px;
  min-height: 0;
  flex-direction: column;
  gap: 8px;
  margin: 0 13px 9px;
  overflow: auto;
}
.agent-confirm__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex-shrink: 0;
  padding: 8px 10px;
  border-top: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.1));
  background: rgba(var(--v-theme-on-surface), 0.025);
}
@media (max-width: 700px) {
  .agent-mode-controls {
    gap: 4px;
  }
  .agent-composer-status {
    display: none;
  }
  .agent-confirm {
    width: 94%;
  }
  .agent-confirm__details {
    margin-left: 13px;
  }
  .agent-surface {
    width: 100%;
    max-width: 100%;
  }
}
</style>
