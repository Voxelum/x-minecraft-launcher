import { injection } from '@/util/inject'
import { findInstanceForModpack, InstanceData } from '@xmcl/instance'
import { MarketType, ModpackMissingFile, ModpackServiceKey, VersionServiceKey } from '@xmcl/runtime-api'
import { DialogKey, useDialog } from './dialog'
import { kInstanceVersionInstall } from './instanceVersionInstall'
import { kInstances } from './instances'
import { kJavaContext } from './java'
import { useService } from './service'
import { runRendererAction, withRendererAction, type RendererActionScope } from '@/rendererAction'
import {
  bindInstanceFunnelFlow,
  classifyRendererErrorReason,
  createFunnelContext,
  trackFunnelStep,
  type CriticalFunnelName,
  type FunnelContext,
} from '@/funnelTelemetry'
import { getErrorMessage } from '@/util/error'
import { useNotifier } from './notifier'

export type InstallModpackOptions =
  | {
      market: MarketType.CurseForge
      modId: number
      fileId: number
      icon?: string
    }
  | {
      market: MarketType.Modrinth
      projectId: string
      versionId: string
      icon?: string
    }

/**
 * Payload for the "update existing instance or create a new one" dialog shown
 * when the modpack being installed already has a corresponding instance.
 */
export interface ModpackUpdateDialogPayload {
  /**
   * The downloaded modpack file path.
   */
  modpackFile: string
  icon?: string
  upstream: InstanceData['upstream']
  /**
   * The path of the existing instance that matches this modpack.
   */
  instancePath: string
  /**
   * The display name of the existing instance (for the prompt text).
   */
  instanceName: string
  /**
   * Correlation context from the initiating modpack install funnel.
   */
  funnelContext?: FunnelContext
}

export const ModpackUpdateDialogKey: DialogKey<ModpackUpdateDialogPayload> =
  'modpack-update-or-create'

/**
 * Payload for the dialog that lists CurseForge files the author does not allow to be downloaded
 * by launchers. The user has to download them from the browser and place them into the instance.
 */
export interface ModpackMissingFilesDialogPayload {
  /**
   * The instance that was just created or updated from the modpack.
   */
  instancePath: string
  /**
   * The files that the user must add manually.
   */
  files: ModpackMissingFile[]
}

export const ModpackMissingFilesDialogKey: DialogKey<ModpackMissingFilesDialogPayload> =
  'modpack-missing-files'

function toUpstream(f: InstallModpackOptions): InstanceData['upstream'] {
  if (f.market === MarketType.CurseForge) {
    return {
      type: 'curseforge-modpack',
      modId: f.modId,
      fileId: f.fileId,
    }
  }
  return {
    type: 'modrinth-modpack',
    projectId: f.projectId,
    versionId: f.versionId,
  }
}

function getRetainedInstance(error: unknown, seen = new Set<object>()): string | undefined {
  if (!error || typeof error !== 'object' || seen.has(error)) return
  seen.add(error)
  if ('installInstance' in error) {
    const details = error.installInstance
    if (details && typeof details === 'object' && 'instancePath' in details &&
        typeof details.instancePath === 'string' && details.instancePath) return details.instancePath
  }
  if (Array.isArray(error)) {
    for (const entry of error) {
      const path = getRetainedInstance(entry, seen)
      if (path) return path
    }
  } else {
    const errorsPath = 'errors' in error ? getRetainedInstance(error.errors, seen) : undefined
    return errorsPath || ('cause' in error ? getRetainedInstance(error.cause, seen) : undefined)
  }
}

function resolveModpackFunnel(upstream: InstanceData['upstream'] | undefined): {
  funnel: CriticalFunnelName
  source: string
} {
  if (upstream?.type === 'curseforge-modpack') {
    return { funnel: 'market_modpack', source: 'curseforge' }
  }
  if (upstream?.type === 'modrinth-modpack') {
    return { funnel: 'market_modpack', source: 'modrinth' }
  }
  if (upstream?.type === 'ftb-modpack') {
    return { funnel: 'market_modpack', source: 'ftb' }
  }
  return { funnel: 'local_modpack', source: upstream?.type ?? 'local' }
}

/**
 * Shared logic to finish installing a downloaded modpack file, either into a
 * new instance (when `instancePath` is omitted) or into an existing instance
 * (update). It selects the resulting instance and kicks off the version
 * install.
 */
export function useModpackFinishInstall() {
  const { notify } = useNotifier()
  const { t } = useI18n()
  const { selectedInstance } = injection(kInstances)
  const { importModpack } = useService(ModpackServiceKey)
  const { resolveLocalVersion } = useService(VersionServiceKey)
  const { getInstanceLock, getInstallInstruction, handleInstallInstruction } =
    injection(kInstanceVersionInstall)
  const { all } = injection(kJavaContext)
  const { currentRoute, push } = useRouter()
  const { show: showMissingFilesDialog } = useDialog(ModpackMissingFilesDialogKey)

  return async function finishModpackInstall(
    modpackFile: string,
    icon: string | undefined,
    upstream: InstanceData['upstream'],
    instancePath?: string,
    parentAction?: RendererActionScope,
    funnelContext?: FunnelContext,
  ) {
    const resolvedFunnel = funnelContext ?? createFunnelContext(
      resolveModpackFunnel(upstream).funnel,
      resolveModpackFunnel(upstream).source,
    )
    const activeFlowId = resolvedFunnel.flowId
    const isUpdate = Boolean(instancePath)

    return runRendererAction(
      parentAction,
      'user_action.modpack.install',
      async (action) => {
        const importStartedAt = Date.now()
        void trackFunnelStep({
          funnel: resolvedFunnel.funnel,
          step: 'import_modpack',
          outcome: 'started',
          flowId: activeFlowId,
          source: resolvedFunnel.source,
          extra: { isUpdate },
        })
        let resultPath = ''
        let version: string | undefined
        let runtime: Parameters<typeof getInstallInstruction>[1]
        let missingFiles: ModpackMissingFile[] = []
        try {
          const imported = await action.run(() =>
            importModpack(modpackFile, icon, upstream, instancePath),
          )
          resultPath = imported.instancePath
          version = imported.version
          runtime = imported.runtime
          missingFiles = imported.missingFiles ?? []
          bindInstanceFunnelFlow(
            resultPath,
            resolvedFunnel.funnel,
            activeFlowId,
            resolvedFunnel.source,
          )
          void trackFunnelStep({
            funnel: resolvedFunnel.funnel,
            step: 'import_modpack',
            outcome: 'succeeded',
            flowId: activeFlowId,
            source: resolvedFunnel.source,
            minecraft: runtime.minecraft,
            durationMs: Date.now() - importStartedAt,
            extra: { isUpdate },
          })
        } catch (error) {
          const retainedPath = instancePath || getRetainedInstance(error)
          if (retainedPath) {
            bindInstanceFunnelFlow(
              retainedPath,
              resolvedFunnel.funnel,
              activeFlowId,
              resolvedFunnel.source,
            )
            selectedInstance.value = retainedPath
            if (currentRoute.value.path !== '/') {
              await push('/').catch(console.error)
            }
          }
          const reason = classifyRendererErrorReason(error)
          void trackFunnelStep({
            funnel: resolvedFunnel.funnel,
            step: 'import_modpack',
            outcome: reason === 'cancelled' ? 'cancelled' : 'failed',
            flowId: activeFlowId,
            source: resolvedFunnel.source,
            reason,
            durationMs: Date.now() - importStartedAt,
            extra: { isUpdate, retainedInstance: Boolean(retainedPath) },
          })
          notify({ level: 'error', title: t('installInstance.name'), body: getErrorMessage(error) })
          throw error
        }

        if (missingFiles.length > 0) {
          showMissingFilesDialog({ instancePath: resultPath, files: missingFiles })
        }

        const versionStartedAt = Date.now()
        void trackFunnelStep({
          funnel: resolvedFunnel.funnel,
          step: 'install_version',
          outcome: 'started',
          flowId: activeFlowId,
          source: resolvedFunnel.source,
          minecraft: runtime.minecraft,
        })
        try {
          selectedInstance.value = resultPath
          if (currentRoute.value.path !== '/') {
            await push('/')
          }

          const lock = getInstanceLock(resultPath)
          let versionResult: { outcome: string; reason?: string } | undefined
          await lock.runExclusive(async () => {
            const resolved = version
              ? await action.run(() => resolveLocalVersion(version))
              : undefined
            const instruction = await getInstallInstruction(
              resultPath,
              runtime,
              '',
              resolved,
              all.value,
              undefined,
              action,
            )
            versionResult = await handleInstallInstruction(instruction, action)
          })
          const stepOutcome =
            versionResult?.outcome === 'cancelled'
              ? 'cancelled'
              : versionResult?.outcome === 'failed'
                ? 'failed'
                : versionResult?.outcome === 'skipped'
                  ? 'skipped'
                  : 'succeeded'
          void trackFunnelStep({
            funnel: resolvedFunnel.funnel,
            step: 'install_version',
            outcome: stepOutcome,
            flowId: activeFlowId,
            source: resolvedFunnel.source,
            minecraft: runtime.minecraft,
            reason: versionResult?.reason,
            durationMs: Date.now() - versionStartedAt,
          })
        } catch (error) {
          const reason = classifyRendererErrorReason(error)
          void trackFunnelStep({
            funnel: resolvedFunnel.funnel,
            step: 'install_version',
            outcome: reason === 'cancelled' ? 'cancelled' : 'failed',
            flowId: activeFlowId,
            source: resolvedFunnel.source,
            minecraft: runtime.minecraft,
            reason,
            durationMs: Date.now() - versionStartedAt,
          })
          notify({ level: 'error', title: t('installInstance.name'), body: getErrorMessage(error) })
          throw error
        }
      },
      {
        'modpack.operation': instancePath ? 'update' : 'install',
        'modpack.source': resolvedFunnel.source,
      },
    )
  }
}

export function useModpackInstaller() {
  const { instances } = injection(kInstances)
  const { installModapckFromMarket } = useService(ModpackServiceKey)
  const { show: showUpdateDialog } = useDialog(ModpackUpdateDialogKey)
  const finishModpackInstall = useModpackFinishInstall()

  const installModpack = async (f: InstallModpackOptions): Promise<'installed' | 'prompted'> => {
    const marketSource = f.market === MarketType.CurseForge ? 'curseforge' : 'modrinth'
    const funnelCtx = createFunnelContext('market_modpack', marketSource)
    const downloadStartedAt = Date.now()
    void trackFunnelStep({
      funnel: funnelCtx.funnel,
      step: 'download_archive',
      outcome: 'started',
      flowId: funnelCtx.flowId,
      source: funnelCtx.source,
    })

    return withRendererAction(
      'user_action.modpack.install',
      async (action): Promise<'installed' | 'prompted'> => {
        let modpackFile: string
        try {
          const [downloaded] = await action.run(() =>
            installModapckFromMarket(
              f.market === MarketType.CurseForge
                ? {
                    market: MarketType.CurseForge,
                    file: { fileId: f.fileId, icon: f.icon },
                  }
                : {
                    market: MarketType.Modrinth,
                    version: { versionId: f.versionId, icon: f.icon },
                  },
            ),
          )
          modpackFile = downloaded
          void trackFunnelStep({
            funnel: funnelCtx.funnel,
            step: 'download_archive',
            outcome: 'succeeded',
            flowId: funnelCtx.flowId,
            source: funnelCtx.source,
            durationMs: Date.now() - downloadStartedAt,
          })
        } catch (error) {
          const reason = classifyRendererErrorReason(error)
          void trackFunnelStep({
            funnel: funnelCtx.funnel,
            step: 'download_archive',
            outcome: reason === 'cancelled' ? 'cancelled' : 'failed',
            flowId: funnelCtx.flowId,
            source: funnelCtx.source,
            reason,
            durationMs: Date.now() - downloadStartedAt,
          })
          throw error
        }

        const icon = f.icon
        const upstream = toUpstream(f)

        // If an instance for this modpack already exists, ask the user whether to
        // update it or create a new one instead of silently creating a duplicate.
        const existing = findInstanceForModpack(instances.value, { upstream })
        if (existing) {
          void trackFunnelStep({
            funnel: funnelCtx.funnel,
            step: 'existing_instance_prompt',
            outcome: 'blocked',
            flowId: funnelCtx.flowId,
            source: funnelCtx.source,
            reason: 'duplicate-instance',
          })
          showUpdateDialog({
            modpackFile,
            icon,
            upstream,
            instancePath: existing.path,
            instanceName: existing.name,
            funnelContext: funnelCtx,
          })
          return 'prompted'
        }

        await finishModpackInstall(modpackFile, icon, upstream, undefined, action, funnelCtx)
        return 'installed'
      },
      {
        'modpack.market': f.market,
        'modpack.operation': 'install',
      },
    )
  }
  return installModpack
}
