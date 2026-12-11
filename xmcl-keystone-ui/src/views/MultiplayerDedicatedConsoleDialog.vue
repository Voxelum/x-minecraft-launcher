<template>
  <v-dialog
    :model-value="modelValue"
    max-width="760"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card v-if="service" data-testid="dedicated-console-dialog">
      <v-card-item>
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <v-icon color="primary" size="20">terminal</v-icon>
              <span class="text-lg font-semibold truncate">
                {{ service.name }} · {{ t('dedicatedServer.consoleTitle') }}
              </span>
              <v-chip
                v-if="onlinePlayersCount !== undefined"
                size="x-small"
                color="success"
                variant="tonal"
                data-testid="dedicated-console-online-badge"
              >
                <v-icon start size="12">group</v-icon>
                {{ t('dedicatedServer.onlineCount', { count: onlinePlayersCount }) }}
              </v-chip>
            </div>
            <div v-if="onlinePlayerNames.length" class="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span class="text-xs opacity-65">{{ t('dedicatedServer.onlinePlayersLabel') }}</span>
              <v-chip
                v-for="player in onlinePlayerNames"
                :key="player"
                size="x-small"
                variant="outlined"
              >
                {{ player }}
              </v-chip>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1">
            <v-btn
              icon="refresh"
              variant="text"
              size="small"
              :loading="loading"
              :aria-label="t('shared.refresh')"
              data-testid="dedicated-console-refresh-btn"
              @click="fetchConsole"
            />
            <v-btn
              icon="close"
              variant="text"
              size="small"
              :aria-label="t('shared.close')"
              @click="emit('update:modelValue', false)"
            />
          </div>
        </div>
      </v-card-item>

      <v-card-text class="flex flex-col gap-3 pt-1">
        <v-alert
          v-if="displayError"
          type="error"
          variant="tonal"
          density="compact"
          data-testid="dedicated-console-last-error"
        >
          {{ displayError }}
        </v-alert>

        <div
          ref="logContainerRef"
          class="console-log-box rounded-lg p-3 font-mono text-xs leading-relaxed"
          data-testid="dedicated-console-log"
        >
          <div v-if="loading && !lines.length" class="opacity-60">
            {{ t('dedicatedServer.consoleLoading') }}
          </div>
          <div v-else-if="!lines.length" class="opacity-60">
            {{ t('dedicatedServer.consoleEmpty') }}
          </div>
          <div
            v-for="(line, idx) in lines"
            :key="idx"
            class="whitespace-pre-wrap break-all"
          >
            {{ line }}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-xs opacity-60">{{ t('dedicatedServer.consoleQuickCommands') }}</span>
          <v-chip
            v-for="preset in quickCommands"
            :key="preset"
            size="x-small"
            variant="tonal"
            :disabled="!canSendCommand"
            @click="applyQuickCommand(preset)"
          >
            {{ preset }}
          </v-chip>
        </div>

        <div class="flex items-center gap-2">
          <v-text-field
            ref="commandInputRef"
            v-model="command"
            density="compact"
            hide-details
            variant="outlined"
            prepend-inner-icon="chevron_right"
            :placeholder="t('dedicatedServer.consoleCommandPlaceholder')"
            :disabled="!canSendCommand || sending"
            data-testid="dedicated-console-command-input"
            @keyup.enter="sendCommand"
          />
          <v-btn
            color="primary"
            :loading="sending"
            :disabled="!canSendCommand || !command.trim()"
            prepend-icon="send"
            data-testid="dedicated-console-send-btn"
            @click="sendCommand"
          >
            {{ t('dedicatedServer.consoleSend') }}
          </v-btn>
        </div>

        <v-alert
          v-if="commandFeedback"
          :type="commandFeedback.type"
          variant="tonal"
          density="compact"
          closable
          @click:close="commandFeedback = undefined"
        >
          {{ commandFeedback.text }}
        </v-alert>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import { getErrorMessage } from '@/util/error'
import { useIntervalFn } from '@vueuse/core'
import {
  DedicatedRentalServiceKey,
  type DedicatedRentalConsoleSnapshot,
  type DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'

const props = defineProps<{
  modelValue: boolean
  service?: DedicatedRentalServiceRecord
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
}>()

const { t } = useI18n()
const dedicatedService = useService(DedicatedRentalServiceKey)

const loading = ref(false)
const sending = ref(false)
const snapshot = ref<DedicatedRentalConsoleSnapshot>()
const fetchError = ref<string>()
const command = ref('')
const commandFeedback = ref<{ type: 'success' | 'error'; text: string }>()
const logContainerRef = ref<HTMLElement | null>(null)
const commandInputRef = ref<{ focus?: () => void } | null>(null)

const quickCommands = ['/op ', '/whitelist add ', '/say ', '/list']

const lines = computed(() => snapshot.value?.lines ?? props.service?.activeAllocation?.consoleTail ?? [])

const onlinePlayersCount = computed(
  () => snapshot.value?.onlinePlayers ?? props.service?.activeAllocation?.onlinePlayers,
)

const onlinePlayerNames = computed(
  () => snapshot.value?.onlinePlayerNames ?? props.service?.activeAllocation?.onlinePlayerNames ?? [],
)

const displayError = computed(
  () => fetchError.value || snapshot.value?.lastError || props.service?.activeAllocation?.lastError || undefined,
)

const isServerActive = computed(() => {
  const stage = snapshot.value?.stage ?? props.service?.activeAllocation?.stage
  return !!stage && stage !== 'released' && stage !== 'failed'
})

const canSendCommand = computed(() => {
  const stage = snapshot.value?.stage ?? props.service?.activeAllocation?.stage
  return stage === 'ready'
})

async function fetchConsole() {
  if (!props.service) return
  loading.value = true
  fetchError.value = undefined
  try {
    snapshot.value = await dedicatedService.getDedicatedRentalConsole(props.service.serviceId)
    await nextTick()
    scrollToBottom()
  } catch (err) {
    fetchError.value = getErrorMessage(err) || t('dedicatedServer.consoleLoadError')
  } finally {
    loading.value = false
  }
}

function scrollToBottom() {
  const el = logContainerRef.value
  if (!el) return
  el.scrollTop = el.scrollHeight
}

function applyQuickCommand(preset: string) {
  command.value = preset
  commandInputRef.value?.focus?.()
}

async function sendCommand() {
  const service = props.service
  const trimmed = command.value.trim()
  if (!service || !trimmed || !canSendCommand.value) return
  sending.value = true
  commandFeedback.value = undefined
  try {
    await dedicatedService.sendDedicatedRentalConsoleCommand(service.serviceId, trimmed)
    command.value = ''
    commandFeedback.value = {
      type: 'success',
      text: t('dedicatedServer.consoleCommandSent', { command: trimmed }),
    }
    void fetchConsole()
  } catch (err) {
    commandFeedback.value = {
      type: 'error',
      text: getErrorMessage(err) || t('dedicatedServer.consoleCommandError'),
    }
  } finally {
    sending.value = false
  }
}

const { pause, resume } = useIntervalFn(
  () => {
    if (props.modelValue && isServerActive.value && !loading.value) {
      void fetchConsole()
    }
  },
  4000,
  { immediate: false },
)

watch(
  () => [props.modelValue, props.service?.serviceId] as const,
  ([open, serviceId]) => {
    if (open && serviceId) {
      snapshot.value = undefined
      fetchError.value = undefined
      commandFeedback.value = undefined
      void fetchConsole()
      resume()
    } else {
      pause()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  pause()
})
</script>

<style scoped>
.console-log-box {
  height: 320px;
  overflow-y: auto;
  background: rgba(0, 0, 0, 0.78);
  color: #e5e7eb;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.12));
}
</style>
