<template>
  <div
    class="together-console flex flex-col gap-3"
    :data-testid="testIdPrefix"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <v-chip
          v-if="canSendCommand && onlinePlayersCount !== undefined"
          size="small"
          :color="onlinePlayersCount > 0 ? 'success' : 'default'"
          variant="tonal"
          :data-testid="`${testIdPrefix}-online-badge`"
        >
          <v-icon start size="14">group</v-icon>
          {{ t('dedicatedServer.onlineCount', { count: onlinePlayersCount }) }}
        </v-chip>
        <template v-if="canSendCommand && onlinePlayerNames.length">
          <v-chip
            v-for="player in onlinePlayerNames"
            :key="player"
            size="x-small"
            variant="outlined"
            prepend-icon="person"
          >
            {{ player }}
          </v-chip>
        </template>
      </div>
      <div class="flex items-center gap-1">
        <v-btn
          size="x-small"
          variant="text"
          :icon="autoScroll ? 'vertical_align_bottom' : 'pause'"
          :color="autoScroll ? 'primary' : undefined"
          :aria-label="t('dedicatedServer.consoleAutoScroll')"
          @click="autoScroll = !autoScroll"
        />
        <v-btn
          icon="refresh"
          variant="text"
          size="x-small"
          :loading="loading"
          :aria-label="t('shared.refresh')"
          :data-testid="`${testIdPrefix}-refresh-btn`"
          @click="fetchConsole"
        />
      </div>
    </div>

    <v-alert
      v-if="displayError"
      type="error"
      variant="tonal"
      density="compact"
      :data-testid="`${testIdPrefix}-error`"
    >
      {{ displayError }}
    </v-alert>

    <div
      ref="logContainerRef"
      class="together-console__log rounded-xl p-3 font-mono text-xs leading-relaxed"
      :class="{ 'together-console__log--compact': compact }"
      :data-testid="`${testIdPrefix}-log`"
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
        class="together-console__line whitespace-pre-wrap break-all"
        :class="lineClass(line)"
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
        :data-testid="`${testIdPrefix}-input`"
        @keyup.enter="sendCommand"
      />
      <v-btn
        color="primary"
        :loading="sending"
        :disabled="!canSendCommand || !command.trim()"
        prepend-icon="send"
        :data-testid="`${testIdPrefix}-send-btn`"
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
  </div>
</template>

<script lang="ts" setup>
import { useService } from '@/composables'
import { isRentalLive } from '@/util/dedicatedRental'
import { getErrorMessage } from '@/util/error'
import { useIntervalFn } from '@vueuse/core'
import {
  DedicatedRentalServiceKey,
  type DedicatedRentalConsoleSnapshot,
  type DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'

const props = withDefaults(defineProps<{
  service: DedicatedRentalServiceRecord
  compact?: boolean
  active?: boolean
  testIdPrefix?: string
}>(), {
  compact: false,
  active: true,
  testIdPrefix: 'together-inline-console',
})

const { t } = useI18n()
const dedicatedService = useService(DedicatedRentalServiceKey)

const loading = ref(false)
const sending = ref(false)
const autoScroll = ref(true)
const snapshot = ref<DedicatedRentalConsoleSnapshot>()
const fetchError = ref<string>()
const command = ref('')
const commandFeedback = ref<{ type: 'success' | 'error'; text: string }>()
const logContainerRef = ref<HTMLElement | null>(null)
const commandInputRef = ref<{ focus?: () => void } | null>(null)

const quickCommands = ['/list', '/op ', '/whitelist add ', '/say ', '/save-all']

const lines = computed(() => snapshot.value?.lines ?? props.service.activeAllocation?.consoleTail ?? [])

const onlinePlayersCount = computed(
  () => snapshot.value?.onlinePlayers ?? props.service.activeAllocation?.onlinePlayers,
)

const onlinePlayerNames = computed(
  () => snapshot.value?.onlinePlayerNames ?? props.service.activeAllocation?.onlinePlayerNames ?? [],
)

const displayError = computed(
  () => fetchError.value || snapshot.value?.lastError || props.service.activeAllocation?.lastError || undefined,
)

const currentStage = computed(() => snapshot.value?.stage ?? props.service.activeAllocation?.stage)

const isServerActive = computed(() => {
  const stage = currentStage.value
  return !!stage && stage !== 'released' && stage !== 'failed' && stage !== 'stopped'
})

const canSendCommand = computed(() => isRentalLive(props.service) && currentStage.value === 'ready'
  && (!snapshot.value || snapshot.value.allocationId === props.service.activeAllocation?.allocationId))

function lineClass(line: string) {
  if (/\/ERROR\]|Exception|Caused by:/i.test(line)) return 'text-red-400'
  if (/\/WARN\]/i.test(line)) return 'text-amber-300'
  if (/Done \([\d.]+s\)|joined the game|Saved the game/i.test(line)) return 'text-emerald-300'
  return ''
}

function scrollToBottom() {
  if (!autoScroll.value) return
  const el = logContainerRef.value
  if (!el) return
  el.scrollTop = el.scrollHeight
}

async function fetchConsole() {
  loading.value = true
  fetchError.value = undefined
  try {
    const { serviceId, activeAllocation } = props.service
    const next = await dedicatedService.getDedicatedRentalConsole(serviceId)
    if (props.service.serviceId !== serviceId || props.service.activeAllocation?.allocationId !== activeAllocation?.allocationId) return
    snapshot.value = next
    await nextTick()
    scrollToBottom()
  } catch (err) {
    fetchError.value = getErrorMessage(err) || t('dedicatedServer.consoleLoadError')
  } finally {
    loading.value = false
  }
}

function applyQuickCommand(preset: string) {
  command.value = preset
  if (!preset.endsWith(' ')) {
    void sendCommand()
    return
  }
  commandInputRef.value?.focus?.()
}

async function sendCommand() {
  const trimmed = command.value.trim()
  if (!trimmed || !canSendCommand.value) return
  sending.value = true
  commandFeedback.value = undefined
  try {
    await dedicatedService.sendDedicatedRentalConsoleCommand(props.service.serviceId, trimmed)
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
    if (isServerActive.value && !loading.value) {
      void fetchConsole()
    }
  },
  4000,
  { immediate: false },
)

watch(
  () => [props.active, props.service.serviceId, props.service.activeAllocation?.allocationId, isServerActive.value] as const,
  ([enabled, serviceId, , serverActive]) => {
    if (enabled && serviceId) {
      void fetchConsole()
      if (serverActive) {
        resume()
      } else {
        pause()
      }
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
.together-console__log {
  height: 260px;
  overflow-y: auto;
  background: rgba(8, 12, 20, 0.84);
  color: #e5e7eb;
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.12));
}

.together-console__log--compact {
  height: 170px;
}

.together-console__line + .together-console__line {
  margin-top: 1px;
}
</style>
