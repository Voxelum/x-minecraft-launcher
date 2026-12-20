<template>
  <main class="server-instance mx-auto w-full max-w-[88rem] px-4 pb-8 pt-3">
    <Teleport defer to="#modrinth-header-primary-action-slot">
      <div class="flex items-center gap-2">
        <div class="relative inline-flex">
          <v-btn
            :color="pid ? 'error' : serverInstallMode ? 'info' : 'primary'"
            rounded="pill"
            :variant="!pid && !eula && !serverInstallMode ? 'tonal' : undefined"
            size="x-large"
            class="pl-18 pr-8 text-xl"
            data-testid="dedicated-server-launch"
            :disabled="launchDisabled"
            @click="onLaunchToggleClick"
          >
            {{
              serverInstallMode
                ? serverInstalling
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
            :loading="serverInstalling || busy || serverStopping"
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
            {{ t('baseSetting.title') }}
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

      <!-- 45rem row floor (675px at the 15px root) gives the console ~430px
           of log before it scrolls; the info card keeps its natural height. -->
      <div class="flex flex-col lg:flex-row items-stretch justify-center gap-4 lg:min-h-[45rem]">
        <div class="flex flex-col gap-4 min-w-0 lg:w-2/3 lg:max-w-[52rem]">
          <v-card
            class="eula-agreement d-flex align-center"
            :color="cardColor"
            :style="{ 'backdrop-filter': `blur(${blurCard}px)` }"
          >
            <v-checkbox
              :model-value="eula"
              :disabled="!!pid || busy || !eulaLoaded"
              color="primary"
              density="compact"
              hide-details
              @update:model-value="setEula"
            >
              <template #label>
                <i18n-t keypath="eula.body" tag="span">
                  <template #eula>
                    <a href="https://aka.ms/MinecraftEULA" target="_blank" @click.stop>EULA</a>
                  </template>
                </i18n-t>
              </template>
            </v-checkbox>

            <Transition name="fade">
              <v-icon v-if="eulaLoaded && !eula" class="ml-auto" color="warning">warning</v-icon>
            </Transition>
          </v-card>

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
                <v-chip
                  size="small"
                  color="secondary"
                  variant="tonal"
                  label
                  class="cursor-pointer"
                  @click="copyAddress"
                >
                  {{ serverIp }}:{{ serverPort }}
                  <v-icon class="ml-2 mr-n1">content_copy</v-icon>
                </v-chip>
                <v-chip
                  size="small"
                  variant="tonal"
                  :color="!pid ? 'error' : serverReady ? 'success' : 'warning'"
                  prepend-icon="circle"
                >
                  {{ runningChip }}
                </v-chip>
                <v-btn
                  icon
                  size="small"
                  variant="text"
                  :aria-label="t('server.clearLog')"
                  :disabled="!output"
                  @click="clearLog"
                >
                  <v-icon size="18">delete_sweep</v-icon>
                </v-btn>
              </div>
            </div>

            <form
              class="flex items-center gap-2"
              @submit.prevent="sendCommand"
              @keydown="onCommandKeydown"
            >
              <v-text-field
                v-model="command"
                :label="t('server.command')"
                :disabled="!pid || !serverReady || serverStopping || busy"
                variant="outlined"
                density="comfortable"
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

            <div class="relative min-h-[17rem] flex-1">
              <pre ref="logElement" class="visible-scroll server-console" @scroll="onLogScroll">{{
                displayOutput || t('server.logWaiting')
              }}</pre>
            </div>
          </v-card>
        </div>

        <div v-if="headerData" class="min-w-0 lg:flex-1">
          <HomeUpstreamHeader :value="headerData" />
        </div>
      </div>
    </div>
  </main>
</template>

<script setup lang="ts">
import { kInstance } from '@/composables/instance'
import { kInstances } from '@/composables/instances'
import { InstanceEditInjectionKey, useInstanceEdit } from '@/composables/instanceEdit'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { kCompact } from '@/composables/scrollTop'
import { useNotifier } from '@/composables/notifier'
import { markServerLaunching, unmarkServerLaunching } from '@/composables/runningServers'
import { useService } from '@/composables/service'
import { isServerOffline } from '@/composables/serverStatus'
import { useServerReadyProbe } from '@/composables/serverReadyProbe'
import { useUpstreamData } from '@/composables/upstreamData'
import { kUserContext } from '@/composables/user'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { LaunchServiceKey, ServerStatusServiceKey } from '@xmcl/runtime-api'
import HomeUpstreamHeader from './HomeUpstreamHeader.vue'
import { useGamepadAction } from '@/composables/gamepad'
import { kTheme } from '@/composables/theme.js'

const { t } = useI18n()
const router = useRouter()
const { instance, path } = injection(kInstance)
const { edit: editInstance } = injection(kInstances)
const { cardColor, blurCard } = injection(kTheme)
const instanceEdit = useInstanceEdit(instance, editInstance)
provide(InstanceEditInjectionKey, instanceEdit)
watch(path, () => instanceEdit.load(), { immediate: true })
const { userProfile } = injection(kUserContext)
const { generateLaunchOptions } = injection(kInstanceLaunch)
const service = useService(LaunchServiceKey)
const { pingServer } = useService(ServerStatusServiceKey)
const { notify } = useNotifier()
// Page compact: this page always starts with the full-size header title, like
// the classic home page. Other pages (e.g. Base Settings, Mods) force the
// compact header while mounted, so reset it on entry — otherwise the small
// title leaks back into this page after navigating away from them.
const compact = injection(kCompact)
onMounted(() => {
  compact.value = false
})
const { headerData } = useUpstreamData()

// Gamepad: X toggles the server, mirroring the primary header button.
useGamepadAction('X', {
  label: () => (pid.value ? t('launch.stop') : t('launch.launch')),
  handler: () => {
    if (!busy.value) void toggleServer()
  },
  disabled: () => busy.value || (!pid.value && !eula.value),
})

// A process ID only means the JVM was spawned. Do not expose server controls
// until the server is confirmed ready: the log ready line only triggers the
// Server List Ping probe below, which is the actual readiness gate.
const pid = ref<number>()
const serverReady = ref(false)
const serverStopping = ref(false)
const busy = ref(false)
const eula = ref(false)
// The warning icon only renders once the EULA state has actually been read,
// so switching servers (or entering the page) never flashes it mid-flight.
const eulaLoaded = ref(false)
const output = ref('')
// Server consoles emit thousands of small chunks while starting. Keep the raw
// text outside Vue and flush the rendered log at a fixed rate.
const MAX_OUTPUT = 256 * 1024
let rawOutput = ''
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

const serverInstalling = ref(false)
const serverInstallMode = computed(
  () => !pid.value && (setupState.value === 'missingFiles' || setupState.value === 'incomplete'),
)
const launchDisabled = computed(() =>
  serverInstallMode.value
    ? serverInstalling.value
    : // During boot the pill stays an enabled Stop: a normal instance offers
      // Cancel/Stop while starting, and a hung start must not leave the user
      // without an in-app escape hatch. Only a stop in flight disables it.
      (!pid.value && !eula.value) || (!!pid.value && serverStopping.value),
)

async function onLaunchToggleClick() {
  // The spawn window between click and pid resolution must not double-launch.
  if (busy.value) return
  if (serverInstallMode.value) {
    await installServerFiles()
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
  serverInstalling.value = true
  const target = path.value
  // Cover the download phase with the quit confirmation, like the launch.
  markServerLaunching(target)
  try {
    const options = await generateLaunchOptions(
      target,
      userProfile.value,
      '',
      'server',
      { version: instance.value.runtime.minecraft || 'server', nogui: true },
      true,
    )
    await service.prepareServerInstance(options)
    await refreshSetupState()
    // Someone asking for an install usually wants the server running right
    // after; continue into the launch when the EULA is already accepted,
    // otherwise the button flips to Launch once the files are ready.
    if (eula.value) await toggleServer()
  } catch (e) {
    console.error('[ServerInstance] server files install failed', e)
    notify({ level: 'error', title: t('server.installPack'), body: getErrorMessage(e) })
  } finally {
    unmarkServerLaunching(target)
    serverInstalling.value = false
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

// Provisioning finishes right before the process spawns: refresh the setup
// state then so the "not installed yet" info clears without a page reload.
watch(pid, (value) => {
  if (value) void refreshSetupState()
})
// Crash / failed-start banner. Raised by fatal startup log patterns and by
// unexpected non-zero exits that were not a user-initiated stop.
const startupFailed = ref(false)
// A graceful `stop` can hang on a modded server; after a grace period,
// offer the process-tree kill as an escape hatch.
const forceStopVisible = ref(false)
const FORCE_STOP_GRACE_MS = 5_000
let forceStopTimer: ReturnType<typeof setTimeout> | undefined
// Listen port resolved from server.properties (vanilla default when unset).
const DEFAULT_SERVER_PORT = 25565
const serverPort = ref(DEFAULT_SERVER_PORT)
// Bind address from server.properties; the chip falls back to localhost.
const serverIp = ref('localhost')
// High-confidence crash markers. Checked only during startup, before the
// ready line; a crash after readiness surfaces through the exit code.
const FATAL_STARTUP_PATTERN = /Exception in server tick loop|Failed to start/i
// Log auto-follow: with newest-on-top output, follow while the reader stays
// near the top; scrolling down to read earlier output must not be fought by
// the next flush.
let stickToTop = true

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
})

function flushOutput() {
  flushTimer = undefined
  output.value = rawOutput
  // Safety net: the ready line can be missed (component unmounted during
  // startup, superseded probe, stale hot-reload state) — re-arm the
  // readiness probe on the next flush whenever the log shows the server
  // finished booting but readiness was never confirmed.
  if (
    pid.value &&
    !serverReady.value &&
    !startupFailed.value &&
    !readyProbe.isProbing() &&
    isServerReady(rawOutput)
  ) {
    readyProbe.start()
  }
}

function setOutput(value: string) {
  rawOutput = value.slice(-MAX_OUTPUT)
  if (flushTimer) clearTimeout(flushTimer)
  flushOutput()
}

function appendOutput(chunk: string) {
  // A marker can be split across chunks, so inspect the previous tail too.
  const recent = rawOutput.slice(-256) + chunk
  rawOutput = (rawOutput + chunk).slice(-MAX_OUTPUT)
  // Log-derived transitions only apply while a process is attached: after
  // the exit event detached it, a short shutdown's trailing "Stopping the
  // server" line inside the lookback window must not re-mark the server as
  // stopping (wedging the launch button in its loading state) nor start a
  // readiness probe against a dead process.
  if (pid.value) {
    if (!serverReady.value && isServerReady(recent)) readyProbe.start()
    if (!serverStopping.value && isServerStopping(recent)) serverStopping.value = true
    if (!serverReady.value && FATAL_STARTUP_PATTERN.test(recent)) markStartupFailed()
  }
  flushTimer ??= setTimeout(flushOutput, 80)
}

// Newest-on-top: render the most recent lines first so fresh output stays
// visible without scrolling the console.
const displayOutput = computed(() => {
  if (!output.value) return ''
  const lines = output.value.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines.reverse().join('\n')
})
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
  notify({ level: 'error', title: t('server.failedToStart') })
}

function scheduleForceStop() {
  if (forceStopTimer) clearTimeout(forceStopTimer)
  forceStopTimer = setTimeout(() => {
    forceStopVisible.value = true
  }, FORCE_STOP_GRACE_MS)
}

function cancelForceStop() {
  if (forceStopTimer) clearTimeout(forceStopTimer)
  forceStopTimer = undefined
  forceStopVisible.value = false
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
  setupState.value = undefined
  startupFailed.value = false
  serverPort.value = DEFAULT_SERVER_PORT
  serverIp.value = 'localhost'
  // `eula` is deliberately NOT reset here: it keeps the last known value
  // until the new server's state arrives, so switching servers does not
  // toggle the warning icon. load() clears it for non-server paths.
  setOutput('')
  command.value = ''
  cancelForceStop()
  readyProbe.stop()
  stickToTop = true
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
    const currentOutput = running ? await service.getServerConsole(running.pid) : ''
    if (path.value !== current) return
    pid.value = running?.pid
    // setOutput → flushOutput re-arms the readiness probe for a server
    // already running with the ready line in its log (the ping probe
    // confirms it instead of trusting the line outright).
    setOutput(currentOutput)
    serverStopping.value = !!running && isServerStopping(rawOutput)
  } catch (error) {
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
  try {
    await service.setServerPackEula(path.value, accepted)
    eula.value = accepted
  } catch (error) {
    report(error)
  }
}

async function toggleServer() {
  busy.value = true
  const launchingPath = path.value
  try {
    if (pid.value) {
      serverStopping.value = true
      try {
        // Mid-boot the console reader may not be up yet, so a graceful stop
        // can be impossible; fall through to the process-tree kill instead of
        // leaving a hung start without an escape hatch.
        const writable = await service.sendServerCommand(pid.value, 'stop')
        // Record the stop in the pane either way: the graceful command when
        // the console accepted it, or the intent that triggered the kill.
        echoConsoleCommand('stop')
        if (writable) scheduleForceStop()
        else await forceStop()
      } catch (error) {
        serverStopping.value = false
        throw error
      }
    } else {
      setOutput('')
      stickToTop = true
      // Mark the pre-spawn phase (pack setup, downloads) so a quit
      // confirmation covers the whole launch, not just the spawned process.
      markServerLaunching(launchingPath)
      // Warn, but do not block, when the configured port is already taken.
      const portAvailable = await service.isServerPortAvailable(path.value).catch(() => true)
      if (!portAvailable) {
        notify({
          level: 'warning',
          title: t('server.launch'),
          body: t('server.portInUse', { port: serverPort.value }),
        })
      }
      const options = await generateLaunchOptions(
        path.value,
        userProfile.value,
        '',
        'server',
        {
          version: instance.value.runtime.minecraft || 'server',
          nogui: true,
        },
        true,
      )
      pid.value = await service.launchServerPack(options)
    }
  } catch (error) {
    report(error)
  } finally {
    busy.value = false
    // Once `launchServerPack` resolves the process is tracked, so the
    // running-server view takes over from the launching mark.
    unmarkServerLaunching(launchingPath)
  }
}

function clearLog() {
  setOutput('')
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
  appendOutput(`> ${value}\n`)
}

function onStart(event: { pid: number; gameDirectory: string; side?: string }) {
  if (event.side !== 'server' || event.gameDirectory !== path.value) return
  pid.value = event.pid
  serverReady.value = false
  serverStopping.value = false
  startupFailed.value = false
  cancelForceStop()
  readyProbe.stop()
  stickToTop = true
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
  if (forceStopTimer) clearTimeout(forceStopTimer)
  readyProbe.stop()
  service.removeListener('server-setup-output', onSetupOutput)
  service.removeListener('minecraft-start', onStart)
  service.removeListener('minecraft-stdout', onOutput)
  service.removeListener('minecraft-stderr', onOutput)
  service.removeListener('minecraft-exit', onExit)
})
watch(path, load, { immediate: true })
// Only follow the log while the reader is near the top (newest lines render
// first); scrolling down to read earlier output must not be fought by the
// next flush.
function onLogScroll() {
  const el = logElement.value
  if (!el) return
  stickToTop = el.scrollTop < 48
}

watch(output, () =>
  nextTick(() => {
    const el = logElement.value
    if (el && stickToTop) el.scrollTop = 0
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

.eula-agreement {
  padding: 16px;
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

.server-console {
  /* Absolutely fills the relative wrapper: the raw log (which can be
     megabytes) must not dictate the row height — the row floor (lg:min-h)
     sizes the card — so the pre scrolls internally instead. */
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
