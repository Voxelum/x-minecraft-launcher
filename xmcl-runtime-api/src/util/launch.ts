import { supportsForgeZipIndex, type Instance } from '@xmcl/instance'
import { UserProfile } from '../entities/user.schema'
import { LaunchException, LaunchOptions } from '../services/LaunchService'
import { AUTHORITY_DEV } from './authority'

function tryParseUrl(url: string) {
  try {
    return new URL(url)
  } catch {
    return undefined
  }
}

export interface GenerateLaunchOptions {
  token: string
  operationId: string
  side?: 'client' | 'server'
  overrides?: Partial<LaunchOptions>
  dry?: boolean
  javaPath?: string
  globalPrependCommand?: string
  globalVmOptions?: string[]
  globalJavaPrependCommand?: string
  globalJavaVmOptions?: string[]
  globalEnv: Record<string, string>
  globalMcOptions: string[]
  globalAssignMemory: boolean | 'auto'
  globalMinMemory: number
  globalMaxMemory: number
  globalHideLauncher?: boolean
  globalShowLog?: boolean
  globalFastLaunch?: boolean
  globalDisableAuthlibInjector?: boolean
  globalDisableElyByAuthlib?: boolean
  globalSyncGameLanguage?: boolean
  globalPreExecuteCommand?: string
  globalResolution?: { width?: number; height?: number; fullscreen?: boolean; monitor?: string }
  modCount: number
  getOrInstallAuthlibInjector: () => Promise<string>
  track: <T, S = string>(
    token: string,
    operation: () => Promise<T>,
    name: S,
    id: string,
  ) => Promise<T>
}

export async function generateLaunchOptionsWithGlobal(
  inst: Instance,
  userProfile: UserProfile,
  version: string | undefined,
  {
    token,
    operationId,
    side = 'client',
    overrides,
    dry,
    javaPath: _javaPath,
    globalPrependCommand,
    globalVmOptions,
    globalJavaPrependCommand,
    globalJavaVmOptions,
    globalEnv,
    globalMcOptions,
    globalAssignMemory,
    globalMinMemory,
    globalMaxMemory,
    globalHideLauncher,
    globalShowLog,
    globalFastLaunch,
    globalDisableAuthlibInjector,
    globalDisableElyByAuthlib,
    globalSyncGameLanguage,
    globalPreExecuteCommand,
    globalResolution,
    modCount,
    getOrInstallAuthlibInjector,
    track,
  }: GenerateLaunchOptions,
) {
  const ver = version

  if (!ver) {
    throw new LaunchException({ type: 'launchNoVersionInstalled' })
  }

  const javaPath = overrides?.java ?? _javaPath
  if (!javaPath) {
    throw new LaunchException({ type: 'launchNoProperJava', javaPath: '' })
  }

  let yggdrasilAgent: LaunchOptions['yggdrasilAgent']

  const authority = tryParseUrl(userProfile.authority)

  const disableAuthlibInjector = inst.disableAuthlibInjector ?? globalDisableAuthlibInjector
  if (
    !disableAuthlibInjector &&
    authority &&
    (authority.protocol === 'http:' ||
      authority?.protocol === 'https:' ||
      userProfile.authority === AUTHORITY_DEV) &&
    !dry
  ) {
    try {
      yggdrasilAgent = {
        jar: await track(token, getOrInstallAuthlibInjector, 'preparing-authlib', operationId),
        server: userProfile.authority,
      }
    } catch {
      // TODO: notify user
    }
  }

  const assignMemory = inst.assignMemory ?? globalAssignMemory
  const hideLauncher = inst.hideLauncher ?? globalHideLauncher
  const preExecuteCommand = inst.preExecuteCommand ?? globalPreExecuteCommand
  const env = {
    ...globalEnv,
    ...inst.env,
  }
  const showLog = inst.showLog ?? globalShowLog
  const fastLaunch = inst.fastLaunch ?? globalFastLaunch
  const disableElyByAuthlib = inst.disableElybyAuthlib ?? globalDisableElyByAuthlib

  let minMemory: number | undefined = inst.minMemory ?? globalMinMemory
  let maxMemory: number | undefined = inst.maxMemory ?? globalMaxMemory
  if (assignMemory === true && minMemory > 0) {
    // noop
  } else if (assignMemory === 'auto') {
    if (modCount === 0) {
      minMemory = 1024
    } else {
      const level = modCount / 25
      const rounded = Math.floor(level)
      const percentage = level - rounded
      minMemory = rounded * 1024 + (percentage > 0.5 ? 512 : 0) + 1024
    }
  } else {
    minMemory = undefined
  }
  maxMemory = assignMemory === true && maxMemory > 0 ? maxMemory : undefined

  // An empty per-Java setting is a cleared one, so it falls back to the global setting.
  const javaVmOptions = globalJavaVmOptions?.filter((v) => !!v)
  const prependCommand = inst.prependCommand ?? (globalJavaPrependCommand || undefined) ?? globalPrependCommand ?? ''
  const vmOptions =
    inst.vmOptions ??
    (javaVmOptions?.length ? javaVmOptions : undefined) ??
    globalVmOptions?.filter((v) => !!v) ??
    []

  const mcOptions = inst.mcOptions ?? globalMcOptions.filter((v) => !!v)

  const options: LaunchOptions = {
    operationId,
    version: ver,
    gameDirectory: inst.path,
    user: userProfile,
    java: javaPath,
    hideLauncher,
    env,
    showLog,
    minMemory,
    maxMemory,
    skipAssetsCheck: fastLaunch,
    vmOptions,
    mcOptions,
    yggdrasilAgent,
    disableElyByAuthlib,
    preExecuteCommand,
    prependCommand,
    side,
    resolution: inst.resolution ?? globalResolution,
    server: inst.server ?? undefined,
    // The pinned default world (see `InstanceData.world`). `LaunchService`
    // drops it when a server is targeted as well, or when the client version
    // predates quick play.
    world: inst.world ?? undefined,
    ...overrides,
  }
  // A one-off override may opt out, but must not bypass the instance or launch gates.
  if (inst.forgeZipIndex && options.forgeZipIndex !== false && !dry && options.side === 'client' && supportsForgeZipIndex(inst.runtime)) {
    options.forgeZipIndex = true
  } else {
    delete options.forgeZipIndex
  }
  return options
}
