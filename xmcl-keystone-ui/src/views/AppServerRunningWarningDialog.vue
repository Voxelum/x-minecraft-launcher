<template>
  <v-dialog v-model="shown" :width="520" :persistent="true" transition="dialog-transition">
    <v-card class="relative">
      <div class="flex flex-col items-center px-8 py-4 text-center">
        <v-avatar color="warning" variant="tonal" size="72" rounded="xl" class="mt-2">
          <v-icon size="36" color="warning"> warning </v-icon>
        </v-avatar>
        <h3 class="mb-3 text-xl font-bold">
          {{
            variant === 'starting'
              ? t('server.closeWhileStartingTitle')
              : t('server.closeWhileRunningTitle')
          }}
        </h3>
        <p class="max-w-prose text-sm opacity-70 leading-relaxed">
          {{
            variant === 'starting'
              ? t('server.closeWhileStartingBody')
              : t('server.closeWhileRunningBody')
          }}
        </p>
      </div>

      <v-divider class="opacity-50 mx-4" />

      <v-card-actions class="px-6 pb-6 pt-4">
        <v-spacer />
        <v-btn variant="text" rounded="pill" class="px-3" @click="respond(false)">
          {{ t('shared.cancel') }}
        </v-btn>
        <v-btn color="error" variant="flat" rounded="pill" class="px-3" @click="respond(true)">
          {{ t('server.closeWhileRunningQuit') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useRunningServers } from '@/composables/runningServers'
import { useService } from '@/composables/service'
import { LaunchServiceKey } from '@xmcl/runtime-api'

const { t } = useI18n()
const service = useService(LaunchServiceKey)
const { launchingCount } = useRunningServers()

const shown = ref(false)
const variant = ref<'running' | 'starting'>('running')

// The main process intercepts window close and asks whether a dedicated
// server is still running or starting: spawned servers are detached, so
// quitting orphans them, and a relaunched launcher can no longer manage
// them (the process registry lives in memory). A launch still in its
// pre-spawn phase is covered by the launching mark. Answer immediately
// when nothing is running so ordinary closes stay instant.
async function onRequestCloseConfirmation() {
  let serverCount = 0
  try {
    serverCount = (await service.getGameProcesses()).filter((p) => p.side === 'server').length
  } catch {
    // Fail open: never trap the user behind a dialog that cannot be confirmed.
    serverCount = 0
  }
  if (serverCount > 0) {
    variant.value = 'running'
    shown.value = true
    // Ack with "not quitting (yet)" so the main process's grace timer does
    // not force-close the window while the user is deciding.
    windowController.respondToCloseConfirmation(false)
    return
  }
  if (launchingCount.value > 0) {
    variant.value = 'starting'
    shown.value = true
    windowController.respondToCloseConfirmation(false)
    return
  }
  windowController.respondToCloseConfirmation(true)
}

function respond(confirmed: boolean) {
  shown.value = false
  windowController.respondToCloseConfirmation(confirmed)
}

onMounted(() => windowController.on('confirm-close-request', onRequestCloseConfirmation))
onBeforeUnmount(() =>
  windowController.removeListener('confirm-close-request', onRequestCloseConfirmation),
)
</script>
