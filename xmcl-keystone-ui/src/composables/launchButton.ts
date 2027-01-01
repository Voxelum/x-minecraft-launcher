import { injection } from '@/util/inject'
import { runLaunchButtonPreflight } from './launchButtonPreflight'
import { isBedrockInstance } from '@xmcl/instance'
import { InjectionKey } from 'vue'
import { useDialog } from './dialog'
import { kInstance } from './instance'
import { kInstanceFiles } from './instanceFiles'
import { kInstanceJava } from './instanceJava'
import { kInstanceJavaDiagnose } from './instanceJavaDiagnose'
import { kInstanceLaunch } from './instanceLaunch'
import { kInstanceVersion } from './instanceVersion'
import { useInstanceLaunchMenuItems } from './instanceLaunchMenuItems'
import { kInstanceVersionInstall } from './instanceVersionInstall'
import { LaunchStatusDialogKey } from './launch'
import { kUserContext } from './user'
import { kLaunchTask } from './launchTask'
import { TaskState, BedrockServiceKey } from '@xmcl/runtime-api'
import { useService } from './service'
import { useTask } from './task'
import { withRendererAction, type RendererActionScope } from '@/rendererAction'
import { LaunchMenuItemIssue } from './instanceLaunchMenuItems'
import {
  classifyRendererErrorReason,
  createFunnelContext,
  getInstanceFunnelFlow,
  trackFunnelStep,
  trackRendererTelemetryEvent,
  type FunnelContext,
} from '@/funnelTelemetry'

export interface LaunchPreflightContext {
  instancePath: string
  isPlayAction: boolean
  funnelContext?: FunnelContext
}

function serializeLaunchIssues(flags: number): string {
  const names: string[] = []
  if (flags & LaunchMenuItemIssue.MissingVersion) names.push('missing-version')
  if (flags & LaunchMenuItemIssue.MissingJava) names.push('missing-java')
  if (flags & LaunchMenuItemIssue.BadProfile) names.push('bad-profile')
  if (flags & LaunchMenuItemIssue.CorruptedJar) names.push('corrupted-jar')
  if (flags & LaunchMenuItemIssue.CorruptedLibraries) names.push('corrupted-libraries')
  if (flags & LaunchMenuItemIssue.MissingLibraries) names.push('missing-libraries')
  if (flags & LaunchMenuItemIssue.CorruptedAssets) names.push('corrupted-assets')
  if (flags & LaunchMenuItemIssue.CorruptedAssetsIndex) names.push('corrupted-assets-index')
  if (flags & LaunchMenuItemIssue.BadForge) names.push('bad-forge')
  if (flags & LaunchMenuItemIssue.BadOptifine) names.push('bad-optifine')
  if (flags & LaunchMenuItemIssue.UnzipFileNotFound) names.push('unzip-file-not-found')
  if (flags & LaunchMenuItemIssue.PendingFiles) names.push('pending-files')
  if (flags & LaunchMenuItemIssue.UnresolvedFiles) names.push('unresolved-files')
  return names.join(',') || 'none'
}

export interface LaunchMenuItem {
  title: string
  description: string
  noDisplay?: boolean
  icon?: string
  rightIcon?: string
  color?: string
  onClick?: () => void
}

export const kLaunchButton: InjectionKey<ReturnType<typeof useLaunchButton>> =
  Symbol('LaunchButton')

export function useLaunchButton() {
  const { show: showLaunchStatusDialog } = useDialog(LaunchStatusDialogKey)

  const { path } = injection(kInstance)
  const { instance } = injection(kInstance)
  const isBedrock = computed(() => isBedrockInstance(instance.value))

  const {
    getInstallation,
    install: installBedrock,
    isRunning: isRunningBedrock,
    killGame: killBedrock,
  } = useService(BedrockServiceKey)
  const bedrockInstalled = ref(true)
  const checkingBedrock = ref(false)
  const bedrockGameRunning = ref(false)

  async function checkBedrockInstallation() {
    if (!isBedrock.value) return
    checkingBedrock.value = true
    try {
      const status = await getInstallation()
      bedrockInstalled.value = status.installed
    } catch {
      bedrockInstalled.value = false
    } finally {
      checkingBedrock.value = false
    }
  }

  async function updateBedrockRunningStatus() {
    if (!isBedrock.value) {
      bedrockGameRunning.value = false
      return
    }
    try {
      const running = await isRunningBedrock()
      if (bedrockGameRunning.value && !running) {
        windowController.show()
      }
      bedrockGameRunning.value = running
    } catch {
      bedrockGameRunning.value = false
    }
  }

  let checkInterval: any = null

  watch(
    instance,
    () => {
      checkBedrockInstallation()
      updateBedrockRunningStatus()
    },
    { immediate: true },
  )

  watch(
    isBedrock,
    (active) => {
      if (checkInterval) {
        clearInterval(checkInterval)
        checkInterval = null
      }
      if (active) {
        updateBedrockRunningStatus()
        checkInterval = setInterval(updateBedrockRunningStatus, 2000)
      } else {
        bedrockGameRunning.value = false
      }
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    if (checkInterval) {
      clearInterval(checkInterval)
    }
  })

  const {
    task: installTask,
    progress: installProgress,
    total: installTotal,
  } = useTask((t) => t.type === 'installBedrock')
  const isInstalling = computed(() => installTask.value !== undefined)
  const installPercentage = computed(() => {
    if (installTotal.value > 0) {
      return Math.round((installProgress.value / installTotal.value) * 100)
    }
    return 0
  })

  watch(isInstalling, (v) => {
    if (!v) {
      checkBedrockInstallation()
    }
  })

  const { status: javaStatus, isValidating: refreshingJava } = injection(kInstanceJava)
  const { isValidating: refreshingFiles } = injection(kInstanceFiles)
  const { userProfile } = injection(kUserContext)

  const {
    fix: fixVersionIssues,
    instruction,
    loading: loadingVersionIssues,
    isInstanceFixing,
  } = injection(kInstanceVersionInstall)
  const { issue: javaIssue } = injection(kInstanceJavaDiagnose)
  const { isValidating: isRefreshingVersion } = injection(kInstanceVersion)
  const { launch, launching, gameProcesses, count, abort } = injection(kInstanceLaunch)
  const { status, task: activeTask, cancel: cancelTask } = injection(kLaunchTask)
  const { show: showTasks } = useDialog('task')
  function cancel() {
    const task = activeTask.value
    if (!task) return
    if (path.value && 'instancePath' in task && task.instancePath === path.value) cancelTask()
    else showTasks()
  }
  const { instanceInstallStatus } = injection(kInstanceFiles)

  const fixingInstance = computed(() => isInstanceFixing(path.value))
  const { launchMenuItems, issues, fixInstanceFileIssue, loadingInstanceFiles } =
    useInstanceLaunchMenuItems()

  const noUserLaunched = computed(() => {
    return gameProcesses.value.every(
      (p) => p.options.user.selectedProfile !== userProfile.value.selectedProfile,
    )
  })
  const hasGameRunning = computed(() => count.value > 0)
  const hasTaskRunning = computed(() => status.value === TaskState.Running)

  const { t, locale } = useI18n()
  const transition = computed(() => {
    const currentPath = path.value
    return (
      currentPath !== instruction.value?.instance ||
      currentPath !== instanceInstallStatus.value?.instance ||
      currentPath !== javaStatus.value?.instance
    )
  })

  async function performClientLaunch(
    instancePath: string,
    action?: RendererActionScope,
    funnelContext?: FunnelContext,
  ) {
    const fileFix = await fixInstanceFileIssue(instancePath, action)
    if (path.value !== instancePath) {
      action?.cancel('instance-switched')
      return
    }
    const flow = funnelContext ?? getInstanceFunnelFlow(instancePath)
    if (fileFix.outcome === 'failed' || fileFix.outcome === 'cancelled') {
      if (fileFix.outcome === 'cancelled') action?.cancel('user-abort')
      else action?.fail(new Error(fileFix.reason ?? 'install-failed'))
      void trackFunnelStep({
        funnel: flow?.funnel ?? 'direct_play',
        step: 'launch_preflight',
        outcome: fileFix.outcome,
        flowId: flow?.flowId,
        source: flow?.source,
        reason: fileFix.reason ?? 'install-failed',
      })
      return
    }
    if (javaIssue.value) {
      action?.cancel(`java-${javaIssue.value}`)
      void trackRendererTelemetryEvent('launch-blocked', {
        reason: `java-${javaIssue.value}`,
        choice: 'shown',
        ...(flow ? { funnel: flow.funnel, flowId: flow.flowId } : {}),
      })
      void trackFunnelStep({
        funnel: flow?.funnel ?? 'direct_play',
        step: 'launch_preflight',
        outcome: 'blocked',
        flowId: flow?.flowId,
        source: flow?.source,
        reason: `java-${javaIssue.value}`,
      })
      showLaunchStatusDialog({
        javaIssue: javaIssue.value,
        funnelContext: flow,
        instancePath,
      })
    } else {
      await launch('client', undefined, action, flow)
      showLaunchStatusDialog()
    }
  }

  const launchButtonFacade = shallowRef<{
    text: string
    color: string
    icon?: string
    leftIcon?: string
    right?: boolean
    menu?: LaunchMenuItem[]
    actionName?: string
    onClick: (
      instancePath: string,
      action?: RendererActionScope,
      funnelContext?: FunnelContext,
    ) => void | Promise<void>
  }>({
    text: t('launch.launch'),
    color: 'primary',
    leftIcon: 'play_arrow',
    actionName: 'user_action.minecraft.launch',
    onClick: performClientLaunch,
  })

  watch(
    [
      launching,
      hasGameRunning,
      noUserLaunched,
      hasTaskRunning,
      issues,

      javaIssue,
      locale,
      isBedrock,
      bedrockInstalled,
      isInstalling,
      installPercentage,
      bedrockGameRunning,
      // Rebuild the facade when the diagnosis items themselves change (e.g. the
      // unresolved-file count drops from 3 to 1). The `issues` bitmask stays
      // the same in that case, so without this the cached `menu` text is stale.
      launchMenuItems,
    ],
    ([launching, hasGameRunning, noUserLaunched, hasTaskRunning, issues]) => {
      console.log('update launch button facade')
      if (isBedrock.value) {
        // Bedrock instances have no Java/version/file install pipeline. Always
        // present a plain launch button (or a cancel button while spawning).
        if (launching) {
          launchButtonFacade.value = {
            icon: 'close',
            text: t('launch.cancel'),
            color: 'blue',
            right: true,
            menu: [],
            onClick: () => {
              abort()
            },
          }
        } else if (isInstalling.value) {
          launchButtonFacade.value = {
            text: `${t('shared.install')} ${installPercentage.value}%`,
            color: 'primary',
            leftIcon: 'get_app',
            onClick: () => {},
          }
        } else if (bedrockGameRunning.value) {
          launchButtonFacade.value = {
            icon: 'close',
            text: t('launch.kill'),
            color: 'blue',
            right: true,
            menu: [],
            onClick: async () => {
              try {
                await killBedrock()
                await updateBedrockRunningStatus()
              } catch (e) {
                console.error(e)
              }
            },
          }
        } else if (!bedrockInstalled.value) {
          launchButtonFacade.value = {
            text: t('shared.install'),
            color: 'primary',
            leftIcon: 'get_app',
            actionName: 'user_action.instance.install',
            onClick: async (_, action) => {
              try {
                await (action ? action.run(() => installBedrock()) : installBedrock())
                await (action
                  ? action.run(() => checkBedrockInstallation())
                  : checkBedrockInstallation())
              } catch (e) {
                console.error(e)
              }
            },
          }
        } else {
          launchButtonFacade.value = {
            text: t('launch.launch'),
            color: 'primary',
            leftIcon: 'play_arrow',
            actionName: 'user_action.minecraft.launch',
            onClick: async (_, action, funnelContext) => {
              await launch('client', undefined, action, funnelContext)
            },
          }
        }
        return
      }
      if (hasTaskRunning) {
        launchButtonFacade.value = {
          icon: 'close',
          text: t('launch.cancel'),
          color: 'blue',
          onClick: cancel,
        }
      } else if (launching) {
        launchButtonFacade.value = {
          icon: 'close',
          text: t('launch.cancel'),
          color: 'blue',
          right: true,
          menu: [],
          onClick: () => {
            abort()
          },
        }
      } else if (hasGameRunning) {
        if (noUserLaunched) {
          launchButtonFacade.value = {
            text: t('launch.launch'),
            color: !javaIssue.value ? 'primary' : 'primary darken-1',
            leftIcon: 'play_arrow',
            actionName: 'user_action.minecraft.launch',
            onClick: performClientLaunch,
          }
        } else {
          launchButtonFacade.value = {
            icon: 'close',
            text: t('launch.kill'),
            color: 'blue',
            right: true,
            menu: [],
            onClick: () => {
              showLaunchStatusDialog({ isKill: true })
            },
          }
        }
      } else if (issues) {
        const currentIssues = issues
        launchButtonFacade.value = {
          icon: 'get_app',
          text: t('shared.install'),
          color: 'blue',
          menu: launchMenuItems.value.filter((i) => !i.noDisplay),
          actionName: 'user_action.instance.repair',
          onClick: async (instancePath, action) => {
            const existingFlow = getInstanceFunnelFlow(instancePath)
            const issueList = serializeLaunchIssues(currentIssues)
            const startedAt = Date.now()
            void trackRendererTelemetryEvent('launch-blocked', {
              reason: 'install-issues',
              issues: issueList,
              ...(existingFlow ? { funnel: existingFlow.funnel, flowId: existingFlow.flowId } : {}),
            })
            void trackFunnelStep({
              funnel: existingFlow?.funnel ?? 'direct_play',
              step: 'install_version',
              outcome: 'started',
              flowId: existingFlow?.flowId,
              source: existingFlow?.source ?? 'home-button',
              minecraft: instance.value.runtime.minecraft,
              extra: { issues: issueList },
            })
            const results = await Promise.allSettled([
              fixVersionIssues(instancePath, action),
              fixInstanceFileIssue(instancePath, action),
            ])
            const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined
            const resolvedOutcomes = results
              .filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof fixVersionIssues>>> => r.status === 'fulfilled')
              .map((r) => r.value)
            const failedOutcome = resolvedOutcomes.find((o) => o.outcome === 'failed')
            const cancelledOutcome = resolvedOutcomes.find((o) => o.outcome === 'cancelled')
            const needsInputOutcome = resolvedOutcomes.find((o) => o.outcome === 'needs-user-input')
            const allSkipped = resolvedOutcomes.length > 0 && resolvedOutcomes.every((o) => o.outcome === 'skipped')

            let outcome: 'succeeded' | 'failed' | 'cancelled' | 'blocked' | 'skipped' = 'succeeded'
            let reason: string | undefined
            if (rejected) {
              reason = classifyRendererErrorReason(rejected.reason)
              outcome = reason === 'cancelled' ? 'cancelled' : 'failed'
            } else if (failedOutcome) {
              outcome = 'failed'
              reason = failedOutcome.reason ?? 'install-failed'
            } else if (cancelledOutcome) {
              outcome = 'cancelled'
              reason = cancelledOutcome.reason ?? 'cancelled'
            } else if (needsInputOutcome) {
              outcome = 'blocked'
              reason = needsInputOutcome.reason ?? 'needs-user-input'
            } else if (allSkipped) {
              outcome = 'skipped'
              reason = 'not-ready'
            }
            void trackFunnelStep({
              funnel: existingFlow?.funnel ?? 'direct_play',
              step: 'install_version',
              outcome,
              flowId: existingFlow?.flowId,
              source: existingFlow?.source ?? 'home-button',
              minecraft: instance.value.runtime.minecraft,
              durationMs: Date.now() - startedAt,
              reason,
              extra: { issues: issueList },
            })
          },
        }
      } else {
        launchButtonFacade.value = {
          text: t('launch.launch'),
          color: !javaIssue.value ? 'primary' : 'primary darken-1',
          leftIcon: 'play_arrow',
          actionName: 'user_action.minecraft.launch',
          onClick: performClientLaunch,
        }
      }
    },
    {
      immediate: true,
    },
  )

  /**
   * The launch button color.
   */
  const color = computed(() => launchButtonFacade.value.color)
  const icon = computed(() => launchButtonFacade.value.icon)
  const text = computed(() => launchButtonFacade.value.text)
  const loading = computed(
    () =>
      launching.value ||
      loadingVersionIssues.value ||
      refreshingFiles.value ||
      refreshingJava.value ||
      isRefreshingVersion.value ||
      loadingInstanceFiles.value ||
      fixingInstance.value ||
      checkingBedrock.value,
  )

  const leftIcon = computed(() => launchButtonFacade.value.leftIcon)
  const menuItems = computed<LaunchMenuItem[]>(() =>
    transition.value ? [] : launchButtonFacade.value.menu || [],
  )

  const listeners = new Set<(context?: LaunchPreflightContext) => void | Promise<void>>()
  function usePreclickListener(listener: (context?: LaunchPreflightContext) => void | Promise<void>) {
    listeners.add(listener)
    onBeforeUnmount(() => {
      listeners.delete(listener)
    })
  }

  /**
   * The button click listener.
   *
   * 1. User need to login
   * 2. User need to install java
   * 3. User need to install version and files
   *
   * Preclick listeners may reject to abort the launch chain (e.g. the
   * unauthenticated-warning dialog rejects when the user picks "Cancel").
   * Such rejections are intentional and not propagated.
   */
  async function onClick() {
    // Cancellation must not run asynchronous play checks or retarget a later task.
    if (launchButtonFacade.value.onClick === cancel) return cancel()
    if ((loading.value || transition.value) && !launching.value) return
    const instancePath = path.value
    if (!instancePath) return
    const facade = launchButtonFacade.value
    // Allocate a correlated direct_play flow BEFORE preflight only for an actual play action
    // so unauthenticated / Java warnings share the exact same flowId as launch_start.
    const isPlayAction =
      facade.actionName === 'user_action.minecraft.launch' &&
      !(launching.value && !hasTaskRunning.value)
    const preflightFunnel = isPlayAction
      ? (getInstanceFunnelFlow(instancePath) ??
          createFunnelContext('direct_play', instance.value.upstream?.type ?? 'direct'))
      : undefined
    const preflightContext: LaunchPreflightContext = {
      instancePath,
      isPlayAction,
      funnelContext: preflightFunnel,
    }
    if (!await runLaunchButtonPreflight(launching.value && !hasTaskRunning.value, abort, listeners, preflightContext)) return
    if (path.value !== instancePath) return
    const activeFacade = launchButtonFacade.value
    if (activeFacade.onClick === cancel) return
    if (activeFacade.actionName) {
      await withRendererAction(
        activeFacade.actionName,
        (action) => Promise.resolve(activeFacade.onClick(instancePath, action, preflightFunnel)),
        { 'instance.edition': instance.value.edition },
      )
    } else {
      await activeFacade.onClick(instancePath, undefined, preflightFunnel)
    }
  }

  return {
    usePreclickListener,
    count,
    onClick,
    color,
    icon,
    text,
    loading,
    leftIcon,
    menuItems,
  }
}
