import { MarketType, isDemoUserProfile, AUTHORITY_MICROSOFT } from '@xmcl/runtime-api'
import type { ServiceFailureCategory } from '../errors/error_category'
import {
  classifyAuthService,
  classifyLaunchAuthType,
  classifyUpstreamType,
  createAnonymousInstanceKey,
  getFileCountBucket,
  inferLoaderFromRuntime,
  sanitizeMinecraftVersion,
} from '../launchTelemetry'

export interface InstallOperationMetadata {
  kind: string
  operation: string
  properties: Record<string, string | number | boolean>
  measurements?: Record<string, number>
  logicalSuccess?: boolean
  logicalFailureCategory?: ServiceFailureCategory
}

const ALLOWED_VERSION_REQUEST_TYPES = new Set([
  'instance',
  'server',
  'java',
  'repair',
  'reinstall',
  'optifine-mod',
])

const ALLOWED_JAVA_VENDORS = new Set([
  'default',
  'mojang',
  'azul',
  'adoptium',
  'microsoft',
  'graalvm',
  'dragonwell',
  'corretto',
  'liberica',
  'oracle',
  'zulu',
])

function sanitizeJavaVendor(value: unknown): string {
  if (typeof value !== 'string') return 'unknown'
  const lower = value.trim().toLowerCase()
  return ALLOWED_JAVA_VENDORS.has(lower) ? lower : 'other'
}

function classifyMarket(value: unknown): string {
  if (value === MarketType.Modrinth || value === 'modrinth' || value === 'Modrinth') return 'modrinth'
  if (value === MarketType.CurseForge || value === 'curseforge' || value === 'CurseForge') return 'curseforge'
  if (value === 'ftb') return 'ftb'
  return 'unknown'
}

function classifyResourceDomainFromFiles(files: unknown): string {
  if (!Array.isArray(files) || files.length === 0) return 'unknown'
  const domains = new Set<string>()
  for (const file of files) {
    const p = typeof file === 'object' && file && 'path' in file ? String((file as any).path) : ''
    const first = p.replaceAll('\\', '/').split('/')[0]
    if (first === 'mods' || first === 'resourcepacks' || first === 'shaderpacks' || first === 'saves') {
      domains.add(first)
    } else if (first) {
      domains.add('other')
    }
  }
  if (domains.size === 1) return [...domains][0]
  if (domains.size > 1) return 'mixed'
  return 'unknown'
}

function classifyFileSourceFromFiles(files: unknown): string {
  if (!Array.isArray(files) || files.length === 0) return 'unknown'
  let hasModrinth = false
  let hasCurseforge = false
  let hasZip = false
  for (const file of files) {
    if (!file || typeof file !== 'object') continue
    const f = file as Record<string, unknown>
    if (f.modrinth) hasModrinth = true
    if (f.curseforge) hasCurseforge = true
    if (Array.isArray(f.downloads) && f.downloads.some((d) => typeof d === 'string' && d.startsWith('zip://'))) {
      hasZip = true
    }
  }
  if (hasZip) return 'archive'
  if (hasModrinth && hasCurseforge) return 'mixed'
  if (hasModrinth) return 'modrinth'
  if (hasCurseforge) return 'curseforge'
  return 'other'
}

function classifyModpackFileSource(modpackFile: unknown): { source: string; extension: string } {
  if (typeof modpackFile !== 'string' || !modpackFile) {
    return { source: 'unknown', extension: 'unknown' }
  }
  const isUrl = modpackFile.startsWith('http://') || modpackFile.startsWith('https://')
  const lower = modpackFile.split('?')[0].split('#')[0].toLowerCase()
  const extension = lower.endsWith('.mrpack')
    ? 'mrpack'
    : lower.endsWith('.zip')
      ? 'zip'
      : 'other'
  return {
    source: isUrl ? 'url' : 'local',
    extension,
  }
}

export function extractServiceCallTelemetry(
  serviceName: string,
  serviceMethod: string,
  payload: unknown[],
  result: unknown,
  deviceId: string,
): {
  install?: InstallOperationMetadata
  launchFailure?: Record<string, string | number | boolean>
  loginOutcome?: Record<string, string | number | boolean>
} {
  const first = payload[0] as Record<string, any> | undefined

  if (serviceName === 'VersionInstallService' && (serviceMethod === 'install' || serviceMethod === 'installInstance')) {
    const rawReqType = typeof first?.type === 'string' ? first.type : 'instance'
    const reqType = ALLOWED_VERSION_REQUEST_TYPES.has(rawReqType) ? rawReqType : 'other'
    const runtime = first?.runtime as Record<string, any> | undefined
    const props: Record<string, string | number | boolean> = {
      kind: reqType === 'java' ? 'java' : reqType === 'repair' || reqType === 'reinstall' ? 'repair' : reqType === 'server' ? 'server' : 'version',
      requestType: reqType,
    }
    if (runtime) {
      props.loader = inferLoaderFromRuntime(runtime, first?.selectedVersion)
      if (typeof runtime.minecraft === 'string' && runtime.minecraft) {
        props.minecraft = sanitizeMinecraftVersion(runtime.minecraft)
      }
    } else if (typeof first?.version === 'string' && first.version) {
      props.loader = inferLoaderFromRuntime(undefined, first.version)
    }
    if (reqType === 'java') {
      if (first?.vendor !== undefined) props.javaVendor = sanitizeJavaVendor(first.vendor)
      const major = typeof first?.majorVersion === 'number'
        ? first.majorVersion
        : typeof first?.target?.majorVersion === 'number'
          ? first.target.majorVersion
          : undefined
      if (major !== undefined && Number.isInteger(major) && major >= 6 && major <= 100) {
        props.javaMajorVersion = major
      }
    }
    const instancePath = typeof first?.instancePath === 'string' ? first.instancePath : typeof first?.path === 'string' ? first.path : undefined
    const instanceKey = createAnonymousInstanceKey(deviceId, instancePath)
    if (instanceKey) props.instanceKey = instanceKey
    return {
      install: {
        kind: String(props.kind),
        operation: `${serviceName}.${serviceMethod}`,
        properties: props,
      },
    }
  }

  if (serviceName === 'InstanceInstallService') {
    if (serviceMethod === 'installInstanceFiles') {
      const files = Array.isArray(first?.files) ? first.files : []
      const hasUpstream = Boolean(first?.upstream)
      const upstreamType = classifyUpstreamType(first?.upstream)
      const domain = classifyResourceDomainFromFiles(files)
      const fileSource = classifyFileSourceFromFiles(files)
      const kind = hasUpstream
        ? 'modpack-files'
        : domain === 'mods' || domain === 'resourcepacks' || domain === 'shaderpacks' || domain === 'saves'
          ? `resource-${domain}`
          : fileSource === 'archive'
            ? 'modpack-files'
            : 'instance-files'
      const props: Record<string, string | number | boolean> = {
        kind,
        upstreamType,
        domain,
        source: hasUpstream ? upstreamType : fileSource,
        fileCountBucket: getFileCountBucket(files.length),
      }
      const instanceKey = createAnonymousInstanceKey(deviceId, typeof first?.path === 'string' ? first.path : undefined)
      if (instanceKey) props.instanceKey = instanceKey
      return {
        install: {
          kind,
          operation: `${serviceName}.${serviceMethod}`,
          properties: props,
          measurements: {
            fileCount: files.length,
          },
        },
      }
    }
    if (serviceMethod === 'resumeInstanceInstall') {
      const instancePath = typeof first === 'string' ? first : undefined
      const instanceKey = createAnonymousInstanceKey(deviceId, instancePath)
      const returnedErrors = Array.isArray(result) ? result : undefined
      const hasErrors = Boolean(returnedErrors && returnedErrors.length > 0)
      const rawErrName = hasErrors ? String(returnedErrors![0]?.name ?? 'unknown') : undefined
      const resumeErrorType =
        rawErrName === 'ChecksumNotMatchError' || rawErrName === 'UnpackZipFileNotFoundError'
          ? rawErrName
          : hasErrors
            ? 'other'
            : undefined
      const logicalFailureCategory: ServiceFailureCategory | undefined = hasErrors
        ? resumeErrorType === 'ChecksumNotMatchError'
          ? 'checksum'
          : resumeErrorType === 'UnpackZipFileNotFoundError'
            ? 'modpack-invalid'
            : 'unknown'
        : undefined
      return {
        install: {
          kind: 'repair-files',
          operation: `${serviceName}.${serviceMethod}`,
          properties: {
            kind: 'repair-files',
            ...(instanceKey ? { instanceKey } : {}),
            ...(resumeErrorType ? { resumeErrorType } : {}),
          },
          measurements: hasErrors ? { fileErrorCount: returnedErrors!.length } : undefined,
          logicalSuccess: hasErrors ? false : undefined,
          logicalFailureCategory,
        },
      }
    }
    if (serviceMethod === 'applyInstanceInstallManifest') {
      const instancePath = typeof first === 'string' ? first : undefined
      const instanceKey = createAnonymousInstanceKey(deviceId, instancePath)
      return {
        install: {
          kind: 'modpack-update',
          operation: `${serviceName}.${serviceMethod}`,
          properties: {
            kind: 'modpack-update',
            ...(instanceKey ? { instanceKey } : {}),
          },
        },
      }
    }
  }

  if (serviceName === 'ModpackService') {
    if (serviceMethod === 'installModapckFromMarket') {
      const market = classifyMarket(first?.market)
      return {
        install: {
          kind: 'modpack-download',
          operation: `${serviceName}.${serviceMethod}`,
          properties: {
            kind: 'modpack-download',
            source: market,
          },
        },
      }
    }
    if (serviceMethod === 'openModpack') {
      const { source, extension } = classifyModpackFileSource(payload[0])
      const stateErr = result && typeof result === 'object' && 'error' in result ? (result as any).error : undefined
      const hasStateErr = Boolean(stateErr)
      return {
        install: {
          kind: 'modpack-open',
          operation: `${serviceName}.${serviceMethod}`,
          properties: {
            kind: 'modpack-open',
            source,
            extension,
          },
          logicalSuccess: hasStateErr ? false : undefined,
          logicalFailureCategory: hasStateErr ? 'modpack-invalid' : undefined,
        },
      }
    }
    if (serviceMethod === 'importModpack') {
      const { source, extension } = classifyModpackFileSource(payload[0])
      const upstream = payload[2] as { type?: string } | undefined
      const targetPath = typeof payload[3] === 'string' ? payload[3] : undefined
      const resObj = result && typeof result === 'object' ? (result as Record<string, any>) : undefined
      const resultPath = typeof resObj?.instancePath === 'string' ? resObj.instancePath : targetPath
      const instanceKey = createAnonymousInstanceKey(deviceId, resultPath)
      const props: Record<string, string | number | boolean> = {
        kind: targetPath ? 'modpack-update' : 'modpack-import',
        source: upstream?.type ? classifyUpstreamType(upstream) : source,
        extension,
        isUpdate: Boolean(targetPath),
      }
      if (resObj?.runtime) {
        props.loader = inferLoaderFromRuntime(resObj.runtime, resObj.version)
        if (typeof resObj.runtime.minecraft === 'string' && resObj.runtime.minecraft) {
          props.minecraft = sanitizeMinecraftVersion(resObj.runtime.minecraft)
        }
      }
      if (instanceKey) props.instanceKey = instanceKey
      return {
        install: {
          kind: String(props.kind),
          operation: `${serviceName}.${serviceMethod}`,
          properties: props,
        },
      }
    }
  }

  if (
    serviceName === 'InstanceModsService' ||
    serviceName === 'InstanceResourcePacksService' ||
    serviceName === 'InstanceShaderPacksService' ||
    serviceName === 'InstanceSavesService'
  ) {
    // Only record actual installs (not resolveFromMarket preparation calls) in install-operation.
    if (
      serviceMethod === 'install' ||
      serviceMethod === 'installFromMarket' ||
      (serviceName === 'InstanceSavesService' && serviceMethod === 'importSave')
    ) {
      const domain =
        serviceName === 'InstanceModsService'
          ? 'mods'
          : serviceName === 'InstanceResourcePacksService'
            ? 'resourcepacks'
            : serviceName === 'InstanceShaderPacksService'
              ? 'shaderpacks'
              : 'saves'
      const source = serviceMethod === 'installFromMarket' ? classifyMarket(first?.market) : 'local'
      const instancePath = typeof first?.path === 'string' ? first.path : typeof first?.instancePath === 'string' ? first.instancePath : undefined
      const instanceKey = createAnonymousInstanceKey(deviceId, instancePath)
      const fileCount = Array.isArray(first?.files)
        ? first.files.length
        : Array.isArray(result)
          ? result.length
          : 1
      return {
        install: {
          kind: `resource-${domain}`,
          operation: `${serviceName}.${serviceMethod}`,
          properties: {
            kind: `resource-${domain}`,
            domain,
            source,
            fileCountBucket: getFileCountBucket(fileCount),
            ...(instanceKey ? { instanceKey } : {}),
          },
          measurements: { fileCount },
        },
      }
    }
  }

  if (serviceName === 'InstanceIOService' && serviceMethod === 'importLauncherData') {
    return {
      install: {
        kind: 'launcher-import',
        operation: `${serviceName}.${serviceMethod}`,
        properties: {
          kind: 'launcher-import',
        },
      },
    }
  }

  if (serviceName === 'BedrockService' && serviceMethod === 'install') {
    return {
      install: {
        kind: 'bedrock',
        operation: `${serviceName}.${serviceMethod}`,
        properties: {
          kind: 'bedrock',
          edition: 'bedrock',
        },
      },
    }
  }

  if (
    (serviceName === 'LaunchService' && serviceMethod === 'launch') ||
    (serviceName === 'BedrockService' && serviceMethod === 'launch')
  ) {
    const isBedrock = serviceName === 'BedrockService'
    const instanceKey = createAnonymousInstanceKey(
      deviceId,
      typeof first?.gameDirectory === 'string' ? first.gameDirectory : undefined,
    )
    const rawOpId = typeof first?.operationId === 'string' && /^[0-9a-f-]{16,64}$/i.test(first.operationId)
      ? first.operationId
      : undefined
    return {
      launchFailure: {
        edition: isBedrock ? 'bedrock' : 'java',
        side: first?.side === 'server' ? 'server' : 'client',
        ...(typeof first?.version === 'string' && first.version
          ? { loader: inferLoaderFromRuntime(first, first.version) }
          : {}),
        ...(first?.user ? { authType: classifyLaunchAuthType(first.user) } : {}),
        ...(rawOpId ? { operationId: rawOpId } : {}),
        ...(instanceKey ? { instanceKey } : {}),
      },
    }
  }

  if (serviceName === 'UserService' && serviceMethod === 'login') {
    const authority = typeof first?.authority === 'string' ? first.authority : ''
    const authService = classifyAuthService(authority)
    const profile = result && typeof result === 'object' ? (result as Record<string, any>) : undefined
    const isDemo = profile
      ? authService === 'microsoft' &&
        isDemoUserProfile({
          id: typeof profile.id === 'string' ? profile.id : '',
          username: typeof profile.username === 'string' ? profile.username : '',
          authority: AUTHORITY_MICROSOFT,
          selectedProfile: typeof profile.selectedProfile === 'string' ? profile.selectedProfile : '',
          profiles: profile.profiles && typeof profile.profiles === 'object' ? profile.profiles : {},
        })
      : undefined
    return {
      loginOutcome: {
        authService,
        ...(isDemo !== undefined ? { isDemo } : {}),
      },
    }
  }

  return {}
}
