import { supportsForgeZipIndex, type Instance, type InstanceVmOptionsMergeMode } from '@xmcl/instance'
import type { Java, JavaVmOptionsMergeMode } from '../entities/java.schema'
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
  globalJavaVmOptionsMergeMode?: JavaVmOptionsMergeMode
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

type JavaVmSettings = Pick<Java, 'vmOptions' | 'vmOptionsMergeMode'>

// Preserve the pre-merge precedence of existing overrides. Unlike an empty
// Java profile, an empty instance array intentionally suppresses inheritance.
export function getJavaVmOptionsMergeMode(java?: JavaVmSettings): JavaVmOptionsMergeMode {
  return java?.vmOptionsMergeMode ?? (java?.vmOptions?.some(Boolean) ? 'only' : 'merge')
}

export function getInstanceVmOptionsMergeMode(
  mode: InstanceVmOptionsMergeMode | undefined,
  hasOverride: boolean,
): InstanceVmOptionsMergeMode {
  return mode ?? (hasOverride ? 'onlyLocal' : 'followJavaProfile')
}

/** Used by both the inherited-options preview and the launch paths. */
export function resolveVmOptions(
  instance: Pick<Instance, 'vmOptions' | 'vmOptionsMergeMode'>,
  globalOptions?: string[],
  java?: JavaVmSettings,
): string[] {
  const global = globalOptions?.filter(Boolean) ?? []
  const profile = java?.vmOptions?.filter(Boolean) ?? []
  const local = instance.vmOptions?.filter(Boolean) ?? []
  switch (getInstanceVmOptionsMergeMode(instance.vmOptionsMergeMode, instance.vmOptions !== undefined)) {
    case 'onlyLocal': return local
    case 'mergeGlobalAndLocal': return [...global, ...local]
    case 'mergeJavaProfileAndLocal': return [...profile, ...local]
    case 'mergeGlobalAndJavaProfile': return [...global, ...profile, ...local]
    case 'followJavaProfile':
      return getJavaVmOptionsMergeMode(java) === 'only'
        ? [...profile, ...local]
        : [...global, ...profile, ...local]
  }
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
    globalJavaVmOptionsMergeMode,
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

  const prependCommand = inst.prependCommand ?? (globalJavaPrependCommand || undefined) ?? globalPrependCommand ?? ''
  const vmOptions = resolveVmOptions(inst, globalVmOptions, {
    vmOptions: globalJavaVmOptions,
    vmOptionsMergeMode: globalJavaVmOptionsMergeMode,
  })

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
  // A replacement command never inherits the origin of the command it replaced.
  // Overrides and unclassified direct callers may only use the inside-sandbox path.
  if (!options.prependCommand?.trim()) delete options.prependCommandSource
  else {
    const replaced = overrides && Object.hasOwn(overrides, 'prependCommand')
    options.prependCommandSource = replaced || typeof inst.prependCommand === 'string' ? 'instance' : 'settings'
  }
  // A one-off override may opt out, but must not bypass the instance or launch gates.
  if (inst.forgeZipIndex && options.forgeZipIndex !== false && !dry && options.side === 'client' && supportsForgeZipIndex(inst.runtime)) {
    options.forgeZipIndex = true
  } else {
    delete options.forgeZipIndex
  }
  return options
}
