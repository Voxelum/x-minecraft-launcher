import { injection } from '@/util/inject'
import { findInstanceForModpack, InstanceData } from '@xmcl/instance'
import { MarketType, ModpackServiceKey, VersionServiceKey } from '@xmcl/runtime-api'
import { DialogKey, useDialog } from './dialog'
import { kInstanceVersionInstall } from './instanceVersionInstall'
import { kInstances } from './instances'
import { kJavaContext } from './java'
import { useService } from './service'
import { runRendererAction, withRendererAction, type RendererActionScope } from '@/rendererAction'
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
}

export const ModpackUpdateDialogKey: DialogKey<ModpackUpdateDialogPayload> =
  'modpack-update-or-create'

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

  return async function finishModpackInstall(
    modpackFile: string,
    icon: string | undefined,
    upstream: InstanceData['upstream'],
    instancePath?: string,
    parentAction?: RendererActionScope,
  ) {
    return runRendererAction(
      parentAction,
      'user_action.modpack.install',
      async (action) => {
        try {
          const {
            instancePath: resultPath,
            version,
            runtime,
          } = await action.run(() => importModpack(modpackFile, icon, upstream, instancePath))

          selectedInstance.value = resultPath
          if (currentRoute.value.path !== '/') {
            await push('/')
          }

          const lock = getInstanceLock(resultPath)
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
            await handleInstallInstruction(instruction, action)
          })
        } catch (error) {
          const retainedPath = instancePath || getRetainedInstance(error)
          if (retainedPath) {
            selectedInstance.value = retainedPath
            if (currentRoute.value.path !== '/') {
              await push('/').catch(console.error)
            }
          }
          notify({ level: 'error', title: t('installInstance.name'), body: getErrorMessage(error) })
          throw error
        }
      },
      {
        'modpack.operation': instancePath ? 'update' : 'install',
        'modpack.source': upstream?.type ?? 'local',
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
    return withRendererAction(
      'user_action.modpack.install',
      async (action): Promise<'installed' | 'prompted'> => {
        const [modpackFile] = await action.run(() =>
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
        const icon = f.icon
        const upstream = toUpstream(f)

        // If an instance for this modpack already exists, ask the user whether to
        // update it or create a new one instead of silently creating a duplicate.
        const existing = findInstanceForModpack(instances.value, { upstream })
        if (existing) {
          showUpdateDialog({
            modpackFile,
            icon,
            upstream,
            instancePath: existing.path,
            instanceName: existing.name,
          })
          return 'prompted'
        }

        await finishModpackInstall(modpackFile, icon, upstream, undefined, action)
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
