<template>
  <main class="server-instance mx-auto w-full max-w-[96rem] px-4 pb-8 pt-3">
    <Teleport defer to="#modrinth-header-primary-action-slot">
      <div class="flex items-center gap-2 flex-wrap">
        <v-select
          v-if="!serverInstallMode"
          v-model="joinSelect"
          :items="clientInstances"
          item-title="text"
          item-value="value"
          :label="t('server.joinWith')"
          density="compact"
          variant="outlined"
          hide-details
          clearable
          class="server-instance__join"
          style="max-width: 240px"
        />

        <v-btn
          v-if="!serverInstallMode"
          color="primary"
          :variant="serverReady ? undefined : 'tonal'"
          rounded="pill"
          size="x-large"
          class="server-instance__join-btn pl-4 pr-8 text-xl"
          data-testid="dedicated-server-join"
          :disabled="!joinTargetExists"
          :loading="joining"
          @click="onJoin"
        >
          <v-icon class="mr-6">login</v-icon>
          {{ t('server.join') }}
        </v-btn>

        <div class="relative inline-flex">
          <v-btn
            :color="pid ? 'error' : serverInstallMode ? 'info' : 'primary'"
            rounded="pill"
            size="x-large"
            class="pl-18 pr-8 text-xl"
            data-testid="dedicated-server-launch"
            :disabled="launchDisabled"
            @click="onLaunchToggleClick"
          >
            {{
              serverInstallMode
                ? (serverInstalling || serverPreparing)
                  ? t('shared.installing')
                  : t('shared.install')
                : pid
                  ? t('launch.stop')
                  : t('launch.launch')
            }}
          </v-btn>

          <v-btn
            :color="pid ? 'error' : serverInstallMode ? 'info' : 'primary'"
            icon
            rounded="pill"
            variant="tonal"
            tabindex="-1"
            aria-hidden="true"
            class="server-launch-play"
            :loading="serverInstalling || serverPreparing || busy || serverStopping"
            :disabled="launchDisabled"
          >
            <v-icon class="server-launch-play__icon">{{
              pid ? 'stop' : serverInstallMode ? 'download' : 'play_arrow'
            }}</v-icon>
          </v-btn>
        </div>

        <v-btn
          v-if="pid && forceStopVisible"
          color="error"
          rounded="pill"
          size="x-large"
          prepend-icon="cancel"
          data-testid="dedicated-server-force-stop"
          :loading="busy"
          @click="forceStop"
        >
          {{ t('server.forceStop') }}
        </v-btn>
      </div>
    </Teleport>

    <div class="flex flex-col gap-4">
      <v-alert
        v-if="setupState && setupState !== 'ready' && setupState !== 'bundled'"
        :type="setupState === 'missingFiles' ? 'info' : 'warning'"
        variant="tonal"
        rounded="lg"
        class="server-page-alert self-center"
      >
        <div class="d-flex flex-row flex-wrap items-center gap-2">
          <span>{{ setupAlertText }}</span>
          <!-- Missing files are provisioned in the background right after
               creation, so the settings page is only relevant for the states
               that need a user choice (loader pick / retry). -->
          <v-btn
            v-if="setupState !== 'missingFiles'"
            color="warning"
            size="small"
            variant="text"
            @click="router.push('/base-setting')"
          >
            {{ t('baseSetting.serverTitle') }}
          </v-btn>
        </div>
      </v-alert>

      <v-alert
        v-if="startupFailed"
        type="error"
        variant="tonal"
        rounded="lg"
        class="server-page-alert self-center"
      >
        <div class="d-flex flex-row items-center gap-2">
          <span class="flex-grow-1">{{ t('server.failedToStart') }}</span>
          <v-btn
            icon="close"
            size="small"
            variant="text"
            :aria-label="t('shared.close')"
            @click="startupFailed = false"
          />
        </div>
      </v-alert>

      <!-- The console pane carries its own height floor (28rem) so megabyte-
           raw logs scroll internally instead of dictating the row; the 45rem
           row floor just keeps the two columns balanced on wide screens. -->
      <div class="flex flex-col lg:flex-row items-stretch justify-center gap-4 lg:min-h-[45rem]">
        <div class="flex flex-col gap-4 min-w-0 lg:w-2/3 lg:max-w-[52rem]">
          <v-card
            class="server-instance__panel pa-4"
            :color="cardColor"
            :style="{ 'backdrop-filter': `blur(${blurCard}px)` }"
          >
            <div class="server-instance__panel-heading">
              <div class="flex items-center gap-2">
                <v-icon color="primary" size="small">monitor_heart</v-icon>
                <h2>{{ t('server.statusTitle') }}</h2>
              </div>
              <div class="flex items-center gap-2">
                <v-btn
                  v-if="eulaLoaded && eula"
                  icon
                  size="small"
                  variant="text"
                  v-shared-tooltip="() => t('eula.review')"
                  @click="openEulaDialog(true)"
                >
                  <v-icon size="18">policy</v-icon>
                </v-btn>
                <v-btn
                  icon
                  size="small"
                  variant="text"
                  :aria-label="t('server.statusRefresh')"
                  v-shared-tooltip="() => t('server.statusRefresh')"
                  :loading="statusPinging"
                  @click="probeStatus"
                >
                  <v-icon size="18">refresh</v-icon>
                </v-btn>
              </div>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              <v-chip size="small" variant="tonal" :color="statusChipColor" prepend-icon="circle" v-shared-tooltip="() => t('server.statusOnlineHint')">
                {{ statusChipText }}
              </v-chip>
              <v-chip v-if="statusPlayersVisible" size="small" color="info" variant="tonal" prepend-icon="people" v-shared-tooltip="() => t('server.statusPlayersHint')">
                {{ t('server.statusPlayers', { online: serverStatusData.players.online, max: serverStatusData.players.max }) }}
              </v-chip>
              <v-chip v-if="statusLatencyVisible" size="small" :color="latencyColor" variant="tonal" prepend-icon="timer" v-shared-tooltip="() => t('server.statusLatencyHint')">
                {{ t('server.statusLatency', { ms: serverStatusData.ping }) }}
              </v-chip>
              <v-chip v-if="statusVersionVisible" size="small" color="secondary" variant="tonal" prepend-icon="tag" v-shared-tooltip="() => t('server.statusVersionHint')">
                {{ serverStatusData.version.name }}
              </v-chip>
              <!-- Effective launch Java. Deliberately *not* ping-gated like the
                   version chip: Java assignment is a user decision and the
                   Minecraft version is a poor proxy for it (1.7.10 packs may
                   demand a modern Java), so it stays visible while stopped. -->
              <v-chip
                v-if="serverJavaRecord"
                size="small"
                color="secondary"
                variant="tonal"
                prepend-icon="coffee"
                class="cursor-pointer"
                v-shared-tooltip="serverJavaRecord.path"
                @click="router.push('/base-setting')"
              >
                Java {{ serverJavaRecord.majorVersion }}
              </v-chip>
              <v-chip
                size="small"
                color="secondary"
                variant="tonal"
                label
                class="cursor-pointer ml-auto"
                v-shared-tooltip="() => t('server.copyAddress')"
                @click="copyAddress"
              >
                {{ serverIp }}:{{ serverPort }}
                <v-icon class="ml-2 mr-n1">content_copy</v-icon>
              </v-chip>
            </div>
          </v-card>

          <v-card
            class="server-instance__panel pa-4"
            :color="cardColor"
            :style="{ 'backdrop-filter': `blur(${blurCard}px)` }"
          >
            <div class="server-instance__panel-heading">
              <div class="flex items-center gap-2">
                <v-icon color="primary" size="small">donut_large</v-icon>
                <h2>{{ t('server.usageTitle') }}</h2>
              </div>
              <v-chip
                size="small"
                variant="tonal"
                :color="!pid ? 'error' : serverReady ? 'success' : 'warning'"
                prepend-icon="circle"
              >
                {{ runningChip }}
              </v-chip>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              <v-chip
                size="small"
                variant="tonal"
                color="info"
                prepend-icon="memory"
                v-shared-tooltip="() => t('server.usageMemoryHint')"
              >
                {{
                  serverStats?.memory === undefined
                    ? '—'
                    : allocatedMemoryBytes !== undefined
                      ? t('server.usageMemory', { used: formatBytes(serverStats.memory), total: formatBytes(allocatedMemoryBytes) })
                      : formatBytes(serverStats.memory)
                }}
              </v-chip>
              <v-chip
                size="small"
                variant="tonal"
                color="primary"
                prepend-icon="speed"
                v-shared-tooltip="() => t('server.usageCpuHint')"
              >
                {{ serverStats?.cpuPercent !== undefined ? t('server.usageCpu', { percent: `${Math.round(serverStats.cpuPercent)}%` }) : '—' }}
              </v-chip>
              <v-chip
                v-if="serverStats?.diskUsed !== undefined"
                size="small"
                variant="tonal"
                color="secondary"
                prepend-icon="storage"
                v-shared-tooltip="() => t('server.usageDiskHint')"
              >
                {{ formatBytes(serverStats.diskUsed) }}
              </v-chip>
              <v-chip
                v-if="serverStats?.uptimeSeconds !== undefined"
                size="small"
                variant="tonal"
                color="secondary"
                prepend-icon="schedule"
                class="ml-auto"
                v-shared-tooltip="() => t('server.statusUptimeHint')"
              >
                {{ t('server.uptime', { uptime: formatUptime(serverStats.uptimeSeconds) }) }}
              </v-chip>
            </div>
          </v-card>

          <v-dialog v-model="eulaDialog" maxWidth="560">
            <v-card class="pa-6">
              <h2 class="text-lg font-weight-bold mb-3">{{ t('eula.title') }}</h2>
              <v-checkbox
                :model-value="eulaDialogDraft"
                :disabled="!!pid || busy || !eulaLoaded"
                color="primary"
                density="compact"
                hide-details
                class="server-eula-checkbox"
                @update:model-value="onEulaDialogDraft"
              >
                <template #label>
                  <i18n-t keypath="eula.body" tag="span">
                    <template #eula>
                      <a href="https://aka.ms/MinecraftEULA" target="_blank" @click.stop>EULA</a>
                    </template>
                  </i18n-t>
                </template>
              </v-checkbox>
              <div class="flex justify-end gap-2 mt-4">
                <v-btn
                  v-if="!eulaDialogReview"
                  variant="text"
                  @click="eulaDialog = false"
                >
                  {{ t('launch.cancel') }}
                </v-btn>
                <v-btn
                  v-else
                  variant="text"
                  @click="onEulaDialogClose"
                >
                  {{ t('shared.close') }}
                </v-btn>
                <v-btn
                  v-if="!eulaDialogReview"
                  color="primary"
                  :disabled="!eulaDialogDraft || busy || !eulaLoaded"
                  @click="onEulaAccept"
                >
                  {{ t('eula.accept') }}
                </v-btn>
              </div>
            </v-card>
          </v-dialog>

          <v-card
            class="server-instance__panel pa-4 flex-grow-1 flex flex-col"
            :color="cardColor"
            :style="{ 'backdrop-filter': `blur(${blurCard}px)` }"
          >
            <div class="server-instance__panel-heading">
              <div class="flex items-center gap-2">
                <v-icon color="primary" size="small">terminal</v-icon>
                <h2>{{ t('server.log') }}</h2>
              </div>
              <div class="flex items-center gap-2 flex-wrap justify-end">
                <v-text-field
                  v-model="logSearchQuery"
                  :label="t('shared.search')"
                  density="compact"
                  variant="outlined"
                  hide-details
                  clearable
                  class="server-log-search"
                  data-testid="server-log-search"
                  @keydown.esc="logSearchQuery = ''"
                >
                  <template #prepend-inner>
                    <v-icon size="18" aria-hidden="true">search</v-icon>
                  </template>
                </v-text-field>
                <v-chip
                  v-if="logSearchResults"
                  size="small"
                  variant="tonal"
                  :color="logSearchResults.total ? 'primary' : 'warning'"
                  data-testid="server-log-match-count"
                >
                  {{
                    logSearchResults.total
                      ? t('server.logMatches', { count: logSearchResults.total })
                      : t('server.logNoMatches')
                  }}
                </v-chip>
                <v-btn
                  icon
                  size="small"
                  variant="text"
                  :aria-label="t('server.clearLog')"
                  v-shared-tooltip="() => t('server.clearLog')"
                  :disabled="logLineCount === 0"
                  @click="clearLog"
                >
                  <v-icon size="18">delete_sweep</v-icon>
                </v-btn>
              </div>
            </div>

            <div class="relative min-h-[28rem] flex-1">
              <!-- Live session log: bounded chronological window of the line
                   store (oldest first, newest appended last); level colors
                   come from the per-line classification. -->
              <div
                v-if="!logSearchResults"
                ref="logElement"
                class="visible-scroll server-console"
                data-testid="server-console"
                @scroll="onLogScroll"
              >
                <div v-if="logWindowHint" class="server-console-line server-console__hint">
                  {{ logWindowHint }}
                </div>
                <div
                  v-for="line in renderLines"
                  :key="line.id"
                  class="server-console-line"
                  :class="consoleLineClass(line)"
                >
                  {{ line.text }}
                </div>
                <div v-if="!renderLines.length" class="server-console-line">
                  {{ t('server.logWaiting') }}
                </div>
              </div>
              <!-- Search results: newest matches over the whole retained
                   session, each with its store line number. -->
              <div
                v-else
                ref="logElement"
                class="visible-scroll server-console"
                data-testid="server-console-search-results"
                @scroll="onLogScroll"
              >
                <div v-if="logSearchTruncatedHint" class="server-console-line server-console__hint">
                  {{ logSearchTruncatedHint }}
                </div>
                <div
                  v-for="match in logSearchResults.matches"
                  :key="match.line.id"
                  class="server-console-line server-console-line--match"
                  :class="consoleLineClass(match.line)"
                >
                  <span class="server-console-line__number">{{ match.lineNumber }}</span>
                  <span>{{ match.line.text }}</span>
                </div>
              </div>
            </div>

            <form
              class="flex items-center gap-2 mt-3"
              @submit.prevent="sendCommand"
              @keydown="onCommandKeydown"
            >
              <v-text-field
                v-model="command"
                :label="t('server.command')"
                :disabled="!pid || !serverReady || serverStopping || busy"
                variant="outlined"
                density="compact"
                hide-details
              />
              <v-btn
                type="submit"
                color="primary"
                :variant="
                  !pid || !serverReady || serverStopping || !command.trim() || busy
                    ? 'tonal'
                    : undefined
                "
                :disabled="!pid || !serverReady || serverStopping || !command.trim() || busy"
              >
                {{ t('server.sendCommand') }}
              </v-btn>
            </form>
          </v-card>
        </div>

        <div v-if="headerData" class="min-w-0 lg:flex-1">
          <HomeUpstreamHeader :value="headerData" />
          <ServerInstanceUpstreamCard class="mt-3" />
        </div>
      </div>
    </div>
  </main>
</template>

<script setup lang="ts">
import type { ServerProcessStats } from '@xmcl/runtime-api'
import { kInstance } from '@/composables/instance'
import { kInstances } from '@/composables/instances'
import { InstanceEditInjectionKey, useInstanceEdit } from '@/composables/instanceEdit'
import { useInstanceJava } from '@/composables/instanceJava'
import { kInstanceLaunch, useInstanceLaunch } from '@/composables/instanceLaunch'
import { useInstanceMods } from '@/composables/instanceMods'
import { useInstanceVersion } from '@/composables/instanceVersion'
import { kJavaContext } from '@/composables/java'
import { kLocalVersions } from '@/composables/versionLocal'
import { kSettingsState } from '@/composables/setting'
import { kCompact } from '@/composables/scrollTop'
import { useNotifier } from '@/composables/notifier'
import { vSharedTooltip } from '@/directives/sharedTooltip'
import { useServerSetupLog } from '@/composables/serverSetupLog'
import { isServerLaunching, markServerLaunching, unmarkServerLaunching } from '@/composables/runningServers'
import { pruneServerControlState, useServerControlState } from '@/composables/serverControlState'
import { createServerLogStore, type ServerLogLine, type ServerLogLineKind, type ServerLogLineLevel } from '@/composables/serverLogStore'
import { useService } from '@/composables/service'
import { useMinecraftProtocol } from '@/composables/protocol'
import { isServerOffline, useServerStatus } from '@/composables/serverStatus'
import { useServerReadyProbe } from '@/composables/serverReadyProbe'
import { useUpstreamData } from '@/composables/upstreamData'
import { kUserContext } from '@/composables/user'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { LaunchServiceKey, ServerStatusServiceKey } from '@xmcl/runtime-api'
import type { Instance } from '@xmcl/instance'
import HomeUpstreamHeader from './HomeUpstreamHeader.vue'
import ServerInstanceUpstreamCard from './ServerInstanceUpstreamCard.vue'
import { useGamepadAction } from '@/composables/gamepad'
import { kTheme } from '@/composables/theme.js'

const { t } = useI18n()
const router = useRouter()
const { instance, path } = injection(kInstance)
const { edit: editInstance, instances } = injection(kInstances)
const { cardColor, blurCard } = injection(kTheme)
const instanceEdit = useInstanceEdit(instance, editInstance)
provide(InstanceEditInjectionKey, instanceEdit)
watch(path, () => instanceEdit.load(), { immediate: true })
const { userProfile } = injection(kUserContext)
const { generateLaunchOptions } = injection(kInstanceLaunch)
const service = useService(LaunchServiceKey)
const { pingServer } = useService(ServerStatusServiceKey)
const { notify } = useNotifier()
// Pre-spawn provisioning lines are buffered per game directory so they
// survive tab/instance switches; `get` seeds the pane on load, `clear`
// starts each fresh provisioning run clean.
const { get: getSetupOutput, clear: clearSetupOutput } = useServerSetupLog()
// Page compact: this page always starts with the full-size header title, like
// the classic home page. Other pages (e.g. Base Settings, Mods) force the
// compact header while mounted, so reset it on entry — otherwise the small
// title leaks back into this page after navigating away from them.
const compact = injection(kCompact)
onMounted(() => {
  compact.value = false
})
const { headerData } = useUpstreamData()

// A process ID only means the JVM was spawned. Do not expose server controls
// until the server is confirmed ready: the log ready line only triggers the
// Server List Ping probe below, which is the actual readiness gate.
const pid = ref<number>()
const serverReady = ref(false)
// Stop / force-stop / install state lives in the module-level registry so it
// survives tab switches: the process and the provisioning keep running while
// this page is unmounted.
const {
  serverStopping,
  forceStopVisible,
  serverInstalling,
  beginInstall,
  captureServer,
  scheduleForceStop,
  cancelForceStop,
} = useServerControlState(path, instance)
// The force-stop escape hatch belongs to the running process, not to this
// mount: drop the grace period as soon as the process is gone, and forget
// entries of instances that no longer exist.
watch(pid, (p) => {
  if (!p) cancelForceStop()
})
watch(instances, (list) => pruneServerControlState(list.map((i) => i.path)), { immediate: true })
const busy = ref(false)
const eula = ref(false)
// The checkbox stays disabled until the EULA state has actually been read,
// so switching servers (or entering the page) never toggles it mid-flight.
const eulaLoaded = ref(false)
// Consent lives in a dialog now: launch asks for it when needed, and the
// header review button reopens the dialog (accept or undo) once accepted.
const eulaDialog = ref(false)
const eulaDialogReview = ref(false)
const eulaDialogLaunch = ref(false)
// The checkbox stages its value; eula.txt is written only when Accept commits
// (or an explicit untick in review mode), so Cancel records nothing.
const eulaDialogDraft = ref(false)
function openEulaDialog(review: boolean, launchAfter = false) {
  eulaDialogReview.value = review
  eulaDialogLaunch.value = launchAfter
  eulaDialogDraft.value = eula.value
  eulaDialog.value = true
}
function onEulaDialogDraft(value: boolean | null) {
  eulaDialogDraft.value = value === true
}
// Review mode's untick is the only undo path, so a staged untick commits on
// close there; launch-mode Cancel stays a true no-op.
async function onEulaDialogClose() {
  if (eulaDialogReview.value && eulaDialogDraft.value !== eula.value) {
    await setEula(eulaDialogDraft.value)
    if (eula.value !== eulaDialogDraft.value) return
  }
  eulaDialog.value = false
}
async function onEulaAccept() {
  const isCurrent = captureServer()
  if (eulaDialogDraft.value !== eula.value) {
    await setEula(eulaDialogDraft.value)
    if (!isCurrent() || eula.value !== eulaDialogDraft.value) return
  }
  eulaDialog.value = false
  if (eulaDialogLaunch.value && !pid.value) {
    eulaDialogLaunch.value = false
    await toggleServer()
  }
}
// Server consoles emit thousands of small chunks while starting. The full
// session log lives outside Vue in a capped line store (searchable, level
// classified once at creation); the pane renders only a bounded newest
// window, flushed at a fixed rate.
const logStore = createServerLogStore()
const logVersion = ref(0)
const logLineCount = ref(0)
let flushTimer: ReturnType<typeof setTimeout> | undefined
// Server pack setup state, surfaced as a pre-launch warning banner.
const setupState = ref<'ready' | 'bundled' | 'missingLoader' | 'missingFiles' | 'incomplete'>()
const setupAlertText = computed(() => {
  switch (setupState.value) {
    case 'missingLoader':
      return t('server.packLoaderHint')
    case 'missingFiles':
      return t('server.packBundledHint')
    default:
      return t('server.packLoaderIncomplete')
  }
})

// Pre-spawn provisioning outlives this component: the module-level launching
// registry keeps the indicator alive across tab/instance switches, where the
// local refs above would reset.
const serverPreparing = computed(() => isServerLaunching(path.value))
const serverInstallMode = computed(
  () => !pid.value && (setupState.value === 'missingFiles' || setupState.value === 'incomplete'),
)
const launchDisabled = computed(() =>
  // A pre-spawn launch in flight (surviving remounts via the registry) blocks
  // a second attempt from any entry point.
  serverPreparing.value
    ? true
    : serverInstallMode.value
      ? serverInstalling.value
      : // During boot the pill stays an enabled Stop: a normal instance offers
        // Cancel/Stop while starting, and a hung start must not leave the user
        // without an in-app escape hatch. Only a stop in flight disables it.
        // Consent is no longer a disable gate: an unaccepted EULA opens the
        // dialog from the click handler instead.
        !!pid.value && serverStopping.value,
)

useGamepadAction('X', {
  label: () => serverInstallMode.value
    ? t(serverInstalling.value || serverPreparing.value ? 'shared.installing' : 'shared.install')
    : t(pid.value ? 'launch.stop' : 'launch.launch'),
  handler: onLaunchToggleClick,
  disabled: () => launchDisabled.value,
})

async function onLaunchToggleClick() {
  // The spawn window between click and pid resolution must not double-launch.
  if (busy.value || launchDisabled.value) return
  if (serverInstallMode.value) {
    await installServerFiles()
    return
  }
  if (!pid.value && !eula.value) {
    openEulaDialog(false, true)
    return
  }
  await toggleServer()
}

/**
 * Provision the server files without the task-based version install recipe:
 * the runtime reuses `launchServerPack`'s provisioning phase (ServerStarterJar,
 * pack or loader installer) and validates the startup arguments, but never
 * spawns the server and never touches launcher tasks.
 */
async function installServerFiles() {
  if (serverInstalling.value) return
  const finishInstall = beginInstall()
  const target = path.value
  const isCurrent = captureServer()
  // Cover the download phase with the quit confirmation, like the launch.
  markServerLaunching(target)
  setOutput('')
  clearSetupOutput(target)
  try {
    const options = await generateLaunchOptions(
      target,
      userProfile.value,
      '',
      'server',
      { version: instance.value.runtime.minecraft || 'server', nogui: true },
      true,
    )
    if (!isCurrent()) return
    await service.prepareServerInstance(options)
    // Provisioning may outlive this selection. Never toggle an already running server.
    if (isCurrent() && !pid.value && eulaLoaded.value && eula.value) await toggleServer()
  } catch (e) {
    console.error('[ServerInstance] server files install failed', e)
    if (isCurrent()) notify({ level: 'error', title: t('server.installPack'), body: getErrorMessage(e) })
  } finally {
    unmarkServerLaunching(target)
    finishInstall()
  }
}
async function refreshSetupState() {
  const current = path.value
  if (!current || instance.value.instanceType !== 'serverInstance') return
  try {
    const setup = await service.getServerPackSetup(current)
    if (path.value === current) setupState.value = setup
  } catch {
    // Keep the previous hint when the query fails transiently.
  }
}

// A returning page can mount while its original install is still pending.
// Refresh that page on completion, but never resume a stale automatic launch.
watch(serverInstalling, (installing) => {
  if (!installing) void refreshSetupState()
})
watch(pid, (value) => {
  if (value) void refreshSetupState()
})
// Crash / failed-start banner. Raised by fatal startup log patterns and by
// unexpected non-zero exits that were not a user-initiated stop.
const startupFailed = ref(false)
// Listen port resolved from server.properties (vanilla default when unset).
const DEFAULT_SERVER_PORT = 25565
const serverPort = ref(DEFAULT_SERVER_PORT)
// Bind address from server.properties; the chip falls back to localhost.
const serverIp = ref('localhost')
// Live status card: reuse the shared cached ping plumbing (stale-while-
// revalidate + cross-component dedup) against the bind address.
const {
  status: serverStatusData,
  offline: serverOffline,
  pinging: statusPinging,
  refresh: refreshServerStatus,
  refreshIfStale: refreshServerStatusIfStale,
} = useServerStatus(
  computed(() => ({ host: serverIp.value, port: serverPort.value })),
  useMinecraftProtocol(computed(() => instance.value?.runtime.minecraft)),
)
const statusProbed = ref(false)
// A dedicated server that is not running cannot answer a status ping:
// deriving "offline" from the process state keeps the card honest while the
// process is down without firing a localhost connection that can only be
// refused (and flooding the log with ping attempts every poll tick).
const serverStopped = computed(() => !pid.value)
const effectiveOffline = computed(() => serverStopped.value || serverOffline.value)
const statusChipColor = computed(() => {
  if (!statusProbed.value && !serverStopped.value) return 'secondary'
  return effectiveOffline.value ? 'error' : 'success'
})
const statusChipText = computed(() => {
  if (!statusProbed.value && !serverStopped.value) return t('server.statusUnknown')
  return effectiveOffline.value ? t('server.statusOffline') : t('server.statusOnline')
})
const statusPlayersVisible = computed(
  () => statusProbed.value && !effectiveOffline.value && serverStatusData.value.players.online >= 0,
)
const statusVersionVisible = computed(
  () => statusProbed.value && !effectiveOffline.value && !!serverStatusData.value.version.name,
)
const statusLatencyVisible = computed(
  () => statusProbed.value && !effectiveOffline.value && serverStatusData.value.ping >= 0,
)
// Latency doubles as a connection-quality readout: green for local/LAN
// speeds, amber for acceptable internet ping, red for a struggling link.
const latencyColor = computed(() => {
  const ms = serverStatusData.value.ping
  if (ms < 150) return 'success'
  if (ms < 300) return 'warning'
  return 'error'
})
// Live usage readout: the disk chip is always available; the RAM and CPU
// chips stay mounted while no server process is attached and show a dash,
// the uptime chip only appears once a process is attached.
const serverStats = ref<ServerProcessStats | undefined>(undefined)
let usageTimer: ReturnType<typeof setInterval> | undefined
function sampleServerStats() {
  service
    .getServerStats(pid.value || undefined, instance.value.path)
    .then((stats) => {
      serverStats.value = stats
    })
    .catch(() => undefined)
}
watch(pid, () => {
  sampleServerStats()
})
onMounted(() => {
  sampleServerStats()
  usageTimer = setInterval(sampleServerStats, 5_000)
})
onUnmounted(() => {
  if (usageTimer) clearInterval(usageTimer)
})
function formatBytes(bytes: number): string {
  const gib = bytes / 1024 ** 3
  if (gib >= 0.1) return `${Math.round(gib * 10) / 10} GiB`
  return `${Math.round(bytes / 1024 ** 2)} MiB`
}
function formatUptime(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  if (days > 0) return `${days}d ${hours}h ${minutes}m`
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${rest}s`
  return `${rest}s`
}
const allocatedMemoryBytes = computed(() => {
  const memory = instance.value.maxMemory
  return memory ? memory * 1024 * 1024 : undefined
})
async function probeStatus() {
  // A stopped process cannot be pinged: mark the card probed so the chip
  // reflects the offline process state without a refused connection.
  if (!pid.value) {
    statusProbed.value = true
    return
  }
  try {
    await refreshServerStatus()
  } finally {
    statusProbed.value = true
  }
}
function pollServerStatus() {
  // Never ping a server that is still booting: Forge/FML answers every
  // status handshake with a "Server is still starting!" disconnect, which
  // floods the server console. The first ping of a booting server is
  // deferred to the ready-probe (see readyProbe); the `serverReady` watcher
  // refreshes this card as soon as the server confirms ready.
  // Never ping while the process is not attached either: a stopped
  // dedicated server on localhost can only refuse, so the card reports
  // offline from the process state instead of burning a connection.
  if (!pid.value || !serverReady.value) return
  refreshServerStatusIfStale(30_000).catch(() => {})
}
let statusPollTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  statusPollTimer = setInterval(pollServerStatus, 30_000)
})
onUnmounted(() => clearInterval(statusPollTimer))
// Keep the status card in step with the ready chip: every `serverReady`
// transition (boot confirmed, or stop) fires exactly one extra ping so the
// online/offline chip never lags the process chip by up to a poll tick.
watch(serverReady, () => probeStatus())
// Join shortcut: launch a client instance (assigned, or an auto-detected
// version match against the live ping) straight into this server.
const joining = ref(false)
const joinInstancePath = ref<string | undefined>(undefined)
watch(
  () => instance.value?.serverConfig?.joinInstancePath,
  (v) => { joinInstancePath.value = v },
  { immediate: true },
)
const clientInstances = computed(() =>
  instances.value
    .filter((i) => i.instanceType !== 'serverInstance' && i.path !== path.value)
    .map((i) => ({ text: i.name, value: i.path })),
)
// Modpack identity of an instance, used to auto-detect the client instance
// that matches a modpack server (e.g. a Break Out server wants a Break Out
// client). Falls back to the display name, then to the live ping's MC version.
function modpackKey(inst: Instance | undefined) {
  const up = inst?.upstream
  if (!up) return undefined
  if (up.type === 'modrinth-modpack') return `modrinth:${up.projectId}`
  if (up.type === 'curseforge-modpack') return `curseforge:${up.modId}`
  if (up.type === 'ftb-modpack') return `ftb:${up.id}`
  if (up.type === 'local-modpack') return `local:${up.id}`
  return undefined
}
const joinSuggestion = computed(() => {
  const candidates = clientInstances.value
    .map((i) => instances.value.find((v) => v.path === i.value))
    .filter((v): v is Instance => !!v)
  const pack = modpackKey(instance.value)
  if (pack) {
    const m = candidates.find((c) => modpackKey(c) === pack)
    if (m) return m.path
  }
  const name = instance.value.name.trim().toLowerCase()
  if (name) {
    const m = candidates.find((c) => c.name.trim().toLowerCase() === name)
    if (m) return m.path
  }
  const version = serverStatusData.value?.version?.name
  if (version) {
    const m = candidates.find((c) => c.runtime?.minecraft === version)
    if (m) return m.path
  }
  return undefined
})
const joinTarget = computed(() => joinInstancePath.value ?? joinSuggestion.value)
const joinTargetExists = computed(
  () => !!joinTarget.value && clientInstances.value.some((i) => i.value === joinTarget.value),
)
const joinSelect = computed({
  get: () => joinInstancePath.value ?? joinSuggestion.value,
  set: (v) => persistJoinInstance(v),
})
async function persistJoinInstance(p: string | undefined) {
  joinInstancePath.value = p
  try {
    const current = instance.value.serverConfig
    await editInstance({
      instancePath: path.value,
      serverConfig: current
        ? { ...current, joinInstancePath: p }
        : {
            eula: false,
            motd: 'A Minecraft Server',
            port: 25565,
            maxPlayers: 20,
            onlineMode: false,
            nogui: true,
            world: { mode: 'create' },
            deployment: {
              config: { policy: 'mirror' },
              mods: { policy: 'mirror' },
              world: { policy: 'initialize' },
              extra: { policy: 'overlay' },
            },
            service: { enabled: false, name: '' },
            joinInstancePath: p,
          },
    })
  } catch (error) {
    report(error)
  }
}
// The shared launch composable is bound to the selected instance — on this
// page that is the server — so generating client options through it would
// reuse the server instance's runtime and java context for the client.
// Mirror the Context.ts wiring against the join target instead.
const joinTargetPath = computed(() => joinInstancePath.value ?? joinSuggestion.value)
const launchTarget = computed(
  () => instances.value.find((i) => i.path === joinTargetPath.value) ?? instance.value,
)
const localVersions = injection(kLocalVersions)
const javaContext = injection(kJavaContext)
const settingsState = injection(kSettingsState)
const targetVersion = useInstanceVersion(launchTarget, localVersions.versions, localVersions.servers)
const targetJava = useInstanceJava(
  launchTarget,
  targetVersion.resolvedVersion,
  javaContext.all,
  computed(() => settingsState.state.value?.globalJava),
)
// The server instance's own effective Java (manual pick, else auto-detected),
// surfaced as the "Java 17" chip on the status card. Mirrors the join-target
// resolution above but pinned to this instance with no resolved client
// version — the resolver keys off the server's detected runtime instead.
const serverJava = useInstanceJava(
  instance,
  computed(() => undefined),
  javaContext.all,
  computed(() => settingsState.state.value?.globalJava),
)
// Only chip out a real, resolvable Java: the resolver yields `undefined` when
// nothing fully matches (auto mode) and `majorVersion: -1` for a pinned path
// that no longer resolves. Both cases stay silent here; Base Settings shows
// the proper error states.
const serverJavaRecord = computed(() => {
  const rec = serverJava.status.value?.java
  return rec && rec.majorVersion > 0 ? rec : undefined
})
const targetMods = useInstanceMods(
  computed(() => launchTarget.value.path),
  computed(() => launchTarget.value.runtime),
  targetJava.java,
)
const targetLaunch = useInstanceLaunch(
  launchTarget,
  targetVersion.versionId,
  targetVersion.serverVersionId,
  targetJava.java,
  userProfile,
  settingsState,
  targetMods.mods,
)

async function onJoin() {
  const target = joinTargetPath.value
  if (!target || joining.value) return
  joining.value = true
  try {
    await targetLaunch.launch('client', {
      server: { host: serverIp.value, port: serverPort.value },
    })
  } catch (error) {
    report(error)
  } finally {
    joining.value = false
  }
}
// High-confidence crash markers. Checked only during startup, before the
// ready line; a crash after readiness surfaces through the exit code.
const FATAL_STARTUP_PATTERN = /Exception in server tick loop|Failed to start/i
// Log auto-follow: with chronological (newest-at-bottom) output, follow the
// tail while the reader stays near the bottom; scrolling up to read earlier
// output must not be fought by the next flush.
let stickToBottom = true

// Readiness confirmation: the "Done" log line alone is not trustworthy on
// modded servers (Forge/NeoForge can emit it mid-load), so it only triggers
// a Server List Ping probe against the configured bind address/port. The
// probe flips `serverReady` when the server answers, or falls back to
// log-only readiness if the port stays unreachable.
const readyProbe = useServerReadyProbe({
  isOnline: async () =>
    !isServerOffline(await pingServer({ host: serverIp.value, port: serverPort.value })),
  isActive: () => !!pid.value && !startupFailed.value,
  onReady: () => {
    serverReady.value = true
  },
  // Forge/NeoForge can emit the ready line while still loading; pinging the
  // instant it appears lands inside the "still starting" window and logs a
  // disconnect. A short grace lets quick-loading servers answer the first
  // ping cleanly instead.
  initialDelayMs: 2_000,
})

function flushOutput() {
  flushTimer = undefined
  logVersion.value++
  logLineCount.value = logStore.lineCount
  // Safety net: the ready line can be missed (component unmounted during
  // startup, superseded probe, stale hot-reload state) — re-arm the
  // readiness probe on the next flush whenever the recent log shows the
  // server finished booting but readiness was never confirmed.
  if (
    pid.value &&
    !serverReady.value &&
    !startupFailed.value &&
    !readyProbe.isProbing() &&
    isServerReady(logStore.getTailText())
  ) {
    readyProbe.start()
  }
}

function setOutput(value: string) {
  logStore.setContent(value)
  if (flushTimer) clearTimeout(flushTimer)
  flushOutput()
  // The seeded console history can contain the ready line far outside the
  // recent tail (e.g. opening the page on a long-running server), where the
  // per-flush check cannot see it: scan the seeded lines once and arm the
  // readiness probe the same way a fresh flush would.
  if (
    pid.value &&
    !serverReady.value &&
    !startupFailed.value &&
    !readyProbe.isProbing() &&
    logStore.findLastLineIndexMatching((line) => isServerReady(line.text)) >= 0
  ) {
    readyProbe.start()
  }
}

function appendOutput(chunk: string, kind?: ServerLogLineKind) {
  logStore.appendChunk(chunk, kind)
  // A marker can be split across chunks, so inspect the recent tail too.
  const recent = logStore.getTailText()
  // Log-derived transitions only apply while a process is attached: after
  // the exit event detached it, a short shutdown's trailing "Stopping the
  // server" line inside the lookback window must not re-mark the server as
  // stopping (wedging the launch button in its loading state) nor start a
  // readiness probe against a dead process.
  if (pid.value) {
    // The isProbing guard arms the ready-probe once per probe lifecycle:
    // Forge startup emits log chunks in bursts around the ready line, and
    // re-arming on every chunk would spawn parallel probes — each pinging
    // the still-booting server and logging a "Server is still starting!"
    // disconnect. The running probe keeps polling on its own.
    if (!serverReady.value && !readyProbe.isProbing() && isServerReady(recent)) readyProbe.start()
    if (!serverStopping.value && isServerStopping(recent)) serverStopping.value = true
    if (!serverReady.value && FATAL_STARTUP_PATTERN.test(recent)) markStartupFailed()
  }
  flushTimer ??= setTimeout(flushOutput, 80)
}

// Chronological (terminal-style): the newest lines append at the bottom so
// fresh output streams in below and the pane follows the tail. Only a
// bounded window of the session renders; the store keeps everything for
// search.
const RENDER_LINE_WINDOW = 4000
const renderLines = computed(() => {
  void logVersion.value
  return logStore.getRenderWindow(RENDER_LINE_WINDOW)
})
// Honest hint when the retained session outgrows the render window.
const logWindowHint = computed(() => {
  void logVersion.value
  const retained = logStore.lineCount
  const total = retained + logStore.droppedLineCount
  if (total <= RENDER_LINE_WINDOW) return ''
  return t('server.logWindowHint', {
    shown: Math.min(RENDER_LINE_WINDOW, retained),
    total,
  })
})

// Search (match-list view): the query scans the whole retained session and
// the pane swaps the live log for the newest matches. Results snapshot on
// query change so a streaming server cannot reshuffle the list mid-read.
const LOG_SEARCH_DEBOUNCE_MS = 150
const MAX_SEARCH_RESULTS = 2000
// Vuetify's clearable icon resets the model to `null` (not `''`), so the
// query is nullable and every read guards it.
const logSearchQuery = ref<string | null>('')
const logSearchResults = ref<ReturnType<typeof logStore.search> | null>(null)
let logSearchDebounceTimer: ReturnType<typeof setTimeout> | undefined
watch(logSearchQuery, (value) => {
  if (logSearchDebounceTimer) clearTimeout(logSearchDebounceTimer)
  logSearchDebounceTimer = setTimeout(() => {
    const query = (value ?? '').trim()
    if (!query) {
      logSearchResults.value = null
      return
    }
    logSearchResults.value = logStore.search(query, MAX_SEARCH_RESULTS)
    nextTick(() => {
      if (logElement.value) logElement.value.scrollTop = 0
    })
  }, LOG_SEARCH_DEBOUNCE_MS)
})
const logSearchTruncatedHint = computed(() => {
  const results = logSearchResults.value
  if (!results || results.total <= results.matches.length) return ''
  return t('server.logMatchesTruncated', { shown: results.matches.length, total: results.total })
})

// Level colors come from the theme (error/warning CSS variables); command
// echoes and launcher system lines get their own subtle accents.
const LEVEL_CLASS: Record<ServerLogLineLevel, string | undefined> = {
  error: 'server-console-line--error',
  warn: 'server-console-line--warn',
  debug: 'server-console-line--debug',
  info: undefined,
  plain: undefined,
}
function consoleLineClass(line: ServerLogLine) {
  const kindClass =
    line.kind === 'command'
      ? 'server-console-line--command'
      : line.kind === 'system'
        ? 'server-console-line--system'
        : undefined
  return [kindClass ?? LEVEL_CLASS[line.level], { 'server-console-line--dim': line.dim }]
}
const command = ref('')
const logElement = ref<HTMLElement>()

// Console command history, persisted per instance. Arrow Up / Arrow Down in
// the command field cycles through it, like a real server console.
const HISTORY_LIMIT = 50
const commandHistory = ref<string[]>([])
let historyIndex = -1

function commandHistoryKey() {
  return `server-instance-command-history:${path.value}`
}

function loadCommandHistory() {
  historyIndex = -1
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(commandHistoryKey()) ?? '[]')
    commandHistory.value = Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string').slice(-HISTORY_LIMIT)
      : []
  } catch {
    commandHistory.value = []
  }
}

function pushCommandHistory(value: string) {
  commandHistory.value = [...commandHistory.value.filter((v) => v !== value), value].slice(
    -HISTORY_LIMIT,
  )
  historyIndex = -1
  try {
    localStorage.setItem(commandHistoryKey(), JSON.stringify(commandHistory.value))
  } catch {
    // Storage may be unavailable; history is a convenience only.
  }
}

function onCommandKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  if (!commandHistory.value.length) return
  event.preventDefault()
  if (event.key === 'ArrowUp') {
    historyIndex =
      historyIndex < 0 ? commandHistory.value.length - 1 : Math.max(0, historyIndex - 1)
  } else {
    if (historyIndex < 0) return
    historyIndex += 1
    if (historyIndex >= commandHistory.value.length) {
      historyIndex = -1
      command.value = ''
      return
    }
  }
  command.value = commandHistory.value[historyIndex] ?? ''
}

function report(error: unknown) {
  notify({ level: 'error', title: t('server.launch'), body: getErrorMessage(error) })
}

function isServerReady(log: string) {
  // Vanilla emits this after the world is loaded, but modded servers can emit
  // it while mods are still finishing async work — so the line only triggers
  // the Server List Ping readiness probe (readyProbe) instead of marking the
  // server ready on its own.
  return /Done \([^\r\n]*\)!/.test(log)
}

function isServerStopping(log: string) {
  return /Stopping (?:the )?server/i.test(log)
}

function markStartupFailed() {
  if (startupFailed.value) return
  startupFailed.value = true
  readyProbe.stop()
}

async function forceStop() {
  if (!pid.value) return
  // Mark as stopping so the unexpected-exit detection does not treat the
  // intentional kill as a crash.
  serverStopping.value = true
  busy.value = true
  try {
    await service.kill(pid.value, true)
  } catch (error) {
    serverStopping.value = false
    report(error)
  } finally {
    busy.value = false
  }
}

async function copyAddress() {
  const text = `${serverIp.value}:${serverPort.value}`
  try {
    await navigator.clipboard.writeText(text)
    notify({ level: 'success', title: t('shared.copied') })
  } catch {
    notify({ level: 'error', title: t('shared.copyFailed'), body: t('shared.copyFailedHint') })
  }
}

const runningChip = computed(() => {
  if (!pid.value) return t('baseSetting.info.stopped')
  if (!serverReady.value) return t('baseSetting.info.starting')
  const memory = instance.value.maxMemory
  if (!memory) return t('baseSetting.info.running')
  const size = memory >= 1024 ? `${Math.round((memory / 1024) * 10) / 10} GiB` : `${memory} MiB`
  return `${t('baseSetting.info.running')} · ${size}`
})

function resetServerState() {
  pid.value = undefined
  serverReady.value = false
  serverStopping.value = false
  cancelForceStop()
  statusProbed.value = false
  setupState.value = undefined
  startupFailed.value = false
  serverPort.value = DEFAULT_SERVER_PORT
  serverIp.value = 'localhost'
  // Consent and any pending launch belong to the previous server.
  eulaLoaded.value = false
  eula.value = false
  eulaDialog.value = false
  eulaDialogLaunch.value = false
  setOutput('')
  command.value = ''
  cancelForceStop()
  readyProbe.stop()
  stickToBottom = true
}

async function load() {
  const current = path.value
  resetServerState()
  if (!current || instance.value.instanceType !== 'serverInstance') {
    eula.value = false
    eulaLoaded.value = false
    return
  }
  loadCommandHistory()
  let eulaResolved = false
  try {
    const [accepted, processes, properties, setup] = await Promise.all([
      service.getServerPackEula(current),
      service.getGameProcesses(),
      // A missing server.properties is normal before the first start.
      service.getServerProperties(current).catch(() => ({}) as Record<string, string>),
      service.getServerPackSetup(current).catch(() => undefined),
    ])
    if (path.value !== current) return
    eula.value = accepted
    eulaLoaded.value = true
    eulaResolved = true
    setupState.value = setup
    const rawPort = Number.parseInt(properties['server-port'] ?? '', 10)
    serverPort.value = Number.isFinite(rawPort)
      ? Math.min(65535, Math.max(1, rawPort))
      : DEFAULT_SERVER_PORT
    const rawIp = (properties['server-ip'] ?? '').trim()
    serverIp.value = rawIp || 'localhost'
    const running = processes.find(
      (p) => p.side === 'server' && p.options.gameDirectory === current,
    )
    const consoleOutput = running ? await service.getServerConsole(running.pid) : ''
    if (path.value !== current) return
    pid.value = running?.pid
    // Pre-spawn provisioning lines live in the module-level buffer; a running
    // server's console is appended after them so the pane keeps one timeline.
    const buffered = getSetupOutput(current)
    setOutput(buffered ? (consoleOutput ? buffered + consoleOutput : buffered) : consoleOutput)
    serverStopping.value = !!running && isServerStopping(logStore.getTailText())
    // Populate the status card on page open and on instance switch, but never
    // against a still-booting server: Forge/FML answers every status
    // handshake with a "Server is still starting!" disconnect and floods the
    // console. While a process is attached, the first ping is deferred to the
    // ready-probe — armed right here by the log captured above (flushOutput
    // safety net) or by the next log flush when the ready line arrives — and
    // the `serverReady` watcher refreshes this card once the server answers.
    // A stopped server has nothing to spam, so probing it immediately keeps
    // the offline chip honest without waiting for the first poll tick.
    if (!pid.value) probeStatus()
  } catch (error) {
    if (path.value !== current) return
    if (!eulaResolved) {
      // Conservative fallback for the current path: surface the warning icon.
      eula.value = false
      eulaLoaded.value = true
    }
    report(error)
  }
}

async function setEula(value: boolean | null) {
  const accepted = value === true
  const isCurrent = captureServer()
  try {
    await service.setServerPackEula(path.value, accepted)
    if (isCurrent()) eula.value = accepted
  } catch (error) {
    report(error)
  }
}

async function toggleServer() {
  busy.value = true
  const launchingPath = path.value
  const isCurrent = captureServer()
  try {
    if (pid.value) {
      const stoppingPid = pid.value
      serverStopping.value = true
      try {
        // Mid-boot the console reader may not be up yet, so a graceful stop
        // can be impossible; fall through to the process-tree kill instead of
        // leaving a hung start without an escape hatch.
        const writable = await service.sendServerCommand(stoppingPid, 'stop')
        if (!isCurrent() || pid.value !== stoppingPid) return
        // Record the stop in the pane either way: the graceful command when
        // the console accepted it, or the intent that triggered the kill.
        echoConsoleCommand('stop')
        if (writable) scheduleForceStop()
        else await forceStop()
      } catch (error) {
        if (isCurrent() && pid.value === stoppingPid) serverStopping.value = false
        throw error
      }
    } else {
      setOutput('')
      stickToBottom = true
      // Mark the pre-spawn phase (pack setup, downloads) so a quit
      // confirmation covers the whole launch, not just the spawned process.
      markServerLaunching(launchingPath)
      clearSetupOutput(launchingPath)
      // Warn, but do not block, when the configured port is already taken.
      const portAvailable = await service.isServerPortAvailable(launchingPath).catch(() => true)
      if (!isCurrent() || pid.value) return
      if (!portAvailable) {
        notify({
          level: 'warning',
          title: t('server.launch'),
          body: t('server.portInUse', { port: serverPort.value }),
        })
      }
      const options = await generateLaunchOptions(
        launchingPath,
        userProfile.value,
        '',
        'server',
        {
          version: instance.value.runtime.minecraft || 'server',
          nogui: true,
        },
        true,
      )
      if (!isCurrent() || pid.value) return
      const launched = await service.launchServerPack(options)
      if (isCurrent()) pid.value = launched
    }
  } catch (error) {
    if (isCurrent()) report(error)
  } finally {
    busy.value = false
    // Once `launchServerPack` resolves the process is tracked, so the
    // running-server view takes over from the launching mark.
    unmarkServerLaunching(launchingPath)
  }
}

function clearLog() {
  logStore.clear()
  clearSetupOutput(path.value)
  // Keep an active search snapshot honest: the cleared store has nothing
  // left to match.
  const query = logSearchQuery.value?.trim() ?? ''
  logSearchResults.value = query ? logStore.search(query, MAX_SEARCH_RESULTS) : null
  if (flushTimer) clearTimeout(flushTimer)
  flushOutput()
}

async function sendCommand() {
  if (!pid.value || !command.value.trim()) return
  const value = command.value
  busy.value = true
  try {
    if (!(await service.sendServerCommand(pid.value, value)))
      throw new Error('Server console is not writable')
    // Echo only after a successful write so a failed send stays invisible.
    echoConsoleCommand(value)
    command.value = ''
    pushCommandHistory(value)
  } catch (error) {
    report(error)
  } finally {
    busy.value = false
  }
}

// Echo a console command into the log pane the way a terminal's local echo
// would: the pane is the only session history, and without the input line
// the reader cannot tell which response belongs to which command.
function echoConsoleCommand(value: string) {
  appendOutput(`> ${value}\n`, 'command')
}

function onStart(event: { pid: number; gameDirectory: string; side?: string }) {
  if (event.side !== 'server' || event.gameDirectory !== path.value) return
  pid.value = event.pid
  serverReady.value = false
  serverStopping.value = false
  startupFailed.value = false
  cancelForceStop()
  readyProbe.stop()
  stickToBottom = true
}
function onSetupOutput(event: { gameDirectory: string; content: string }) {
  if (event.gameDirectory !== path.value) return
  appendOutput(event.content)
}
function onOutput(event: { pid: number; stdout?: string; stderr?: string }) {
  if (event.pid !== pid.value) return
  appendOutput(event.stdout ?? event.stderr ?? '')
}
function onExit(event: { pid: number; code?: number; signal?: string }) {
  if (event.pid !== pid.value) return
  const wasStopping = serverStopping.value
  pid.value = undefined
  serverReady.value = false
  serverStopping.value = false
  cancelForceStop()
  readyProbe.stop()
  // The run is over: drop its buffered provisioning lines so a later remount
  // starts empty instead of reviving a dead run's log.
  clearSetupOutput(path.value)
  appendOutput(
    `\n[XMCL] ${t('server.processExited', { status: event.code ?? event.signal ?? '?' })}\n`,
  )
  // The server may have rewritten eula.txt while running; re-read it so the
  // page reflects what is actually on disk.
  void service
    .getServerPackEula(path.value)
    .then((accepted) => {
      eula.value = accepted
    })
    .catch(() => undefined)
  // Anything other than a user-initiated stop ending non-zero is a crash or
  // a failed startup; surface it instead of leaving a silent stopped chip.
  const exitCode = event.code ?? (event.signal ? 1 : 0)
  if (!wasStopping && exitCode !== 0) markStartupFailed()
}

service.on('server-setup-output', onSetupOutput)
service.on('minecraft-start', onStart)
service.on('minecraft-stdout', onOutput)
service.on('minecraft-stderr', onOutput)
service.on('minecraft-exit', onExit)
onBeforeUnmount(() => {
  if (flushTimer) clearTimeout(flushTimer)
  if (logSearchDebounceTimer) clearTimeout(logSearchDebounceTimer)
  // The force-stop grace timer is module-level on purpose: it must fire
  // (and stay visible after remount) while the stop is in flight across a
  // tab switch. It is cancelled when the process exits, on reset, and for
  // deleted instances.
  readyProbe.stop()
  service.removeListener('server-setup-output', onSetupOutput)
  service.removeListener('minecraft-start', onStart)
  service.removeListener('minecraft-stdout', onOutput)
  service.removeListener('minecraft-stderr', onOutput)
  service.removeListener('minecraft-exit', onExit)
})
watch(path, load, { immediate: true })
// Only follow the log while the reader is near the bottom (newest lines
// append last); scrolling up to read earlier output must not be fought by
// the next flush.
function onLogScroll() {
  const el = logElement.value
  if (!el) return
  stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48
}

watch(logVersion, () =>
  nextTick(() => {
    const el = logElement.value
    // Auto-follow only for the live log; the search snapshot has its own
    // scroll position the reader controls.
    if (el && stickToBottom && !logSearchResults.value) el.scrollTop = el.scrollHeight
  }),
)
</script>

<style scoped>
.v-card {
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: white;
  transition: border-color 0.5s ease;
}

.v-card:hover {
  border-color: rgba(var(--v-theme-primary), 0.45);
}

.server-instance {
  color: rgb(var(--v-theme-on-surface));
  text-shadow: none !important;
}

.server-instance :deep(*) {
  text-shadow: none !important;
}

.server-instance__eyebrow {
  color: rgba(var(--v-theme-on-surface), 0.58);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.server-instance__title {
  margin-top: 3px;
  font-size: 1.55rem;
  font-weight: 650;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.server-instance__subtitle {
  margin-top: 4px;
  color: rgba(var(--v-theme-on-surface), 0.62);
  font-size: 0.85rem;
}

.server-instance__grid {
  display: grid;
  align-items: start;
  gap: 18px;
}

.server-page-alert {
  backdrop-filter: blur(var(--blur-card));
  background-image: linear-gradient(rgba(0, 0, 0, 0.25), rgba(0, 0, 0, 0.25));
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.server-instance__panel {
  min-width: 0;
}

.server-instance__panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.server-instance__panel-heading h2,
.server-instance__section-title h2 {
  font-size: 0.95rem;
  font-weight: 600;
}

/* Vuetify selection controls render the box and its label flush; give the
   EULA dialog checkbox an explicit gap so the body text breathes. */
.server-eula-checkbox :deep(.v-label) {
  padding-inline-start: 8px;
}

/* Blur-only frost for the join-with field, per design preference: the
   backdrop-filter softens whatever sits behind the (transparent) field;
   the surface blur token keeps it in sync with the theme setting. */
.server-instance__join :deep(.v-field) {
  -webkit-backdrop-filter: blur(var(--surface-blur));
  backdrop-filter: blur(var(--surface-blur));
}

.server-instance__join-btn {
  -webkit-backdrop-filter: blur(var(--surface-blur));
  backdrop-filter: blur(var(--surface-blur));
}

.server-console {
  /* Absolutely fills the relative wrapper: the raw log (which can be
     megabytes) must not dictate the row height — the row floor (lg:min-h)
     sizes the card — so the pane scrolls internally instead. */
  position: absolute;
  inset: 0;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  padding: 0.9rem 1rem;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.28);
  color: rgba(var(--v-theme-on-surface), 0.9);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.78rem;
  line-height: 1.55;
  text-shadow: none !important;
  /* Console text must stay mouse-selectable: copying stack traces and
     server lines is routine, and ancestors may opt out of selection. */
  user-select: text;
  -webkit-user-select: text;
  cursor: text;
}

/* Per-line level colors follow the theme settings (error/warning CSS
   variables); stack-trace continuations dim, command echoes and launcher
   system lines get their own subtle accents. */
.server-console-line--error {
  color: var(--color-error);
}

.server-console-line--warn {
  color: var(--color-warning);
}

.server-console-line--debug {
  color: var(--color-secondary-text);
}

.server-console-line--command {
  color: rgb(var(--v-theme-primary), 0.95);
}

.server-console-line--system {
  color: var(--color-info);
}

.server-console-line--dim {
  opacity: 0.72;
}

/* Match rows carry the store line number as a non-selectable gutter so
   copying a match does not drag the number along. */
.server-console-line--match {
  display: flex;
  gap: 0.6rem;
  align-items: baseline;
}

.server-console-line__number {
  flex-shrink: 0;
  min-width: 3.5rem;
  text-align: right;
  color: var(--color-secondary-text);
  user-select: none;
  -webkit-user-select: none;
}

.server-console__hint {
  color: var(--color-secondary-text);
  font-style: italic;
}

.server-log-search {
  max-width: 260px;
  min-width: 180px;
}

/* The app hides scrollbars by default; opt this log in (visible-scroll) and
   give it a 16px lane with an 8px centered thumb (4px transparent borders,
   clipped to the padding box) plus 8px track clearance from the console's
   own 8px rounded corners. Same pattern as AppGameExitDialog/MarketBase. */
.server-console::-webkit-scrollbar {
  width: 16px;
  height: 16px;
}

.server-console::-webkit-scrollbar-thumb:vertical {
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-radius: 6px;
  background-clip: padding-box;
}

.server-console::-webkit-scrollbar-track {
  /* Match the thumb's transparent 4px side borders: the visible scrollbar
     then has the same inset on the right as on the top and bottom. */
  margin: 4px;
}

/* Normal-instance launch-pill placement: circular icon button embedded at
   the leading edge (40px circle + 22px icon at the 52px pill height). */
.server-launch-play {
  position: absolute;
  inset-inline-start: 8px;
  top: 50%;
  transform: translateY(-50%);
  width: 40px;
  height: 40px;
  color: #fff !important;
  /* Decorative state indicator: the pill itself is the only click target. */
  pointer-events: none;
}

.server-launch-play__icon {
  font-size: 22px;
}

.server-instance__settings {
  margin-top: 26px;
}

.server-instance__section-title {
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 0 2px 12px;
}

@media (max-width: 900px) {
  .server-instance__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 600px) {
  .server-instance {
    padding-right: 12px;
    padding-left: 12px;
  }
}
</style>
