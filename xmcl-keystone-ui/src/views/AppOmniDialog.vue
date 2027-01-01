<template>
  <v-dialog v-model="shown" width="800" max-width="95vw" scrollable transition="dialog-transition">
    <div class="omni-surface" :class="`omni-surface--${mode}`">
      <div class="omni-input-card">
        <v-textarea
          ref="inputRef"
          v-model="activeInput"
          :data-testid="mode === 'command' ? 'command-palette-input' : 'agent-input'"
          :placeholder="inputPlaceholder"
          :disabled="inputDisabled"
          :readonly="inputReadonly"
          variant="plain"
          density="comfortable"
          hide-details
          auto-grow
          rows="1"
          :max-rows="mode === 'agent' ? 6 : 1"
          class="omni-input"
          @compositionstart="composing = true"
          @compositionend="composing = false"
          @keydown="onInputKeydown"
        >
          <template v-if="mode === 'agent'" #append-inner>
            <v-btn
              v-if="!agentRunning"
              icon="send"
              size="small"
              variant="text"
              color="primary"
              :disabled="inputDisabled || !activeInput.trim()"
              @click="sendAgentInput"
            />
            <v-btn
              v-else
              data-testid="agent-abort"
              icon="stop"
              size="small"
              variant="text"
              color="error"
              :title="t('agent.abort')"
              :aria-label="t('agent.abort')"
              @click="agentPanel?.abort()"
            />
          </template>
        </v-textarea>

        <v-divider class="mx-2 mt-1 mb-2" />

        <div class="omni-mode-controls">
          <v-btn-toggle
            v-if="agentEnabled"
            v-model="mode"
            density="compact"
            variant="outlined"
            color="primary"
            mandatory
            divided
          >
            <v-btn value="command" size="x-small">
              <v-icon size="small" start>search</v-icon>
              {{ t('commandPalette.commands') }}
            </v-btn>
            <v-btn v-if="agentEnabled" value="agent" size="x-small">
              <AgentAvatar
                variant="mono"
                :state="agentRunning ? 'working' : 'static'"
                :size="15"
                class="mr-1"
              />
              {{ t('agent.title') }}
            </v-btn>
          </v-btn-toggle>
          <v-divider class="my-1" />
          <div id="omni-mode-specific-controls" class="omni-mode-specific-controls" />
        </div>
      </div>
      <AppCommandPalette
        ref="commandPanel"
        v-show="mode === 'command'"
        :agent-enabled="agentEnabled"
      />
      <AppAgentChat v-if="agentEnabled" ref="agentPanel" v-show="mode === 'agent'" />
    </div>
  </v-dialog>
</template>

<script lang="ts" setup>
import AgentAvatar from '@/components/AgentAvatar.vue'
import { useOmniDialog } from '@/composables/omniDialog'
import { shouldSubmitAgentInput } from '@/composables/agent/input'
import AppAgentChat from '@/views/AppAgentChat.vue'
import AppCommandPalette from '@/views/AppCommandPalette.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  agentEnabled: boolean
}>()

const { t } = useI18n()
const { shown, mode, commandInput, agentInput, open, close } = useOmniDialog()
const commandPanel = ref<InstanceType<typeof AppCommandPalette> | null>(null)
const agentPanel = ref<InstanceType<typeof AppAgentChat> | null>(null)
const inputRef = ref<{ $el: HTMLElement } | null>(null)
const composing = ref(false)

const activeInput = computed({
  get: () => (mode.value === 'command' ? commandInput.value : agentInput.value),
  set: (value) => {
    if (mode.value === 'command') commandInput.value = value
    else agentInput.value = value
  },
})
const agentAvailable = computed(() => agentPanel.value?.available ?? false)
const agentRunning = computed(() => agentPanel.value?.running ?? false)
const inputDisabled = computed(() => mode.value === 'agent' && !agentAvailable.value)
const inputReadonly = computed(
  () => mode.value === 'command' && (commandPanel.value?.inputReadonly ?? false),
)
const inputPlaceholder = computed(() =>
  mode.value === 'command'
    ? t('commandPalette.placeholder')
    : agentAvailable.value
      ? t('agent.inputPlaceholder')
      : t('agent.disabledPlaceholder'),
)

function sendAgentInput() {
  void agentPanel.value?.send()
}

function onInputKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    return
  }
  if (mode.value === 'agent') {
    if (!shouldSubmitAgentInput(event, composing.value)) return
    event.preventDefault()
    sendAgentInput()
    return
  }
  if (event.altKey && event.key === 'Enter') {
    if (!props.agentEnabled) return
    event.preventDefault()
    commandPanel.value?.askAi()
    return
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    commandPanel.value?.moveSelection(event.key === 'ArrowDown' ? 1 : -1)
  } else if (event.key === 'ArrowRight') {
    commandPanel.value?.onArrowForward(event)
  } else if (event.key === 'ArrowLeft') {
    commandPanel.value?.onArrowBack(event)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    commandPanel.value?.invokeSelected()
  }
}

watch(
  () => props.agentEnabled,
  (enabled) => {
    if (!enabled && mode.value === 'agent') {
      if (shown.value) close()
      mode.value = 'command'
    }
  },
)

watch([shown, mode], async ([visible]) => {
  if (!visible) return
  await nextTick()
  requestAnimationFrame(() => {
    inputRef.value?.$el
      .querySelector<HTMLTextAreaElement>('textarea:not([aria-hidden="true"])')
      ?.focus()
  })
})
</script>

<style scoped>
.omni-surface {
  display: flex;
  width: 100%;
  height: 85vh;
  max-height: 85vh;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  --surface-blur: 0px;
  --surface-dialog-blur: 0px;
  --surface-border: none;
  --surface-shadow: none;
  --surface-bg: transparent;
  --surface-dialog-bg: transparent;
  --surface-dialog-radius: 0px;
  --omni-content-width: 720px;
  transform: translateY(clamp(24px, 5vh, 48px));
  background: transparent !important;
  /* Even blur(0px) creates a backdrop root that hides the page from child filters. */
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
}

.omni-surface--command {
  align-items: center;
}

.omni-input-card {
  width: var(--omni-content-width);
  max-width: 100%;
  flex: 0 0 auto;
  align-self: center;
  overflow: hidden;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.16));
  border-radius: 8px;
  background: var(--color-dialog-bg, var(--color-card-bg, rgb(var(--v-theme-surface))));
  -webkit-backdrop-filter: blur(var(--blur-dialog, var(--blur-card, 0px)));
  backdrop-filter: blur(var(--blur-dialog, var(--blur-card, 0px)));
  box-shadow: 0 6px 20px rgb(0 0 0 / 0.22);
}

.omni-input {
  padding: 6px 10px 3px;
}

.omni-input :deep(.v-field) {
  min-height: 40px;
}

.omni-input :deep(.v-field__append-inner) {
  align-items: center;
  padding-top: 0;
}

.omni-input :deep(textarea) {
  font-size: 13px;
  line-height: 1.45;
}

.omni-mode-controls {
  display: flex;
  min-height: 44px;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  padding: 0px 10px;
}

.omni-mode-controls > .v-btn-toggle {
  align-self: flex-start;
  flex: none;
}

.omni-mode-specific-controls {
  display: flex;
  min-width: 0;
  min-height: 44px;
  flex: 1 1 auto;
  align-items: center;
  padding-bottom: 4px;
}

@media (max-width: 700px) {
  .omni-surface {
    width: 100%;
    max-width: 100%;
  }
}
</style>
