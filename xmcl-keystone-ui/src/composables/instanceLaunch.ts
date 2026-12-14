import { useService } from '@/composables'
import { ModFile } from '@/util/mod'
import { Instance, isBedrockInstance } from '@xmcl/instance'
import {
  AuthlibInjectorServiceKey,
  BaseServiceKey,
  BedrockServiceKey,
  InstanceServiceKey,
  JavaRecord,
  JavaServiceKey,
  LaunchOptions,
  LaunchServiceKey,
  UserProfile,
  UserServiceKey,
  VersionInstallServiceKey,
  generateLaunchOptionsWithGlobal,
} from '@xmcl/runtime-api'
import useSWRV from 'swrv'
import { InjectionKey, Ref, reactive } from 'vue'
import { useGlobalSettings, useSettingsState } from './setting'
import { javaVendors } from './java'
import { useDialog } from './dialog'
import { findJavaRuntimeUpdate, promptJavaUpdate } from './javaUpdate'
import {
  javaUpdateGeneration,
  joinJavaPromptGroup,
  rememberJavaReplacement,
  resolveJavaReplacement,
  withJavaPromptLock,
  withJavaUpdateLock,
} from './javaUpdateLock'
import { getInstalledJavaRuntimePath, isJavaExecutableWithinRuntime } from '@/util/javaState'
import {
  isRuntimeServiceError,
  runRendererAction,
  type RendererActionScope,
} from '@/rendererAction'
import {
  classifyRendererErrorReason,
  clearInstanceFunnelFlow,
  createFunnelFlowId,
  getInstanceFunnelFlow,
  isFunnelTelemetryEnabled,
  onFunnelTelemetryDisabled,
  trackFunnelStep,
  trackRendererTelemetryEvent,
  type CriticalFunnelName,
  type FunnelContext,
} from '@/funnelTelemetry'

class LaunchStageCancelled extends Error {
  constructor() {
    super('Aborted')
  }
}

export const kInstanceLaunch: InjectionKey<ReturnType<typeof useInstanceLaunch>> =
  Symbol('InstanceLaunch')

export async function resolveLaunchId(
  pid: number,
  eventLaunchId: string | undefined,
  getGameProcess: (pid: number) => Promise<{ launchId: string } | undefined>,
) {
  return eventLaunchId || (await getGameProcess(pid))?.launchId
}

// A saved preference can outlive a switch from vanilla to a mod loader.
// Ineligible packs must not warm the vanilla cache in the background either.
function aotRuntimeReason(inst: Instance) {
  if (isBedrockInstance(inst) || !inst.runtime.minecraft ||
      Object.entries(inst.runtime).some(([key, value]) => key !== 'minecraft' && value)) return 'vanilla'
  if (!/^(?:1\.21\.1$|2[6-9]\.)/.test(inst.runtime.minecraft)) return 'menuUnsupported'
  return ''
}

export function useInstanceLaunch(
  instance: Ref<Instance>,
  version: Ref<string | undefined>,
  serverVersion: Ref<string | undefined>,
  java: Ref<JavaRecord | undefined>,
  userProfile: Ref<UserProfile>,
  globalState: ReturnType<typeof useSettingsState>,
  mods: Ref<ModFile[]>,
  allInstances?: Ref<readonly Instance[]>,
) {
  const { refreshUser } = useService(UserServiceKey)
  const javaService = useService(JavaServiceKey)
  const {
    getJavaState, refreshLocalJava, removeJava, flushJavaUpdate,
    completeJavaReplacement, migrateJavaReferences,
  } = javaService
  const { getJavaRuntimes, install: installJava } = useService(VersionInstallServiceKey)
  const { launch, warmAot, cancelAot, kill, on, removeListener, getGameProcess, getGameProcesses } =
    useService(LaunchServiceKey)
  const { launch: launchBedrock } = useService(BedrockServiceKey)
  const {
    globalAssignMemory,
    globalMaxMemory,
    globalMinMemory,
    globalPrependCommand,
    globalPreExecuteCommand,
    globalVmOptions,
    globalMcOptions,
    globalFastLaunch,
    globalEnv,
    globalHideLauncher,
    globalShowLog,
    globalDisableAuthlibInjector,
    globalDisableElyByAuthlib,
    globalResolution,
  } = useGlobalSettings(globalState)
  const { getOrInstallAuthlibInjector } = useService(AuthlibInjectorServiceKey)
  const { getGameDataDirectory } = useService(BaseServiceKey)
  const { show: showJavaUpdatePrompt, hide: hideJavaUpdatePrompt } = useDialog('java-update')

  type LaunchStatus =
    | ''
    | 'spawning-process'
    | 'refreshing-user'
    | 'preparing-authlib'
    | 'checking-java-update'
    | 'confirming-java-update'
    | 'updating-java'
    | 'assigning-memory'
    | 'checking-permission'
    | 'launching'
  type LaunchStatusState = {
    status: LaunchStatus
    controllers: Record<string, AbortController>
    aborted: boolean
  }
  const allLaunchingStatus = shallowRef({} as Record<string, LaunchStatusState>)
  const launchToken = computed(() => getLaunchToken(userProfile.value, instance.value.path))
  const launchingStatus = computed(() => allLaunchingStatus.value[launchToken.value]?.status ?? '')
  const launching = computed(() =>
    Object.values(allLaunchingStatus.value).some((v) => v.status.length > 0),
  )

  const phases = reactive<Record<string, string>>({})
  const notices = reactive<Record<string, string>>({})
  const aotGeneration = ref(0)
  if (allInstances) {
    watch(() => {
      const enabled = allInstances.value.filter(i => i.vanillaAot && !aotRuntimeReason(i) &&
        (i.path !== instance.value.path || !mods.value.some(m => m.enabled)))
      const current = enabled.find(i => i.path === instance.value.path)
      const versions = [...new Set([...(current ? [current.runtime.minecraft] : []), ...enabled.map(i => i.runtime.minecraft)])]
      return { versions, generation: aotGeneration.value }
    }, ({ versions }, _, cleanup) => {
      if (!versions.length) return
      let stopped = false
      const run = async () => {
        await warmAot(versions).catch(() => {})
        if (!stopped) timer = window.setTimeout(run, 60000)
      }
      let timer = window.setTimeout(run, 750)
      cleanup(() => {
        stopped = true
        window.clearTimeout(timer)
      })
    }, { immediate: true, flush: 'post' })
  }

  const aotPhase = computed(() => phases[instance.value.path] || '')
  const aotNotice = computed(() => notices[instance.value.path] || '')
  const aotReason = computed(() => {
    const inst = instance.value
    const reason = aotRuntimeReason(inst)
    if (reason) return reason
    if (userProfile.value.authority.includes('authserver.ely.by') &&
        !(inst.disableElybyAuthlib ?? globalDisableElyByAuthlib.value)) return 'agent'
    if (mods.value.some(m => m.enabled)) return 'mods'
    if (/^(https?:|x:\/\/dev)/i.test(userProfile.value.authority) &&
        !(inst.disableAuthlibInjector ?? globalDisableAuthlibInjector.value)) return 'agent'
    const args = inst.vmOptions ?? (java.value?.vmOptions?.length ? java.value.vmOptions : globalVmOptions.value)
    if (args.some(a => /-javaagent|-agentlib:|-agentpath:/i.test(a))) return 'agent'
    const env = { ...globalEnv.value, ...inst.env }
    if (env.JAVA_TOOL_OPTIONS || env.JDK_JAVA_OPTIONS || env._JAVA_OPTIONS || env.JDK_AOT_VM_OPTIONS) return 'conflict'
    if (args.some(a => /-XX:[+-]?(AOT|Shared|Archive|UseShared)|-Xshare|^@/i.test(a)) ||
        inst.prependCommand || globalPrependCommand.value) return 'conflict'
    if (count.value || launching.value) return 'busy'
    return ''
  })
  // The same path can be retried before a cancelled Java probe has settled.
  // Use object identity, not the displayed phase, to distinguish attempts.
  const attempts = new Map<string, { minecraft: string; enableOnSuccess: boolean; started: boolean }>()
  on('aot-status', async ({ path, phase }) => {
    if (phase === 'complete') {
      aotGeneration.value++
      const attempt = attempts.get(path)
      const target = instance.value.path === path ? instance.value : allInstances?.value.find(i => i.path === path)
      if (attempt?.enableOnSuccess && target?.runtime.minecraft === attempt.minecraft) {
        try {
          await instanceService.editInstance({ instancePath: path, vanillaAot: true })
        } catch {
          phase = 'failed'
        }
      }
    }
    if (phase === 'invalid') notices[path] = phase
    else if (['checking', 'launching', 'loading', 'waiting', 'generating', 'hashing', 'cancelling', 'manual', 'stuck'].includes(phase)) {
      const attempt = attempts.get(path)
      if (attempt) attempt.started = true
      phases[path] = phase
    } else {
      attempts.delete(path)
      delete phases[path]
      notices[path] = phase
    }
  })

  async function java28(canDownload?: () => boolean) {
    for (const record of (await getJavaState()).all) {
      if (!record.valid || record.majorVersion !== 28 || record.replacesJava) continue
      const current = await javaService.resolveJava(record.path).catch(() => undefined)
      if (current?.majorVersion === 28) return record
    }
    if (!canDownload?.()) return
    for (const { uid: vendor } of [{ uid: 'org.openjdk.ea' }, ...javaVendors]) {
      const builds = await getJavaRuntimes(vendor, 'java28').catch(() => [])
      if (!canDownload()) return
      if (builds.length) return installJava({
        type: 'java', vendor, version: 'java28', majorVersion: 28, runtimeUrl: builds[0].runtimeUrl,
      })
    }
  }

  const instanceService = useService(InstanceServiceKey)
  const aotPrompt = ref<'train' | 'cancel' | 'force'>()
  function requestAotTraining() {
    if (!aotPhase.value && !aotReason.value) aotPrompt.value = 'train'
  }

  const stopAction = computed(() => !aotPhase.value ? undefined : aotPhase.value === 'stuck' ? 'force' : 'cancel')
  function requestAotStop() {
    if (stopAction.value) aotPrompt.value = stopAction.value
  }

  // Keep the confirmation open across ordinary progress updates, but never
  // apply it to a different instance or escalate a cancellation to a forced exit.
  watch([() => instance.value.path, () => instance.value.runtime.minecraft, stopAction], () => {
    aotPrompt.value = undefined
  }, { flush: 'sync' })

  async function confirmAot() {
    const action = aotPrompt.value
    aotPrompt.value = undefined
    if (action === 'train') return setAot('train')
    if (!action || !aotPhase.value || (action === 'force') !== (aotPhase.value === 'stuck')) return
    await stopAot(action === 'force')
  }

  async function setAot(mode: 'off' | 'use' | 'train') {
    const enabled = mode !== 'off'
    const path = instance.value.path
    if (phases[path] || (enabled && aotReason.value)) return
    delete notices[path]
    if (mode !== 'train') {
      if (!!instance.value.vanillaAot !== enabled) {
        await instanceService.editInstance({ instancePath: path, vanillaAot: enabled })
      }
      return
    }
    const attempt = { minecraft: instance.value.runtime.minecraft, enableOnSuccess: !instance.value.vanillaAot, started: false }
    attempts.set(path, attempt)
    phases[path] = 'checking'
    try {
      const isCurrent = () => attempts.get(path) === attempt && instance.value.path === path &&
        instance.value.runtime.minecraft === attempt.minecraft && !aotReason.value
      const runtime = await java28(isCurrent)
      if (!isCurrent()) return
      if (!runtime) {
        notices[path] = 'java'
        return
      }
      await launchWithTracking('client', { vanillaAot: 'train', java: runtime.path, hideLauncher: false })
    } catch {
      if (attempts.get(path) === attempt) notices[path] ||= 'failed'
    } finally {
      if (attempts.get(path) === attempt && !attempt.started) {
        attempts.delete(path)
        delete phases[path]
      }
    }
  }

  async function stopAot(force = false) {
    const path = instance.value.path
    if (phases[path] === 'checking' && !attempts.get(path)?.started) {
      attempts.delete(path)
      abort()
      delete phases[path]
      notices[path] = 'cancelled'
      return
    }
    await cancelAot({ path, force })
  }

  function assignStatus(
    token: string,
    status: LaunchStatus,
    controller?: AbortController,
    state = allLaunchingStatus.value[token],
  ) {
    if (!state || allLaunchingStatus.value[token] !== state) return
    if (controller) state.controllers[status] = controller
    state.status = status
    allLaunchingStatus.value = { ...allLaunchingStatus.value }
  }

  function beginLaunch(token: string): LaunchStatusState {
    const state = markRaw({ status: '' as LaunchStatus, controllers: {}, aborted: false })
    allLaunchingStatus.value = { ...allLaunchingStatus.value, [token]: state }
    return state
  }

  const error = ref<any | undefined>(undefined)

  const { data, mutate } = useSWRV(
    computed(() => `/${instance.value.path}/games`),
    async () => {
      console.log('revalidate game processes')
      const processes = await getGameProcesses()
      const filtered = processes.filter((p) => p.options.gameDirectory === instance.value.path)
      return filtered
    },
  )
  watch(instance, () => {
    mutate()
  })

  const gameProcesses = computed(() => data.value || [])
  const count = computed(() => data.value?.filter((v) => v.side === 'client').length ?? 0)
  const serverCount = computed(() => data.value?.filter((v) => v.side === 'server').length ?? 0)

  const windowReady = computed(() => {
    return data.value?.every((p) => p.ready)
  })

  interface ActiveLaunchFunnel {
    operationId: string
    launchId?: string
    pid?: number
    funnel: CriticalFunnelName
    flowId: string
    source: string
    instancePath: string
    startedAt: number
    settled: boolean
  }
  const activeLaunchFunnelsByOp = new Map<string, ActiveLaunchFunnel>()
  const activeLaunchFunnelsByLaunchId = new Map<string, ActiveLaunchFunnel>()
  const activeLaunchFunnelsByPid = new Map<number, ActiveLaunchFunnel>()
  const MAX_ACTIVE_LAUNCH_FUNNELS = 32

  const cleanupLaunchFunnel = (entry: ActiveLaunchFunnel) => {
    activeLaunchFunnelsByOp.delete(entry.operationId)
    if (entry.launchId && activeLaunchFunnelsByLaunchId.get(entry.launchId) === entry) {
      activeLaunchFunnelsByLaunchId.delete(entry.launchId)
    }
    if (entry.pid !== undefined && activeLaunchFunnelsByPid.get(entry.pid) === entry) {
      activeLaunchFunnelsByPid.delete(entry.pid)
    }
  }

  const invalidateLaunchFunnel = (entry: ActiveLaunchFunnel) => {
    entry.settled = true
    cleanupLaunchFunnel(entry)
  }

  const clearAllLaunchFunnels = () => {
    for (const entry of Array.from(activeLaunchFunnelsByOp.values())) {
      entry.settled = true
    }
    for (const entry of Array.from(activeLaunchFunnelsByLaunchId.values())) {
      entry.settled = true
    }
    for (const entry of Array.from(activeLaunchFunnelsByPid.values())) {
      entry.settled = true
    }
    activeLaunchFunnelsByOp.clear()
    activeLaunchFunnelsByLaunchId.clear()
    activeLaunchFunnelsByPid.clear()
  }

  const unsubscribeTelemetryDisable = onFunnelTelemetryDisabled(clearAllLaunchFunnels)
  if (typeof onUnmounted === 'function' && typeof getCurrentInstance === 'function' && getCurrentInstance()) {
    onUnmounted(() => {
      unsubscribeTelemetryDisable()
      clearAllLaunchFunnels()
    })
  }

  const pruneActiveLaunchFunnels = () => {
    while (activeLaunchFunnelsByOp.size > MAX_ACTIVE_LAUNCH_FUNNELS) {
      const oldest = activeLaunchFunnelsByOp.values().next().value
      if (!oldest) break
      invalidateLaunchFunnel(oldest)
    }
  }

  const lookupLaunchFunnel = (ids: { launchId?: string; operationId?: string; pid?: number }) => {
    if (ids.launchId) {
      const byLaunch = activeLaunchFunnelsByLaunchId.get(ids.launchId)
      if (byLaunch) {
        if (ids.operationId && byLaunch.operationId !== ids.operationId) {
          return undefined
        }
        return byLaunch
      }
    }
    if (ids.operationId) {
      const byOp = activeLaunchFunnelsByOp.get(ids.operationId)
      if (byOp) {
        if (ids.launchId && byOp.launchId && byOp.launchId !== ids.launchId) {
          return undefined
        }
        return byOp
      }
    }
    if (ids.pid !== undefined) {
      const byPid = activeLaunchFunnelsByPid.get(ids.pid)
      if (!byPid) return undefined
      // Never settle an entry via PID reuse if explicit launchId or operationId conflicts.
      if (ids.launchId && byPid.launchId && byPid.launchId !== ids.launchId) {
        return undefined
      }
      if (ids.operationId && byPid.operationId !== ids.operationId) {
        return undefined
      }
      return byPid
    }
    return undefined
  }

  const settleLaunchFunnel = (
    entry: ActiveLaunchFunnel | undefined,
    outcome: 'succeeded' | 'failed',
    reason?: string,
  ) => {
    if (!entry || entry.settled) return
    entry.settled = true
    cleanupLaunchFunnel(entry)
    clearInstanceFunnelFlow(entry.instancePath, entry.flowId)
    void trackFunnelStep({
      funnel: entry.funnel,
      step: 'window_ready',
      outcome,
      flowId: entry.flowId,
      source: entry.source,
      reason,
      durationMs: Date.now() - entry.startedAt,
    })
  }

  on('minecraft-window-ready', ({ pid, launchId }) => {
    const game = data.value?.find((p) => p.pid === pid)
    if (game) {
      game.ready = true
    }
    settleLaunchFunnel(lookupLaunchFunnel({ launchId, pid }), 'succeeded')
  })

  on('minecraft-exit', ({ pid, launchId, operationId, code, crashReport }) => {
    data.value = data.value?.filter((p) => p.pid !== pid)
    const entry = lookupLaunchFunnel({ launchId, operationId, pid })
    if (entry) {
      settleLaunchFunnel(
        entry,
        'failed',
        crashReport ? 'early-crash' : `early-exit-${code ?? -1}`,
      )
    }
  })

  /** Track a cancellable launch stage, allowing Java replacement to finish safely. */
  async function track<T>(
    action: RendererActionScope | undefined,
    token: string,
    operation: (signal: AbortSignal) => Promise<T>,
    name: LaunchStatus,
    state = allLaunchingStatus.value[token],
  ) {
    if (state?.aborted) throw new LaunchStageCancelled()
    const controller = new AbortController()
    assignStatus(token, name, controller, state)
    // Register cancellation before invoking an operation: it may synchronously
    // start a nested stage or trigger cancellation itself.
    try {
      const running = action
        ? action.run(() => operation(controller.signal))
        : operation(controller.signal)
      // Installation and reference migration must finish even if launch is cancelled.
      if (name === 'updating-java') return await running
      const cancelled = new Promise<T>((_resolve, reject) => {
        if (controller.signal.aborted) reject(new LaunchStageCancelled())
        else controller.signal.onabort = () => reject(new LaunchStageCancelled())
      })
      return await Promise.race([cancelled, running])
    } finally {
      controller.signal.onabort = null
      if (state?.controllers[name] === controller) delete state.controllers[name]
    }
  }

  async function generateLaunchOptions(
    instancePath: string,
    userProfile: UserProfile,
    operationId: string,
    side = 'client' as 'client' | 'server',
    overrides?: Partial<LaunchOptions>,
    dry = false,
    action?: RendererActionScope,
    state?: LaunchStatusState,
  ) {
    let selected: Pick<JavaRecord, 'path' | 'vmOptions' | 'prependCommand'> | undefined = java.value
    let aotJava: typeof selected
    if (!dry && side === 'client' && (instance.value.vanillaAot || overrides?.vanillaAot) &&
        (!aotReason.value || aotReason.value === 'busy')) {
      const minecraft = instance.value.runtime.minecraft
      const localVersion = version.value
      const runtime = await java28().catch(() => undefined)
      if (instance.value.path !== instancePath || instance.value.runtime.minecraft !== minecraft || version.value !== localVersion) {
        if (state) state.aborted = true
        throw new LaunchStageCancelled()
      }
      if (overrides?.vanillaAot === 'train') {
        if (!runtime || runtime.path !== overrides.java) throw Error('java')
        selected = runtime
      } else if (runtime) aotJava = runtime
      else notices[instancePath] = 'invalid'
    }
    const ver = overrides?.version ?? (side === 'client' ? version.value : serverVersion.value)
    const token = getLaunchToken(userProfile, instancePath)

    return await generateLaunchOptionsWithGlobal(
      { ...instance.value, path: instancePath },
      userProfile,
      ver,
      {
        token,
        operationId,
        side,
        overrides,
        dry,
        javaPath: selected?.path,
        aotJava,
        globalPrependCommand: globalPrependCommand.value,
        globalVmOptions: globalVmOptions.value,
        globalJavaVmOptions: selected?.vmOptions,
        globalJavaPrependCommand: selected?.prependCommand,
        globalEnv: globalEnv.value,
        globalMcOptions: globalMcOptions.value,
        globalAssignMemory: globalAssignMemory.value,
        globalMinMemory: globalMinMemory.value,
        globalMaxMemory: globalMaxMemory.value,
        globalHideLauncher: globalHideLauncher.value,
        globalShowLog: globalShowLog.value,
        globalFastLaunch: globalFastLaunch.value,
        globalDisableAuthlibInjector: globalDisableAuthlibInjector.value,
        globalDisableElyByAuthlib: globalDisableElyByAuthlib.value,
        globalPreExecuteCommand: globalPreExecuteCommand.value,
        globalResolution: globalResolution.value,
        modCount: mods.value.length,
        getOrInstallAuthlibInjector,
        track: ((token: string, operation: () => Promise<any>, name: LaunchStatus) =>
          track(action, token, operation, name, state)) as any,
      },
    )
  }

  function shouldEnableVoiceChat() {
    if (instance.value.runtime.labyMod) {
      return true
    }
    const allMods = mods.value
    return allMods.some((m) => m.modId === 'voicechat')
  }

  function getLaunchToken(userProfile: UserProfile, instancePath: string) {
    return `${userProfile.id}@${instancePath}`
    // return instancePath
  }

  /** Migrate references and remove the old runtime when replacement cleanup is safe. */
  async function finishJavaReplacement(oldPath: string, oldRuntimePath: string, newPath: string) {
    const oldComponent = getInstalledJavaRuntimePath(oldPath, oldRuntimePath)
    if (!oldComponent ||
      !isJavaExecutableWithinRuntime(oldRuntimePath, oldComponent) ||
      !isJavaExecutableWithinRuntime(oldComponent, oldRuntimePath) ||
      !getInstalledJavaRuntimePath(newPath, oldRuntimePath) ||
      isJavaExecutableWithinRuntime(newPath, oldRuntimePath)) {
      throw new Error('Cannot safely identify the Java replacement directories')
    }
    if ((await getGameProcesses()).some(({ options }) =>
      isJavaExecutableWithinRuntime(options.java, oldRuntimePath))) {
      console.warn('Postponing Java cleanup because a game is using the previous runtime')
      return false
    }

    // Persist migrated references before allowing the old runtime to be removed.
    if (await migrateJavaReferences(newPath) === false) {
      await completeJavaReplacement(newPath)
      await refreshLocalJava(true)
      return false
    }
    await flushJavaUpdate()
    if (await removeJava(oldPath, true, newPath) === false) {
      await completeJavaReplacement(newPath)
      await refreshLocalJava(true)
      return false
    }
    rememberJavaReplacement(oldRuntimePath, newPath)
    await completeJavaReplacement(newPath)
    await refreshLocalJava(true)
    return true
  }

  async function _launch(
    action: RendererActionScope,
    instancePath: string,
    user: UserProfile,
    operationId: string,
    state: LaunchStatusState,
    side: 'client' | 'server',
    overrides?: Partial<LaunchOptions>,
    explicitFunnelContext?: FunnelContext,
  ) {
    const token = getLaunchToken(user, instancePath)
    const promptGroups = new Map<string, () => void>()
    const joinPromptGroup = (runtime: string) => {
      if (!promptGroups.has(runtime)) promptGroups.set(runtime, joinJavaPromptGroup(runtime))
    }
    const existingFlow = explicitFunnelContext ?? getInstanceFunnelFlow(instancePath)
    const activeFunnel = existingFlow?.funnel ?? 'direct_play'
    const activeFlowId = existingFlow?.flowId ?? createFunnelFlowId()
    const activeSource = existingFlow?.source ?? (instance.value.upstream?.type ?? 'direct')
    const launchStartedAt = Date.now()
    if (side === 'client') {
      void trackRendererTelemetryEvent('launch-attempt', {
        side,
        edition: instance.value.edition,
        funnel: activeFunnel,
        flowId: activeFlowId,
        operationId,
      })
      void trackFunnelStep({
        funnel: activeFunnel,
        step: 'launch_start',
        outcome: 'started',
        flowId: activeFlowId,
        source: activeSource,
        minecraft: instance.value.runtime.minecraft,
        edition: instance.value.edition,
      })
    }
    // Bedrock instances are launched through the Microsoft Store UWP package
    // (Windows only). They have no JVM, version or asset pipeline, so bypass
    // the Java launch flow entirely.
    if (isBedrockInstance(instance.value)) {
      try {
        error.value = undefined
        assignStatus(token, 'spawning-process', undefined, state)
        await action.run(() => launchBedrock())
        if (side === 'client') {
          clearInstanceFunnelFlow(instancePath, activeFlowId)
          void trackFunnelStep({
            funnel: activeFunnel,
            step: 'launch_start',
            outcome: 'succeeded',
            flowId: activeFlowId,
            source: activeSource,
            edition: 'bedrock',
            durationMs: Date.now() - launchStartedAt,
          })
        }
      } catch (e) {
        if (state.aborted) {
          action.cancel('user-abort')
          if (side === 'client') {
            void trackRendererTelemetryEvent('launch-cancelled', {
              stage: state.status || 'spawning-process',
              edition: 'bedrock',
              funnel: activeFunnel,
              flowId: activeFlowId,
              operationId,
            }, {
              durationMs: Date.now() - launchStartedAt,
            })
            void trackFunnelStep({
              funnel: activeFunnel,
              step: 'launch_start',
              outcome: 'cancelled',
              flowId: activeFlowId,
              source: activeSource,
              edition: 'bedrock',
              reason: state.status || 'spawning-process',
              durationMs: Date.now() - launchStartedAt,
            })
          }
          return
        }
        if (side === 'client') {
          const reason = classifyRendererErrorReason(e)
          void trackFunnelStep({
            funnel: activeFunnel,
            step: 'launch_start',
            outcome: 'failed',
            flowId: activeFlowId,
            source: activeSource,
            edition: 'bedrock',
            reason,
            durationMs: Date.now() - launchStartedAt,
          })
        }
        if (!(e instanceof LaunchStageCancelled) && !state.aborted && !isRuntimeServiceError(e))
          console.error(e)
        if (allLaunchingStatus.value[token] === state) error.value = e as any
        throw e
      } finally {
        assignStatus(token, '', undefined, state)
      }
      return { operationId }
    }
    try {
      error.value = undefined
      const javaGeneration = javaUpdateGeneration()
      const options = await generateLaunchOptions(
        instancePath,
        user,
        operationId,
        side,
        overrides,
        false,
        action,
        state,
      )
      const javaRoot = `${(await getGameDataDirectory()).replace(/[\\/]+$/, '')}/jre`
      const runtimeKey = (javaPath: string) => {
        const path = getInstalledJavaRuntimePath(javaPath, `${javaRoot}/runtime`) ?? javaPath
        return /^[a-z]:/i.test(path) || path.includes('\\') ? path.replace(/\\/g, '/').toLowerCase() : path
      }
      // Join before asynchronous state checks so slower concurrent launches share the decision.
      joinPromptGroup(runtimeKey(options.java))

      if (!state.aborted) {
        const javaState = await track(
          action,
          token,
          () => getJavaState(),
          'checking-java-update',
          state,
        )
        // Resume replacements journaled by an earlier interrupted launch.
        for (const pending of javaState.all) {
          if (!pending.isInternal || !pending.valid || !pending.replacesJava || !pending.replacementRuntime) continue
          const selected = runtimeKey(options.java) === runtimeKey(pending.replacesJava) ||
            runtimeKey(options.java) === runtimeKey(pending.path)
          const recovery = withJavaUpdateLock(runtimeKey(pending.replacesJava), async () => {
            if (state.aborted) return
            const current = await getJavaState()
            const replacement = current.all.find((record) => record.path === pending.path)
            if (replacement?.isInternal && replacement.valid && replacement.replacesJava && replacement.replacementRuntime) {
              await finishJavaReplacement(replacement.replacesJava, replacement.replacementRuntime, replacement.path)
            }
          })
          if (selected) await recovery
          else void recovery.catch(error => console.warn('Unable to complete an unrelated Java replacement', error))
        }
        options.java = resolveJavaReplacement(
          options.java,
          javaState.all.some((record) => record.path === options.java && record.valid)
            ? javaGeneration
            : 0,
        )
        const javaRecord = javaState.all.find((record) => record.path === options.java)
        if (javaRecord?.isInternal) {
          const promptRuntime = runtimeKey(javaRecord.path)
          joinPromptGroup(promptRuntime)
          let update
          try {
            update = await track(
              action,
              token,
              () =>
                findJavaRuntimeUpdate(
                  javaRecord,
                  javaVendors.map((vendor) => vendor.uid),
                  getJavaRuntimes,
                ),
              'checking-java-update',
              state,
            )
          } catch (e) {
            if (state.aborted) throw e
            console.warn('Unable to check for Java runtime updates', e)
          }

          if (update) {
            const oldRuntimePath = getInstalledJavaRuntimePath(
              javaRecord.path,
              update.runtimePath,
            )
            if (!oldRuntimePath)
              throw new Error('Cannot identify the installed Java runtime directory')
            const runtimeInUse = async () =>
              (await getGameProcesses()).some(
                ({ options }) =>
                  isJavaExecutableWithinRuntime(options.java, oldRuntimePath),
              )
            let shouldUpdate = false
            if (await runtimeInUse()) {
              console.warn('Skipping Java update because a game is using the runtime')
            } else {
              shouldUpdate = await track(
                action,
                token,
                (signal) =>
                  withJavaPromptLock(
                    promptRuntime,
                    JSON.stringify([update.vendor, update.version, update.runtimeUrl, update.displayVersion]),
                    signal,
                    (promptSignal) =>
                      promptJavaUpdate(
                        showJavaUpdatePrompt,
                        hideJavaUpdatePrompt,
                        javaRecord.version,
                        update.displayVersion,
                        promptSignal,
                      ),
                  ),
                'confirming-java-update',
                state,
              )
            }
            if (shouldUpdate) {
              await withJavaUpdateLock(runtimeKey(javaRecord.path), async () => {
                if (state.aborted) return
                const replacement = resolveJavaReplacement(options.java, javaGeneration)
                if (replacement !== options.java) {
                  options.java = replacement
                  return
                }
                if (await runtimeInUse()) {
                  console.warn('Skipping Java update because a game started using the runtime')
                  return
                }
                await track(
                  action,
                  token,
                  async () => {
                    const installedJava = await installJava({
                      type: 'java',
                      vendor: update.vendor,
                      version: update.version,
                      majorVersion: update.majorVersion,
                      runtimeUrl: update.runtimeUrl,
                      replaceJava: javaRecord.path,
                      replaceRuntime: oldRuntimePath,
                    })
                    if (await finishJavaReplacement(javaRecord.path, oldRuntimePath, installedJava.path)) {
                      options.java = installedJava.path
                    }
                  },
                  'updating-java',
                  state,
                )
              })
            }
          }
        }
      }
      const emitLaunchCancelled = (stage: string) => {
        action.cancel('user-abort')
        if (side === 'client') {
          void trackRendererTelemetryEvent('launch-cancelled', {
            stage,
            edition: instance.value.edition,
            funnel: activeFunnel,
            flowId: activeFlowId,
            operationId,
          }, {
            durationMs: Date.now() - launchStartedAt,
          })
          void trackFunnelStep({
            funnel: activeFunnel,
            step: 'launch_start',
            outcome: 'cancelled',
            flowId: activeFlowId,
            source: activeSource,
            reason: stage,
            durationMs: Date.now() - launchStartedAt,
          })
        }
      }
      if (state.aborted) {
        emitLaunchCancelled(state.status || 'checking-java-update')
        return
      }

      // Always refresh the access token before launching so the game uses
      // a fresh one. The Singleton lock on refreshUser dedupes with the
      // startup refresh, and refreshUser is a no-op when the token isn't
      // close to expiry. Only ping Mojang's joinServer to validate when
      // the slow asset check is also enabled — fast launch keeps fast.
      if (user.id && side === 'client') {
        try {
          await track(
            action,
            token,
            () =>
              refreshUser(user.id, { validate: !options.skipAssetsCheck }).then(
                (profile: UserProfile) => {
                  user = profile
                },
              ),
            'refreshing-user',
            state,
          )
        } catch (e) {
          if (!(e instanceof LaunchStageCancelled) && !state.aborted) {
            void trackRendererTelemetryEvent('launch-stage-failed', {
              stage: 'refreshing-user',
              reason: classifyRendererErrorReason(e),
              nonFatal: true,
              edition: instance.value.edition,
              funnel: activeFunnel,
              flowId: activeFlowId,
              operationId,
            })
            if (!isRuntimeServiceError(e)) console.error(e)
          }
        }
      }

      if (shouldEnableVoiceChat() && side === 'client') {
        try {
          await track(
            action,
            token,
            () => windowController.queryAudioPermission(),
            'checking-permission',
            state,
          )
        } catch (e) {
          if (!(e instanceof LaunchStageCancelled) && !state.aborted) {
            void trackRendererTelemetryEvent('launch-stage-failed', {
              stage: 'checking-permission',
              reason: classifyRendererErrorReason(e),
              nonFatal: true,
              edition: instance.value.edition,
              funnel: activeFunnel,
              flowId: activeFlowId,
              operationId,
            })
            if (!isRuntimeServiceError(e)) console.error(e)
          }
        }
      }

      assignStatus(token, 'spawning-process', undefined, state)
      console.log('spawning process')

      if (state?.aborted) {
        emitLaunchCancelled('spawning-process')
        return
      }
      // Register the active launch funnel BEFORE spawning so fast minecraft-window-ready
      // or minecraft-exit events arriving before launch() / getGameProcess() resolves are captured.
      let registeredLaunchFunnel: ActiveLaunchFunnel | undefined
      if (side === 'client' && isFunnelTelemetryEnabled()) {
        pruneActiveLaunchFunnels()
        registeredLaunchFunnel = {
          operationId,
          funnel: activeFunnel,
          flowId: activeFlowId,
          source: activeSource,
          instancePath,
          startedAt: Date.now(),
          settled: false,
        }
        activeLaunchFunnelsByOp.set(operationId, registeredLaunchFunnel)
      }

      let launchId: string | undefined
      const captureLaunch = (event: { launchId: string; pid?: number; operationId?: string }) => {
        if (event.operationId === operationId) {
          launchId = event.launchId
          if (
            registeredLaunchFunnel &&
            !registeredLaunchFunnel.settled &&
            isFunnelTelemetryEnabled()
          ) {
            registeredLaunchFunnel.launchId = event.launchId
            activeLaunchFunnelsByLaunchId.set(event.launchId, registeredLaunchFunnel)
            if (typeof event.pid === 'number') {
              registeredLaunchFunnel.pid = event.pid
              activeLaunchFunnelsByPid.set(event.pid, registeredLaunchFunnel)
            }
          }
        }
      }
      on('minecraft-start', captureLaunch)
      let pid: number | undefined
      try {
        pid = await (async () => {
          while (!state.aborted) {
            const key = runtimeKey(options.java)
            const result = await withJavaUpdateLock(key, async () => {
              if (state.aborted) return { pid: undefined, retry: false }
              options.java = resolveJavaReplacement(options.java, javaGeneration)
              if (runtimeKey(options.java) !== key) return { pid: undefined, retry: true }
              return { pid: await action.run(() => launch(options)), retry: false }
            })
            if (!result.retry) return result.pid
          }
        })()
      } catch (spawnErr) {
        if (registeredLaunchFunnel && !registeredLaunchFunnel.settled) {
          invalidateLaunchFunnel(registeredLaunchFunnel)
        }
        throw spawnErr
      } finally {
        removeListener('minecraft-start', captureLaunch)
      }
      if (pid) {
        if (
          registeredLaunchFunnel &&
          !registeredLaunchFunnel.settled &&
          isFunnelTelemetryEnabled() &&
          registeredLaunchFunnel.pid === undefined
        ) {
          registeredLaunchFunnel.pid = pid
          activeLaunchFunnelsByPid.set(pid, registeredLaunchFunnel)
        }
        if (state.aborted) {
          if (registeredLaunchFunnel && !registeredLaunchFunnel.settled) {
            registeredLaunchFunnel.settled = true
            cleanupLaunchFunnel(registeredLaunchFunnel)
          }
          action.cancel('user-abort')
          await action.run(() => kill(pid))
          if (side === 'client') {
            void trackRendererTelemetryEvent('launch-cancelled', {
              stage: 'spawning-process',
              edition: instance.value.edition,
              funnel: activeFunnel,
              flowId: activeFlowId,
              operationId,
            }, {
              durationMs: Date.now() - launchStartedAt,
            })
            void trackFunnelStep({
              funnel: activeFunnel,
              step: 'launch_start',
              outcome: 'cancelled',
              flowId: activeFlowId,
              source: activeSource,
              reason: 'spawning-process',
              durationMs: Date.now() - launchStartedAt,
            })
          }
          return { operationId }
        }
        launchId = await resolveLaunchId(pid, launchId, (pid) =>
          action.run(() => getGameProcess(pid)),
        )
        if (
          launchId &&
          registeredLaunchFunnel &&
          !registeredLaunchFunnel.settled &&
          isFunnelTelemetryEnabled() &&
          !registeredLaunchFunnel.launchId
        ) {
          registeredLaunchFunnel.launchId = launchId
          activeLaunchFunnelsByLaunchId.set(launchId, registeredLaunchFunnel)
        }
        if (state.aborted) {
          if (registeredLaunchFunnel && !registeredLaunchFunnel.settled) {
            registeredLaunchFunnel.settled = true
            cleanupLaunchFunnel(registeredLaunchFunnel)
          }
          action.cancel('user-abort')
          await action.run(() => kill(pid))
          if (side === 'client') {
            void trackRendererTelemetryEvent('launch-cancelled', {
              stage: 'spawning-process',
              edition: instance.value.edition,
              funnel: activeFunnel,
              flowId: activeFlowId,
              operationId,
            }, {
              durationMs: Date.now() - launchStartedAt,
            })
            void trackFunnelStep({
              funnel: activeFunnel,
              step: 'launch_start',
              outcome: 'cancelled',
              flowId: activeFlowId,
              source: activeSource,
              reason: 'spawning-process',
              durationMs: Date.now() - launchStartedAt,
            })
          }
        } else {
          if (!launchId) {
            if (registeredLaunchFunnel && !registeredLaunchFunnel.settled) {
              invalidateLaunchFunnel(registeredLaunchFunnel)
            }
            throw new Error('Launch started but no launch ID was reported')
          }
          if (side === 'client') {
            void trackFunnelStep({
              funnel: activeFunnel,
              step: 'launch_start',
              outcome: 'succeeded',
              flowId: activeFlowId,
              source: activeSource,
              minecraft: instance.value.runtime.minecraft,
              edition: instance.value.edition,
              durationMs: Date.now() - launchStartedAt,
            })
          }
          mutate()
          data.value?.push({
            pid,
            launchId,
            ready: false,
            options,
            side,
          })
        }
        return { operationId, pid, launchId }
      }
      if (registeredLaunchFunnel && !registeredLaunchFunnel.settled) {
        cleanupLaunchFunnel(registeredLaunchFunnel)
      }
      if (state.aborted) {
        action.cancel('user-abort')
        if (side === 'client') {
          void trackRendererTelemetryEvent('launch-cancelled', {
            stage: state.status || 'launching',
            edition: instance.value.edition,
            funnel: activeFunnel,
            flowId: activeFlowId,
            operationId,
          }, {
            durationMs: Date.now() - launchStartedAt,
          })
          void trackFunnelStep({
            funnel: activeFunnel,
            step: 'launch_start',
            outcome: 'cancelled',
            flowId: activeFlowId,
            source: activeSource,
            reason: state.status || 'launching',
            durationMs: Date.now() - launchStartedAt,
          })
        }
      }
      return { operationId }
    } catch (e) {
      const failedStage = state.status || 'launching'
      if (state.aborted) {
        action.cancel('user-abort')
        if (side === 'client') {
          void trackRendererTelemetryEvent('launch-cancelled', {
            stage: failedStage,
            edition: instance.value.edition,
            funnel: activeFunnel,
            flowId: activeFlowId,
            operationId,
          }, {
            durationMs: Date.now() - launchStartedAt,
          })
          void trackFunnelStep({
            funnel: activeFunnel,
            step: 'launch_start',
            outcome: 'cancelled',
            flowId: activeFlowId,
            source: activeSource,
            reason: failedStage,
            durationMs: Date.now() - launchStartedAt,
          })
        }
        return
      }
      if (side === 'client') {
        const reason = classifyRendererErrorReason(e)
        void trackRendererTelemetryEvent('launch-stage-failed', {
          stage: failedStage,
          reason,
          edition: instance.value.edition,
          funnel: activeFunnel,
          flowId: activeFlowId,
          operationId,
        }, {
          durationMs: Date.now() - launchStartedAt,
        })
        void trackFunnelStep({
          funnel: activeFunnel,
          step: 'launch_start',
          outcome: 'failed',
          flowId: activeFlowId,
          source: activeSource,
          minecraft: instance.value.runtime.minecraft,
          edition: instance.value.edition,
          reason: `${failedStage}:${reason}`,
          durationMs: Date.now() - launchStartedAt,
        })
      }
      if (!(e instanceof LaunchStageCancelled) && !state.aborted && !isRuntimeServiceError(e))
        console.error(e)
      if (allLaunchingStatus.value[token] === state) error.value = e as any
      throw e
    } finally {
      for (const leave of promptGroups.values()) leave()
      assignStatus(token, '', undefined, state)
    }
  }

  async function launchWithTracking(
    side = 'client' as 'client' | 'server',
    overrides?: Partial<LaunchOptions>,
    parentAction?: RendererActionScope,
    funnelContext?: FunnelContext,
  ) {
    const trainingPath = overrides?.vanillaAot === 'train' ? instance.value.path : undefined
    return runRendererAction(
      parentAction,
      'user_action.minecraft.launch',
      async (action) => {
        const operationId =
          action.context?.traceparent.split('-')[1] ??
          crypto.getRandomValues(new Uint32Array(1))[0].toString(16)
        const instancePath = instance.value.path
        if (trainingPath && (instancePath !== trainingPath || phases[trainingPath] !== 'checking')) return
        const user = userProfile.value
        const token = getLaunchToken(user, instancePath)
        const state = beginLaunch(token)
        try {
          return await track(
            action,
            token,
            () => _launch(action, instancePath, user, operationId, state, side, overrides, funnelContext),
            'launching',
            state,
          )
        } catch (e) {
          // Consume intentional cancellation inside the renderer action. Some
          // UI callers fire-and-forget; rejection would become a global error.
          if (state.aborted) {
            action.cancel('user-abort')
            return
          }
          throw e
        }
      },
      {
        'game.side': side,
        'instance.edition': instance.value.edition,
      },
    )
  }

  async function launchAs(
    user: UserProfile,
    side = 'client' as 'client' | 'server',
    overrides?: Partial<LaunchOptions>,
    parentAction?: RendererActionScope,
    funnelContext?: FunnelContext,
  ) {
    return runRendererAction(
      parentAction,
      'user_action.minecraft.launch',
      async (action) => {
        const operationId =
          action.context?.traceparent.split('-')[1] ??
          crypto.getRandomValues(new Uint32Array(1))[0].toString(16)
        const instancePath = instance.value.path
        const token = getLaunchToken(user, instancePath)
        const state = beginLaunch(token)
        try {
          return await track(
            action,
            token,
            () => _launch(action, instancePath, user, operationId, state, side, overrides, funnelContext),
            'launching',
            state,
          )
        } catch (e) {
          // Consume intentional cancellation inside the renderer action. Some
          // UI callers fire-and-forget; rejection would become a global error.
          if (state.aborted) {
            action.cancel('user-abort')
            return
          }
          throw e
        }
      },
      {
        'game.side': side,
        'instance.edition': instance.value.edition,
      },
    )
  }

  async function killGame(side: 'client' | 'server' = 'client', force?: boolean) {
    if (data.value) {
      for (const p of data.value) {
        if (p.side === side) {
          await kill(p.pid, force)
        }
      }
    }
  }

  function abort() {
    const token = launchToken.value
    const state = allLaunchingStatus.value[token]
    if (!state) return
    state.aborted = true
    assignStatus(token, '', undefined, state)
    for (const controller of Object.values(state.controllers)) controller.abort()
  }

  return {
    aotReason, aotNotice, aotPhase, setAot, aotPrompt, requestAotTraining, requestAotStop, confirmAot,
    dismissAot: () => { delete notices[instance.value.path] },
    launch: launchWithTracking,
    launchAs,
    kill: killGame,
    killPid: (pid: number) => kill(pid),
    gameProcesses,
    windowReady,
    error,
    serverCount,
    count,
    launching,
    launchingStatus,
    generateLaunchOptions,
    abort,
    skipAuthLib: () => {
      const token = launchToken.value
      const controllers = allLaunchingStatus.value[token]?.controllers
      controllers?.['preparing-authlib']?.abort()
    },
    skipRefresh: () => {
      const token = launchToken.value
      const controllers = allLaunchingStatus.value[token]?.controllers
      controllers?.['refreshing-user']?.abort()
    },
    skipPermission: () => {
      const token = launchToken.value
      const controllers = allLaunchingStatus.value[token]?.controllers
      controllers?.['checking-permission']?.abort()
    },
  }
}
