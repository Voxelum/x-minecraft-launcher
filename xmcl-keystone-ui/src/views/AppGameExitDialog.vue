<template>
  <v-dialog v-model="data.isShown">
    <v-card class="visible-scroll flex flex-col overflow-auto">
      <v-toolbar color="error" class="px-2">
        <v-icon class="ml-2" size="22" aria-hidden="true">error_outline</v-icon>
        <v-toolbar-title class="white--text !ml-2">
          {{ data.isCrash ? t('launchFailed.crash') : t('launchFailed.title') }}
        </v-toolbar-title>

        <div v-if="!data.launcherError" class="flex items-center gap-1 flex-shrink-0">
          <v-btn prepend-icon="handyman" variant="text" size="small" @click="openBuildRepair">
            {{ t('instanceRepair.title') }}
          </v-btn>

          <v-btn prepend-icon="folder" variant="text" size="small" @click="openFolder">
            {{ data.isCrash ? t('instance.openCrashReportFolder') : t('instance.openLogFolder') }}
          </v-btn>
        </div>

        <v-btn icon @click="data.isShown = false">
          <v-icon>close</v-icon>
        </v-btn>
      </v-toolbar>

      <v-card-text class="game-exit-scroll pa-0 grid grid-cols-12 overflow-auto gap-4 !p-4">
        <div class="min-w-0 flex flex-col gap-2 overflow-auto" :class="aiVisible ? 'col-span-10' : 'col-span-12'">
          <div
            v-if="data.elyByWarning"
            class="surface-rounded-item mb-4 bg-orange-100 dark:bg-orange-900 p-4 border-s-4 border-orange-500"
          >
            <div class="flex items-center gap-2 mb-2">
              <v-icon color="orange">warning</v-icon>
              <span class="font-bold">{{ t('launchFailed.elyByAuthlib.title') }}</span>
            </div>

            <div class="text-sm">
              {{
                t('launchFailed.elyByAuthlib.description', { version: data.elyByMinecraftVersion })
              }}
            </div>

            <div class="text-sm mt-2">
              {{ t('launchFailed.elyByAuthlib.suggestion') }}
            </div>
          </div>

          <div v-if="data.errorLog">
            {{
              data.launcherError
                ? t('launchFailed.failedToLaunch')
                : data.isCrash
                  ? t(`launchFailed.crash`)
                  : t(`launchFailed.description`)
            }}
          </div>

          <pre
            v-if="data.errorLog"
            class="surface-rounded-item game-exit-log-scroll overflow-auto text-sm min-h-[200px] bg-[rgba(0,0,0,0.1)] !m-0 p-4 hover:bg-[rgba(0,0,0,0.2)]"
            v-text="data.errorLog"
          />

          <div v-if="!data.isCrash">
            {{ t(`launchFailed.latestLog`) }}
          </div>

          <pre
            class="surface-rounded-item game-exit-log-scroll overflow-auto text-sm bg-[rgba(0,0,0,0.1)] !m-0 p-4 hover:bg-[rgba(0,0,0,0.2)]"
            v-text="data.log"
          />
        </div>

        <AppCrashAIHint
          v-if="aiVisible"
          class="col-span-2 min-w-0"
          :useCNAI="useCNAI"
          :getPrompt="getPrompt"
          :getAgentPrompt="getAgentPrompt"
          @close="data.isShown = false"
        />
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import { useAiVisible } from '@/composables/aiVisibility'
import AppCrashAIHint from '@/components/AppCrashAIHint.vue'
import { useService } from '@/composables'
import { useDialog } from '@/composables/dialog'
import { kEnvironment } from '@/composables/environment'
import { kInstance } from '@/composables/instance'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { kSettingsState } from '@/composables/setting'
import { getCrashPrompt, getCrashAgentPrompt, toVirtualInstancePath } from '@/util/crashPrompt'
import { injection } from '@/util/inject'
import { BaseServiceKey, InstanceLogServiceKey, LaunchServiceKey } from '@xmcl/runtime-api'

const aiVisible = useAiVisible()
const data = reactive({
  isShown: false,
  log: '',
  isCrash: false,
  isServer: false,
  launcherError: false,
  launchId: '',
  crashReportLocation: '',
  errorLog: '',
  elyByWarning: false,
  elyByMinecraftVersion: '',
})
watch(
  () => data.isShown,
  (isShown) => {
    if (!isShown) {
      data.log = ''
      data.isCrash = false
      data.isServer = false
      data.launcherError = false
      data.launchId = ''
      data.crashReportLocation = ''
      data.errorLog = ''
      data.elyByWarning = false
      data.elyByMinecraftVersion = ''
    }
  },
)
const { t } = useI18n()
const { path } = injection(kInstance)
const { show: showRepairDialog } = useDialog<string | undefined>('instance-repair')
const { getLogContent, getCrashReportContent, getServerLogContent, showLog, showServerLog } =
  useService(InstanceLogServiceKey)

function openBuildRepair() {
  data.isShown = false
  showRepairDialog(path.value)
}
const { on } = useService(LaunchServiceKey)
const { showItemInDirectory } = useService(BaseServiceKey)
const { error } = injection(kInstanceLaunch)

watch(error, (e) => {
  if (!e) return
  data.launcherError = true
  data.errorLog = JSON.stringify(e, null, 2)
})
async function displayLog() {
  const log = data.isServer
    ? await getServerLogContent(path.value, 'latest.log')
    : await getLogContent(path.value, 'latest.log')
  data.log = log
  data.isShown = true
}
async function displayCrash(crashReport: string | undefined) {
  const log =
    (await getCrashReportContent(path.value, data.crashReportLocation)) || crashReport || ''
  data.log = log
  data.isShown = true
}
on(
  'minecraft-exit',
  ({
    code,
    signal,
    launchId,
    crashReport,
    crashReportLocation,
    errorLog,
    stdLog,
    side,
    elyByAuthlibReplaced,
    elyByMinecraftVersion,
  }) => {
    if (!code && signal === 'SIGTERM') {
      return
    }
    if (code !== 0) {
      data.isServer = side === 'server'
      data.launchId = launchId
      data.errorLog = [errorLog?.trim(), stdLog?.trim()].filter(Boolean).join('\n')

      // Check if Ely.by authlib was used
      if (elyByAuthlibReplaced) {
        data.elyByWarning = true
        data.elyByMinecraftVersion = elyByMinecraftVersion || ''
      }

      if (crashReportLocation) {
        data.crashReportLocation = crashReportLocation
        data.isCrash = true
        displayCrash(crashReport)
      } else {
        displayLog()
      }
    }
  },
)
function openFolder() {
  if (data.isCrash) {
    showItemInDirectory(data.crashReportLocation)
  } else if (data.isServer) {
    showServerLog(path.value, 'latest.log')
  } else {
    showLog(path.value, 'latest.log')
  }
}

const env = injection(kEnvironment)
const useCNAI = computed(() => {
  return env.value?.gfw || env.value?.region === 'zh-CN'
})

const { state } = injection(kSettingsState)
function getPrompt(raw?: boolean) {
  if (raw) {
    return data.errorLog
  }
  return getCrashPrompt(useCNAI.value, data.log, data.errorLog, state.value?.locale || 'en-US')
}
function getAgentPrompt() {
  const crashPath = data.crashReportLocation
    ? toVirtualInstancePath(data.crashReportLocation, path.value)
    : undefined
  const logPath = toVirtualInstancePath(
    `${path.value}/${data.isServer ? 'server/logs' : 'logs'}/latest.log`,
    path.value,
  )
  return getCrashAgentPrompt(
    data.log,
    data.errorLog,
    crashPath,
    logPath,
    data.launchId || undefined,
  )
}
</script>

<style scoped>
.game-exit-scroll::-webkit-scrollbar,
.game-exit-log-scroll::-webkit-scrollbar {
  width: 16px;
  height: 16px;
}

.game-exit-scroll::-webkit-scrollbar-thumb,
.game-exit-log-scroll::-webkit-scrollbar-thumb {
  background-clip: padding-box;
  border-radius: 6px;
}

.game-exit-scroll::-webkit-scrollbar-thumb:vertical,
.game-exit-log-scroll::-webkit-scrollbar-thumb:vertical {
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
}

.game-exit-scroll::-webkit-scrollbar-thumb:horizontal,
.game-exit-log-scroll::-webkit-scrollbar-thumb:horizontal {
  border-top: 4px solid transparent;
  border-bottom: 4px solid transparent;
}

.game-exit-scroll::-webkit-scrollbar-track {
  margin-top: 4px;
  margin-bottom: 24px;
}

.game-exit-log-scroll::-webkit-scrollbar-track {
  margin: 16px;
}
</style>
