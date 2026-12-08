import type { AgentTool } from './loop'
import { Schema } from './schema'
import { useRendererCommandHost } from '@/composables/commandHost'
import { sortNeoForgeVersions } from '@/composables/neoForgeVersion'
import { clientCurseforgeV1, clientModrinthV2 } from '@/util/clients'
import { injection } from '@/util/inject'
import { getSWRV } from '@/util/swrvGet'
import type { EditInstanceOptions, InstanceFile, PartialRuntimeVersions } from '@xmcl/instance'
import type { Resource } from '@xmcl/resource'
import { FileModLoaderType, type ModsSearchSortField } from '@xmcl/curseforge'
import {
  type AgentMarketProjectListPresentation,
  AgentServiceKey,
  BaseServiceKey,
  InstanceInstallServiceKey,
  InstanceLogServiceKey,
  InstanceModsServiceKey,
  InstanceOptionsServiceKey,
  InstanceResourcePacksServiceKey,
  InstanceSavesServiceKey,
  InstanceServiceKey,
  InstanceShaderPacksServiceKey,
  LaunchServiceKey,
  MarketRefInputSchema,
  MarketType,
  parseShaderOptions,
  RemoteServerServiceKey,
  stringifyShaderOptions,
  ThemeServiceKey,
  VersionMetadataServiceKey,
} from '@xmcl/runtime-api'
import { useService } from '../service'
import { confirmAgentAction, requestAgentConfirmation } from './confirm'
import {
  type AgentCommandOperations,
  type AgentLoader,
  createLauncherDynamicTools,
  createUnifiedDynamicToolCatalog,
  LAUNCHER_EXCLUDED_MAIN_TOOLS,
  withModrinthSearchInstallRef,
} from './dynamicToolCatalog'
import type { AgentRunContext } from './local'
import { createAgentUiHandler } from './ui'
import { kInstances } from '../instances'
import { kUserContext } from '../user'
import { useAgentCapabilityContext } from './capabilityContext'
import { actionObjectSchema, textResult } from './toolSupport'
import {
  buildAgentInstanceEdit,
  createAgentStagedInstallPresenter,
} from './toolPolicy'
import {
  applyVfsWriteChange,
  assertVfsRevision,
  createVfsLaunchEntries,
  createVfsRevision,
  createVfsRootEntries,
  filterAgentLogFiles,
  grepAgentInstanceFiles,
  isExtendedInstanceVfsPath,
  isExtendedInstanceVfsRoot,
  normalizeVfsListPath,
  normalizeVfsPath,
  normalizeVfsWriteContent,
  resolveExistingVfsWrite,
  summarizeVfsTextChange,
  validateVfsText,
} from './vfs'
import { CurseforgeBuiltinClassId } from '../curseforge'
import { kModrinthAuthenticatedAPI } from '../modrinthAuthenticatedAPI'
import { getAgentInstanceLoader, resolveAgentMarketFilters } from './marketFilters'
import { getModrinthDependenciesModel } from '../modrinthDependencies'
import { getCurseforgeDependenciesModel } from '../curseforgeDependencies'
import { kSWRVConfig } from '../swrvConfig'
import { resolveArtifactModrinthDependencies } from '../modArtifactDependencies'
import {
  getReplacedModFiles,
  getRequiredCurseforgeInstallFiles,
  getRequiredModrinthInstallVersions,
} from '../modInstall'
import {
  createAgentManifestApplyResult,
  getAgentModCompatibilityGuidance,
  isAgentRuntimeCompatibilityChanged,
} from './modDiagnosis'

interface AgentRuntimeChangeTracker {
  pending: boolean
}

const EDITABLE_INSTANCE_KEYS = [
  'name',
  'description',
  'java',
  'minMemory',
  'maxMemory',
  'assignMemory',
  'vmOptions',
  'mcOptions',
  'env',
  'resolution',
  'fastLaunch',
  'showLog',
  'hideLauncher',
  'prependCommand',
  'preExecuteCommand',
] as const

const EDITABLE_INSTANCE_KEY_SET = new Set<string>(EDITABLE_INSTANCE_KEYS)

function serializeInstanceJson(instance: Record<string, unknown>): string {
  return `${JSON.stringify(instance, null, 2)}\n`
}

function isVfsDirectoryPath(path: string): boolean {
  const clean = path.replace(/^\.\//, '').replace(/\/$/, '')
  if (
    clean === '' ||
    clean === '.' ||
    clean === 'mods' ||
    clean === 'resourcepacks' ||
    clean === 'shaderpacks' ||
    clean === 'saves' ||
    clean === 'logs' ||
    clean === 'crash-reports' ||
    clean === 'launches' ||
    clean === 'config' ||
    clean === 'artifacts' ||
    clean === 'server' ||
    clean === 'server/logs' ||
    clean === 'remote' ||
    clean === 'remote/server' ||
    clean === 'remote/server/logs' ||
    clean === 'game-processes'
  ) {
    return true
  }
  if (clean.startsWith('launches/')) {
    const rest = clean.slice('launches/'.length)
    return rest.length > 0 && !rest.includes('/')
  }
  return false
}

/** Max resource entries returned per `vfs_list` page, to bound prompt size. */
const RESOURCE_LIST_LIMIT = 10

function summarizeResource(resource: Resource) {
  return {
    name: resource.name,
    fileName: resource.fileName,
    path: resource.path,
    size: resource.size,
    hash: resource.hash,
    metadata: resource.metadata,
  }
}

function compatibilityLabel(compatible: number | undefined) {
  if (compatible === undefined) return 'unknown'
  if (compatible === 0) return 'matched'
  if (compatible === 1) return 'may-incompatible'
  if (compatible === 2) return 'very-likely-incompatible'
  return String(compatible)
}

function decorateModrinthVersions(value: any): any {
  if (Array.isArray(value)) return value.map(decorateModrinthVersions)
  if (!value || typeof value !== 'object') return value
  if (
    typeof value.id === 'string' &&
    typeof value.project_id === 'string' &&
    Array.isArray(value.files)
  ) {
    return { ...value, installRef: `modrinth:${value.project_id}@${value.id}` }
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, decorateModrinthVersions(entry)]),
  )
}

function decorateCurseforgeFiles(value: any): any {
  if (Array.isArray(value)) return value.map(decorateCurseforgeFiles)
  if (!value || typeof value !== 'object') return value
  if (
    Number.isSafeInteger(value.id) &&
    Number.isSafeInteger(value.modId) &&
    typeof value.fileName === 'string'
  ) {
    return { ...value, installRef: `curseforge:${value.modId}/${value.id}` }
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, decorateCurseforgeFiles(entry)]),
  )
}

function summarizeInstallInstruction(
  instruction: ReturnType<
    typeof useAgentCapabilityContext
  >['context']['installInstruction']['value'],
) {
  if (!instruction)
    return { available: false, note: 'Installation diagnosis is not available yet.' }
  const missingLibraries = instruction.libraries?.length ?? 0
  const missingAssets = instruction.assets?.length ?? 0
  const issues: string[] = []
  if (!instruction.resolvedVersion) issues.push('version is not resolved')
  if (instruction.jar) issues.push(`minecraft jar missing or corrupted (${instruction.jar})`)
  if (instruction.forge) issues.push(`forge is not installed (${instruction.forge.version})`)
  if (instruction.optifine) issues.push(`optifine is not installed (${instruction.optifine})`)
  if (instruction.profile) issues.push('mod-loader install profile must run')
  if (instruction.assetsIndex) issues.push('assets index missing or corrupted')
  if (missingLibraries) issues.push(`${missingLibraries} libraries missing or corrupted`)
  if (missingAssets) issues.push(`${missingAssets} assets missing`)
  if (instruction.java)
    issues.push(`required Java ${instruction.java.majorVersion} is not installed`)
  return {
    available: true,
    instance: instruction.instance,
    runtime: instruction.runtime,
    selectedVersion: instruction.version,
    resolvedVersion: instruction.resolvedVersion,
    healthy: issues.length === 0,
    issues,
    counts: { libraries: missingLibraries, assets: missingAssets },
  }
}

function confirmAgentActionForRun(
  context: AgentRunContext,
  input: Parameters<typeof confirmAgentAction>[0],
  signal?: AbortSignal,
) {
  return confirmAgentAction(input, signal, context.permissionScope)
}

function confirmInstall(
  context: AgentRunContext,
  title: string,
  message: string,
  detail: string,
  destructive = false,
) {
  return confirmAgentAction(
    {
      title,
      message,
      details: [detail],
      confirmLabel: destructive ? 'Delete' : 'Install',
      destructive,
    },
    undefined,
    context.permissionScope,
  )
}

export function useAgentToolFactory() {
  const baseService = useService(BaseServiceKey)
  const modsService = useService(InstanceModsServiceKey)
  const resourcePackService = useService(InstanceResourcePacksServiceKey)
  const shaderPackService = useService(InstanceShaderPacksServiceKey)
  const savesService = useService(InstanceSavesServiceKey)
  const optionsService = useService(InstanceOptionsServiceKey)
  const logService = useService(InstanceLogServiceKey)
  const launchService = useService(LaunchServiceKey)
  const instanceService = useService(InstanceServiceKey)
  const metadata = useService(VersionMetadataServiceKey)
  const remoteServerService = useService(RemoteServerServiceKey)
  const instanceInstall = useService(InstanceInstallServiceKey)
  const agentService = useService(AgentServiceKey)
  const instances = injection(kInstances)
  const user = injection(kUserContext)
  const modrinthAuthenticatedAPI = injection(kModrinthAuthenticatedAPI)
  const swrvConfig = injection(kSWRVConfig)
  const router = useRouter()
  const commandHost = useRendererCommandHost()
  const capabilities = useAgentCapabilityContext()
  const versionService = capabilities.services.versionService

  const uiHandler = createAgentUiHandler({
    router,
    selectedInstance: instances.selectedInstance,
    instances: instances.allInstances,
    selectAccount: user.select,
    confirm: requestAgentConfirmation,
  })

  function currentInstance(context: AgentRunContext) {
    const instance = instances.allInstances.value.find((value) => value.path === context.scope)
    if (!instance) throw new Error(`Current instance is unavailable: ${context.scope}`)
    return instance
  }

  async function createVfsTools(
    context: AgentRunContext,
    runtimeChange: AgentRuntimeChangeTracker,
  ): Promise<{
    list: (path: string, offset?: number) => Promise<unknown>
    read: (path: string, tailLines?: number, offset?: number, limit?: number) => Promise<unknown>
    write: (args: {
      path: string
      baseRevision: string | null
      create?: boolean
      content?: string
      replacements?: Array<{ match: string; replace: string; all?: boolean }>
    }) => Promise<unknown>
    remove: (paths: string[]) => Promise<unknown>
  }> {
    const instancePath = context.scope
    const artifactKey = { agentId: context.agentId, scope: context.scope }
    const resources = async (kind: 'mods' | 'resourcepacks' | 'shaderpacks') => {
      const service =
        kind === 'mods'
          ? modsService
          : kind === 'resourcepacks'
            ? resourcePackService
            : shaderPackService
      return (await service.watch(instancePath)).files
    }
    const list = async (path: string, listOffset?: number) => {
      const clean = normalizeVfsListPath(path, instancePath)
      if (!clean) {
        const inspect = async <T>(operation: () => Promise<T>) => {
          try {
            return await operation()
          } catch {
            return undefined
          }
        }
        const [
          mods,
          resourcePacks,
          shaderPacks,
          gameOptions,
          shaderOptions,
          saves,
          logs,
          crashReports,
          launches,
          configFiles,
          gameProcesses,
          artifacts,
        ] = await Promise.all([
          inspect(() => resources('mods')),
          inspect(() => resources('resourcepacks')),
          inspect(() => resources('shaderpacks')),
          inspect(() => optionsService.getGameOptions(instancePath)),
          inspect(() => optionsService.getShaderOptions(instancePath)),
          inspect(async () => (await savesService.watch(instancePath)).saves),
          inspect(async () => filterAgentLogFiles(await logService.listLogs(instancePath))),
          inspect(async () => filterAgentLogFiles(await logService.listCrashReports(instancePath))),
          inspect(() => logService.listLaunches(instancePath)),
          inspect(() => optionsService.getInstanceConfigFiles(instancePath)),
          inspect(async () =>
            (await launchService.getGameProcesses()).filter(
              (process) => process.options.gameDirectory === instancePath,
            ),
          ),
          inspect(() => agentService.listArtifacts(artifactKey)),
        ])
        const enabledResourcePacks = gameOptions?.resourcePacks
          ? new Set(gameOptions.resourcePacks.map((name) => name.replace(/^file\//, '')))
          : undefined
        const selectedShaderPack = shaderOptions?.shaderPack
        const remoteServer = currentInstance(context).remoteServer
        return {
          path: '.',
          entries: createVfsRootEntries({
            mods: mods && {
              total: mods.length,
              enabled: mods.filter((resource) => !resource.fileName.endsWith('.disabled')).length,
              disabled: mods.filter((resource) => resource.fileName.endsWith('.disabled')).length,
            },
            resourcePacks: resourcePacks &&
              enabledResourcePacks && {
                total: resourcePacks.length,
                enabled: resourcePacks.filter((resource) =>
                  enabledResourcePacks.has(resource.fileName),
                ).length,
                disabled: resourcePacks.filter(
                  (resource) => !enabledResourcePacks.has(resource.fileName),
                ).length,
              },
            shaderPacks: shaderPacks &&
              shaderOptions && {
                total: shaderPacks.length,
                enabled: shaderPacks.filter((resource) => resource.fileName === selectedShaderPack)
                  .length,
                disabled: shaderPacks.filter((resource) => resource.fileName !== selectedShaderPack)
                  .length,
              },
            saves: saves?.length,
            logs: logs?.length,
            crashReports: crashReports?.length,
            launches: launches?.length,
            config: configFiles?.length,
            artifacts: artifacts?.length,
            gameProcesses: gameProcesses?.length,
            remoteServer: remoteServer
              ? `${remoteServer.username}@${remoteServer.host}`
              : undefined,
          }),
        }
      }
      if (clean === 'mods' || clean === 'resourcepacks' || clean === 'shaderpacks') {
        // Instances can hold hundreds of mods; sending them all would blow the
        // context window, so only a page is returned and the rest is summarized.
        const all = await resources(clean)
        const offset = Number.isFinite(listOffset)
          ? Math.max(0, Math.trunc(listOffset as number))
          : 0
        const page = all.slice(offset, offset + RESOURCE_LIST_LIMIT)
        return {
          path: clean,
          total: all.length,
          offset,
          limit: RESOURCE_LIST_LIMIT,
          truncated: all.length > offset + page.length,
          entries: page.map(summarizeResource),
        }
      }
      if (clean === 'saves') return (await savesService.watch(instancePath)).saves
      if (clean === 'logs') return filterAgentLogFiles(await logService.listLogs(instancePath))
      if (clean === 'crash-reports')
        return filterAgentLogFiles(await logService.listCrashReports(instancePath))
      if (clean === 'launches') {
        return (await logService.listLaunches(instancePath)).map((record) => ({
          name: record.launchId,
          path: `launches/${record.launchId}`,
          type: 'folder',
          summary: `${record.side} ${record.version}; ${record.state}${record.exitCode === undefined ? '' : ` with exit code ${record.exitCode}`}; started ${new Date(record.startedAt).toISOString()}.`,
        }))
      }
      if (clean.startsWith('launches/')) {
        const launchId = clean.slice('launches/'.length)
        if (launchId.includes('/')) throw new Error(`Not a virtual directory: ${path}`)
        const launches = await logService.listLaunches(instancePath)
        const record =
          launchId === 'latest'
            ? launches[0]
            : launches.find((value) => value.launchId === launchId)
        if (!record) throw new Error(`Launch not found: ${launchId}`)
        return createVfsLaunchEntries(record)
      }
      if (clean === 'config') return optionsService.getInstanceConfigFiles(instancePath)
      if (clean === 'artifacts') {
        return (await agentService.listArtifacts(artifactKey)).map((artifact) => ({
          name: artifact.path.slice('artifacts/'.length),
          path: artifact.path,
          type: 'file',
          summary: `${artifact.length} characters; created ${new Date(artifact.createdAt).toISOString()}.`,
        }))
      }
      if (clean === 'server') {
        return [
          'server.properties',
          'eula.txt',
          'ops.json',
          'whitelist.json',
          'banned-players.json',
          'banned-ips.json',
          'usercache.json',
          'logs',
        ]
      }
      if (clean === 'server/logs')
        return filterAgentLogFiles(await logService.listServerLogs(instancePath))
      if (clean === 'remote') return ['server']
      if (clean === 'remote/server')
        return [
          'server.properties',
          'eula.txt',
          'ops.json',
          'whitelist.json',
          'banned-players.json',
          'banned-ips.json',
          'usercache.json',
          'logs',
        ]
      if (clean === 'remote/server/logs') return ['latest.log']
      if (clean === 'game-processes')
        return (await launchService.getGameProcesses()).filter(
          (process) => process.options.gameDirectory === instancePath,
        )
      if (isExtendedInstanceVfsPath(clean)) {
        const res = await agentService.invokeDynamicTool(
          'vfs_list',
          {
            instanceId: instancePath,
            path: clean,
            ...(typeof listOffset === 'number' ? { offset: Math.max(0, Math.trunc(listOffset)) } : {}),
          },
          { skipConfirm: true },
        )
        if (!res.ok) {
          if (isExtendedInstanceVfsRoot(clean) && res.error?.code === 'not_found') {
            return { path: clean, entries: [], exists: false }
          }
          throw new Error(res.error?.message || `Failed to list ${clean}`)
        }
        return res.data
      }
      throw new Error(`Not a virtual directory: ${path}`)
    }
    const read = async (path: string, tailLines?: number, offset?: number, limit?: number) => {
      const clean = normalizeVfsPath(path, instancePath)
      if (clean.startsWith('artifacts/'))
        return agentService.readArtifact(artifactKey, { path: clean, offset, limit })
      if (clean === 'instance.json') {
        const instance = currentInstance(context)
        const content = serializeInstanceJson(instance as unknown as Record<string, unknown>)
        return { path: clean, content, revision: await createVfsRevision(content), data: instance }
      }
      if (clean === 'options.txt') return optionsService.getGameOptions(instancePath)
      if (clean === 'optionsshaders.txt') {
        const content = stringifyShaderOptions(await optionsService.getShaderOptions(instancePath))
        return { path: clean, content, revision: await createVfsRevision(content) }
      }
      const [kind, ...parts] = clean.split('/')
      const rest = parts.join('/')
      if (kind === 'launches') {
        const [launchName, evidenceName, ...extra] = parts
        if (!launchName || !evidenceName || extra.length)
          return { error: `invalid launch evidence path: ${rest}` }
        const launches = await logService.listLaunches(instancePath)
        const record =
          launchName === 'latest'
            ? launches[0]
            : launches.find((value) => value.launchId === launchName)
        if (!record) return { error: `launch not found: ${launchName}` }
        if (evidenceName === 'summary.json') return record
        if (
          evidenceName !== 'game.log' &&
          evidenceName !== 'debug.log' &&
          evidenceName !== 'crash-report.txt' &&
          evidenceName !== 'launcher-output.log'
        ) {
          return { error: `unknown launch evidence: ${evidenceName}` }
        }
        const content = await logService.getLaunchEvidence(
          instancePath,
          record.launchId,
          evidenceName,
        )
        return content
          .split('\n')
          .slice(-Math.min(Math.max(1, tailLines ?? 200), 2000))
          .join('\n')
      }
      if (kind === 'mods' || kind === 'resourcepacks' || kind === 'shaderpacks') {
        const resource = (await resources(kind)).find(
          (value) => value.fileName === rest || value.path === rest || value.name === rest,
        )
        return resource
          ? summarizeResource(resource)
          : { error: `${kind} entry not found: ${rest}` }
      }
      if (kind === 'saves') {
        return (
          (await savesService.watch(instancePath)).saves.find(
            (value) => value.name === rest || value.path === rest,
          ) ?? { error: `save not found: ${rest}` }
        )
      }
      if (kind === 'logs') {
        const content = await logService.getLogContent(instancePath, rest)
        return content
          .split('\n')
          .slice(-Math.min(Math.max(1, tailLines ?? 200), 2000))
          .join('\n')
      }
      if (kind === 'crash-reports') return logService.getCrashReportContent(instancePath, rest)
      if (kind === 'config') {
        const files = await optionsService.getInstanceConfigFiles(instancePath)
        if (!files.includes(rest)) {
          const prefix = rest.endsWith('/') ? rest : `${rest}/`
          const matching = files.filter((file) => file.startsWith(prefix))
          if (matching.length > 0) {
            return matching.map((file) => `config/${file}`)
          }
        }
        const content = await optionsService.getInstanceConfig(instancePath, rest)
        return { path: clean, content, revision: await createVfsRevision(content) }
      }
      if (kind === 'server') {
        if (parts[0] === 'logs') {
          const content = await logService.getServerLogContent(
            instancePath,
            parts.slice(1).join('/'),
          )
          return content
            .split('\n')
            .slice(-Math.min(Math.max(1, tailLines ?? 200), 2000))
            .join('\n')
        }
        const content = await optionsService.getServerFile(instancePath, rest)
        return { path: clean, content, revision: await createVfsRevision(content) }
      }
      if (kind === 'remote') {
        if (!currentInstance(context).remoteServer)
          throw new Error('No remote server is configured for this instance')
        if (parts[0] !== 'server') throw new Error(`Unknown remote virtual path: ${path}`)
        const remotePath = parts.slice(1).join('/')
        if (remotePath === 'logs/latest.log') {
          return remoteServerService.tailLog(
            instancePath,
            Math.min(Math.max(1, tailLines ?? 200), 2000),
          )
        }
        const content = await remoteServerService.readRemoteFile(instancePath, remotePath)
        return { path: clean, content, revision: await createVfsRevision(content) }
      }
      if (kind === 'game-processes')
        return (
          (await launchService.getGameProcess(Number(parts.at(-1)))) ?? {
            error: `game process not found: ${rest}`,
          }
        )
      if (isExtendedInstanceVfsPath(clean)) {
        const trailingSlash = path.trimEnd().endsWith('/')
        if (trailingSlash || isExtendedInstanceVfsRoot(clean)) {
          return list(clean, offset)
        }
        const res = await agentService.invokeDynamicTool(
          'vfs_read',
          {
            instanceId: instancePath,
            path: clean,
            ...(typeof offset === 'number' ? { offset: Math.max(0, Math.trunc(offset)) } : {}),
            ...(typeof limit === 'number' ? { limit: Math.max(1, Math.trunc(limit)) } : {}),
          },
          { skipConfirm: true },
        )
        if (res.ok) {
          const data = res.data as {
            path?: string
            content?: string
            hash?: string
            truncated?: boolean
          }
          let content = typeof data?.content === 'string' ? data.content : ''
          if (typeof tailLines === 'number' && Number.isFinite(tailLines)) {
            const count = Math.min(Math.max(1, Math.trunc(tailLines)), 2000)
            content = content.split('\n').slice(-count).join('\n')
          }
          return {
            path: clean,
            content,
            revision: data?.hash,
            ...(data?.truncated ? { truncated: true } : {}),
          }
        }
        const errCode = res.error?.code
        const errMsg = res.error?.message ?? ''
        if (errCode === 'validation' || /directory|EISDIR/i.test(errMsg)) {
          const listRes = await agentService.invokeDynamicTool(
            'vfs_list',
            {
              instanceId: instancePath,
              path: clean,
              ...(typeof offset === 'number' ? { offset: Math.max(0, Math.trunc(offset)) } : {}),
            },
            { skipConfirm: true },
          )
          if (listRes.ok) return listRes.data
        }
        throw new Error(errMsg || `File not found: ${clean}`)
      }
      return { error: `unknown virtual path: ${path}` }
    }

    const remove = async (paths: string[]) => {
      const changes: Array<{
        path: string
        staged?: InstanceFile
        remove?: () => Promise<void>
      }> = []
      for (const input of paths) {
        const path = normalizeVfsPath(input, instancePath)
        const [kind, ...parts] = path.split('/')
        const rest = parts.join('/')
        if (kind === 'mods' || kind === 'resourcepacks' || kind === 'shaderpacks') {
          const resource = (await resources(kind)).find(
            (value) => value.fileName === rest || value.path === rest || value.name === rest,
          )
          if (!resource) throw new Error(`${kind} entry not found: ${rest}`)
          changes.push({
            path,
            staged: {
              path: `${kind}/${resource.fileName}`,
              hashes: { sha1: resource.hash },
              size: resource.size,
              ...(resource.metadata.modrinth ? { modrinth: resource.metadata.modrinth } : {}),
              ...(resource.metadata.curseforge ? { curseforge: resource.metadata.curseforge } : {}),
            },
          })
        } else if (kind === 'saves')
          changes.push({
            path,
            remove: () => savesService.deleteSave({ instancePath, saveName: rest }),
          })
        else if (kind === 'logs')
          changes.push({ path, remove: () => logService.removeLog(instancePath, rest) })
        else if (kind === 'crash-reports')
          changes.push({ path, remove: () => logService.removeCrashReport(instancePath, rest) })
        else if (kind === 'config')
          changes.push({
            path,
            remove: () => optionsService.removeInstanceConfig(instancePath, rest),
          })
        else throw new Error(`Unsupported delete path: ${path}`)
      }

      const immediate = changes.filter(
        (change): change is typeof change & { remove: () => Promise<void> } => !!change.remove,
      )
      if (immediate.length) {
        await confirmInstall(
          context,
          'Delete instance files',
          `Delete ${immediate.length} path${immediate.length === 1 ? '' : 's'} from the selected instance?`,
          immediate.map((change) => change.path).join('\n'),
          true,
        )
      }

      const staged = changes.flatMap((change) => (change.staged ? [change.staged] : []))
      if (staged.length)
        await instanceInstall.stageInstanceFiles({
          path: instancePath,
          oldFiles: staged,
          files: [],
        })
      for (const change of immediate) await change.remove()

      return {
        ok: true,
        staged: staged.length,
        deleted: immediate.length,
        results: changes.map((change) =>
          change.staged ? { stagedForRemoval: change.path } : { deleted: change.path },
        ),
        ...(staged.length
          ? {
              message: `${staged.length} resource${staged.length === 1 ? '' : 's'} ${staged.length === 1 ? 'has' : 'have'} been staged for removal.`,
              guidance:
                'No files have been removed yet. Review with `read("v:manifest")`, then run `invoke_tool({ name: "install_apply" })` to apply all pending changes.',
            }
          : {}),
      }
    }

    const write = async (args: {
      path: string
      baseRevision: string | null
      create?: boolean
      content?: string
      replacements?: Array<{ match: string; replace: string; all?: boolean }>
    }) => {
      const path = normalizeVfsPath(String(args.path), instancePath)
      const isInstanceJson = path === 'instance.json'
      const serverFiles = new Set([
        'server.properties',
        'eula.txt',
        'ops.json',
        'whitelist.json',
        'banned-players.json',
        'banned-ips.json',
      ])
      const isConfig = path.startsWith('config/')
      const isExtendedVfs = isExtendedInstanceVfsPath(path) && !isExtendedInstanceVfsRoot(path)
      const isShaderOptions = path === 'optionsshaders.txt'
      const serverFile = path.startsWith('server/') ? path.slice('server/'.length) : ''
      const isServerFile = serverFiles.has(serverFile)
      const remoteServerFile = path.startsWith('remote/server/')
        ? path.slice('remote/server/'.length)
        : ''
      const isRemoteServerFile = serverFiles.has(remoteServerFile)
      if (
        !isInstanceJson &&
        !isConfig &&
        !isExtendedVfs &&
        !isServerFile &&
        !isRemoteServerFile &&
        !isShaderOptions
      )
        throw new Error(`Unsupported write path: ${path}`)

      const hasContent = typeof args.content === 'string'
      const hasReplacements = Array.isArray(args.replacements)
      if (hasContent === hasReplacements)
        throw new Error('Provide exactly one of content or replacements')

      if (isExtendedVfs) {
        const creating = Boolean(args.create)
        if (creating) {
          if (args.baseRevision !== null)
            throw new Error('baseRevision must be null when creating a file')
          if (!hasContent)
            throw new Error('content is required when creating a new file')
        } else if (typeof args.baseRevision !== 'string') {
          throw new Error('baseRevision is required when editing a file')
        }

        let confirmationDetails: string[] = []
        if (creating) {
          const bytes = new TextEncoder().encode(args.content as string).byteLength
          const diff = summarizeVfsTextChange('', args.content as string)
          confirmationDetails = diff.details.length ? diff.details : [`${bytes} bytes`]
        } else {
          const existing = await agentService.invokeDynamicTool(
            'vfs_read',
            { instanceId: instancePath, path },
            { skipConfirm: true },
          )
          if (existing.ok) {
            const currentContent = String((existing.data as { content?: string })?.content ?? '')
            const nextContent = hasContent
              ? (args.content as string)
              : applyVfsWriteChange(currentContent, { replacements: args.replacements! })
            const diff = summarizeVfsTextChange(currentContent, nextContent)
            confirmationDetails = diff.details.length
              ? diff.details
              : [`${new TextEncoder().encode(nextContent).byteLength} bytes`]
          } else {
            confirmationDetails = [`Edit ${path}`]
          }
        }

        await confirmAgentActionForRun(context, {
          title: creating ? 'Create instance script/config file' : 'Edit instance script/config file',
          message: `${creating ? 'Create' : 'Write changes to'} ${path}?`,
          details: confirmationDetails,
          confirmLabel: creating ? 'Create' : 'Apply',
          destructive: false,
        })

        const writeArgs: Record<string, unknown> = {
          instanceId: instancePath,
          path,
          expectedHash: creating ? null : args.baseRevision,
          ...(hasContent
            ? { kind: 'content', content: args.content }
            : { kind: 'replacements', replacements: args.replacements }),
        }
        const writeRes = await agentService.invokeDynamicTool('vfs_write', writeArgs, {
          skipConfirm: true,
        })
        if (!writeRes.ok) {
          throw new Error(writeRes.error?.message || `Failed to write ${path}`)
        }
        const writeData = writeRes.data as { path?: string; hash?: string; changeId?: string }
        return {
          ok: true,
          path,
          oldRevision: creating ? null : args.baseRevision,
          newRevision: writeData?.hash,
          ...(writeData?.changeId ? { changeId: writeData.changeId } : {}),
        }
      }

      if (isInstanceJson) {
        if (args.create) throw new Error('File already exists: instance.json')
        if (typeof args.baseRevision !== 'string')
          throw new Error('baseRevision is required when editing instance.json')
        const instance = currentInstance(context) as unknown as Record<string, unknown>
        const current = serializeInstanceJson(instance)
        const change = hasContent
          ? { content: args.content as string }
          : { replacements: args.replacements! }
        const resolved = await resolveExistingVfsWrite(path, current, args.baseRevision, change)
        if (resolved.alreadyApplied) {
          return {
            ok: true,
            path,
            oldRevision: resolved.oldRevision,
            newRevision: resolved.oldRevision,
            unchanged: true,
            note: 'The requested content is already present.',
          }
        }
        let parsed: unknown
        try {
          parsed = JSON.parse(resolved.content)
        } catch (error) {
          throw new Error(
            `Invalid JSON for instance.json: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('instance.json must be a JSON object')
        }
        const nextObj = parsed as Record<string, unknown>
        const patch: Record<string, unknown> = {}
        const disallowed: string[] = []
        for (const key of new Set([...Object.keys(instance), ...Object.keys(nextObj)])) {
          const prevVal = instance[key]
          const nextVal = nextObj[key]
          if (JSON.stringify(prevVal) === JSON.stringify(nextVal)) continue
          if (!EDITABLE_INSTANCE_KEY_SET.has(key)) {
            disallowed.push(key)
          } else {
            patch[key] = nextVal
          }
        }
        if (disallowed.length) {
          throw new Error(
            `Non-editable instance.json field(s): ${disallowed.join(', ')}. Use invoke_tool("instance_runtime_set") for Minecraft/loader runtime changes.`,
          )
        }
        const { payload, edited } = buildAgentInstanceEdit(instancePath, patch)
        if (!edited.length) throw new Error('No changes to write for instance.json')
        const highRiskFields = edited.filter(
          (field) => field === 'prependCommand' || field === 'preExecuteCommand',
        )
        const sensitiveFields = edited.filter((field) =>
          ['prependCommand', 'preExecuteCommand', 'vmOptions', 'mcOptions', 'env'].includes(field),
        )
        const diff = summarizeVfsTextChange(current, resolved.content)
        const confirmationDetails = [
          `Edited fields: ${edited.join(', ')}`,
          ...(sensitiveFields.length
            ? [`Sensitive launch/command fields: ${sensitiveFields.join(', ')}`]
            : []),
          ...diff.details,
        ]
        await confirmAgentActionForRun(context, {
          title: highRiskFields.length
            ? 'Edit instance launch commands'
            : 'Edit instance configuration',
          message: highRiskFields.length
            ? `Modify high-risk command field(s) (${highRiskFields.join(', ')}) in instance.json?`
            : `Write changes to instance.json?`,
          details: confirmationDetails,
          confirmLabel: 'Apply',
          destructive: highRiskFields.length > 0,
          allowAll: highRiskFields.length === 0,
        })
        await instanceService.editInstance(
          payload as EditInstanceOptions & { instancePath: string },
        )
        const updated = currentInstance(context) as unknown as Record<string, unknown>
        return {
          ok: true,
          path,
          edited,
          oldRevision: resolved.oldRevision,
          newRevision: await createVfsRevision(serializeInstanceJson(updated)),
        }
      }

      const instance = currentInstance(context)
      if (isRemoteServerFile && !instance.remoteServer)
        throw new Error('No remote server is configured for this instance')
      const relativePath = isConfig
        ? path.slice('config/'.length)
        : isServerFile
          ? serverFile
          : isRemoteServerFile
            ? remoteServerFile
            : path
      const validationPath = isRemoteServerFile ? `server/${remoteServerFile}` : path
      if (!relativePath) throw new Error('A file path is required')

      const files = isConfig ? await optionsService.getInstanceConfigFiles(instancePath) : []
      const exists =
        isServerFile || isRemoteServerFile || isShaderOptions || files.includes(relativePath)
      if (!exists && !args.create) throw new Error(`Config file not found: ${path}`)
      if (exists && args.create) throw new Error(`File already exists: ${path}`)
      if (!exists && args.baseRevision !== null)
        throw new Error('baseRevision must be null when creating a file')
      if (exists && typeof args.baseRevision !== 'string')
        throw new Error('baseRevision is required when editing a file')

      const getContent = () =>
        isServerFile
          ? optionsService.getServerFile(instancePath, relativePath)
          : isRemoteServerFile
            ? remoteServerService.readRemoteFile(instancePath, relativePath)
            : isShaderOptions
              ? optionsService.getShaderOptions(instancePath).then(stringifyShaderOptions)
              : optionsService.getInstanceConfig(instancePath, relativePath)
      const current = exists ? await getContent() : ''
      const change = hasContent
        ? { content: args.content as string }
        : { replacements: args.replacements! }
      const resolved = exists
        ? await resolveExistingVfsWrite(path, current, args.baseRevision as string, change)
        : {
            oldRevision: await createVfsRevision(current),
            content: normalizeVfsWriteContent(path, applyVfsWriteChange(current, change)),
            alreadyApplied: false,
          }
      const { oldRevision, content: next } = resolved
      if (resolved.alreadyApplied) {
        return {
          ok: true,
          path,
          oldRevision,
          newRevision: oldRevision,
          unchanged: true,
          note: 'The requested content is already present.',
        }
      }
      if (next === current) throw new Error(`No changes to write for ${path}`)
      const bytes = validateVfsText(validationPath, next)
      const diff = summarizeVfsTextChange(current, next)
      const remoteTarget = isRemoteServerFile
        ? `${instance.remoteServer!.username}@${instance.remoteServer!.host}:${instance.remoteServer!.remotePath}`
        : undefined
      const acceptingEula =
        validationPath === 'server/eula.txt' && next.trim() === 'eula=true'
      const confirmationDetails = [
        ...(remoteTarget ? [remoteTarget] : []),
        ...(acceptingEula ? ['https://aka.ms/MinecraftEULA'] : []),
        ...diff.details,
      ]

      await confirmAgentActionForRun(context, {
        title: acceptingEula
          ? 'Accept Minecraft EULA'
          : isRemoteServerFile
            ? 'Edit remote server file'
            : exists
              ? 'Edit instance file'
              : 'Create instance file',
        message: `${exists ? 'Write changes to' : 'Create'} ${path}?`,
        details: confirmationDetails.length ? confirmationDetails : [`${bytes} bytes`],
        confirmLabel: exists ? 'Apply' : 'Create',
        destructive: isRemoteServerFile || acceptingEula,
      })

      if (exists) {
        const latest = await getContent()
        await assertVfsRevision(latest, oldRevision, path)
      } else if (
        isConfig &&
        (await optionsService.getInstanceConfigFiles(instancePath)).includes(relativePath)
      ) {
        throw new Error(`Config file was created while awaiting confirmation: ${path}`)
      }

      if (isServerFile) await optionsService.setServerFile(instancePath, relativePath, next)
      else if (isRemoteServerFile)
        await remoteServerService.writeRemoteFile(instancePath, relativePath, next)
      else if (isShaderOptions)
        await optionsService.editShaderOptions({ ...parseShaderOptions(next), instancePath })
      else await optionsService.setInstanceConfig(instancePath, relativePath, next)
      const written = await getContent()
      if (written !== next) throw new Error(`Write verification failed for ${path}`)
      return {
        ok: true,
        path,
        oldRevision: exists ? oldRevision : null,
        newRevision: await createVfsRevision(written),
        bytes,
        changedLines: diff.changedLines,
        diffTruncated: diff.truncated,
      }
    }

    return {
      list,
      read,
      write,
      remove,
    }
  }

  function loaderVersions(loader: AgentLoader, minecraft: string, refresh: boolean) {
    if (loader === 'forge') return metadata.getForgeVersions(minecraft, refresh)
    if (loader === 'neoforge') return metadata.getNeoForgedVersions(minecraft, refresh)
    return loader === 'fabric'
      ? metadata.getFabricVersions(refresh)
      : metadata.getQuiltVersions(refresh)
  }

  function currentLoader(context: AgentRunContext): AgentLoader | undefined {
    return getAgentInstanceLoader(currentInstance(context).runtime)
  }

  function curseforgeLoaderName(loader: AgentLoader) {
    return loader === 'neoforge' ? 'NeoForge' : loader[0].toUpperCase() + loader.slice(1)
  }

  function curseforgeLoaderType(loader: string | undefined) {
    if (!loader) return undefined
    const values: Record<string, FileModLoaderType> = {
      forge: FileModLoaderType.Forge,
      fabric: FileModLoaderType.Fabric,
      quilt: FileModLoaderType.Quilt,
      neoforge: FileModLoaderType.NeoForge,
    }
    const result = values[loader.toLowerCase()]
    if (result === undefined) throw new Error(`Unknown CurseForge loader: ${loader}`)
    return result
  }

  function resolveArtifactDependencies(
    url: string | undefined,
    context: AgentRunContext,
    selectedProjects: Set<string>,
  ) {
    const loader = currentLoader(context)
    return resolveArtifactModrinthDependencies({
      url,
      loader,
      minecraft: currentInstance(context).runtime.minecraft,
      installedMods: capabilities.context.mods.value,
      selectedProjects,
      client: clientModrinthV2,
    })
  }

  async function stageModWithDependencies(input: Record<string, any>, context: AgentRunContext) {
    const marketRef = MarketRefInputSchema.parse(input.ref)
    if (marketRef.source === 'file' || marketRef.source === 'url') {
      return commandHost.dispatch('mod.install', input)
    }
    const instance = currentInstance(context)
    const installedModrinth = new Set(
      capabilities.context.mods.value.flatMap((mod) =>
        mod.modrinth?.projectId ? [mod.modrinth.projectId] : [],
      ),
    )
    const installedCurseforge = new Set(
      capabilities.context.mods.value.flatMap((mod) =>
        mod.curseforge?.projectId ? [mod.curseforge.projectId] : [],
      ),
    )
    let files: InstanceFile[]
    if (marketRef.source === 'modrinth') {
      if (!marketRef.version)
        throw new Error(
          `Missing version for modrinth:${marketRef.project}. Use modrinth:${marketRef.project}@<versionId>.`,
        )
      const version = await clientModrinthV2.getProjectVersion(marketRef.version)
      const dependencies =
        input.dependencies === false
          ? []
          : ((await getSWRV(
              getModrinthDependenciesModel(ref(version), currentLoader(context), swrvConfig),
              swrvConfig,
            )) ?? [])
      const selectedProjects = new Set([
        version.project_id,
        ...dependencies.map((dependency) => dependency.project.id),
      ])
      const artifactDependencies =
        input.dependencies === false
          ? []
          : await resolveArtifactDependencies(
              (version.files.find((file) => file.primary) ?? version.files[0])?.url,
              context,
              selectedProjects,
            )
      const versions = [
        ...getRequiredModrinthInstallVersions(version, dependencies, installedModrinth),
        ...artifactDependencies,
      ]
      files = await modsService.resolveFromMarket({
        market: MarketType.Modrinth,
        version: versions,
        instancePath: context.scope,
      })
    } else {
      if (!marketRef.file)
        throw new Error(
          `Missing fileId for curseforge:${marketRef.project}. Use curseforge:${marketRef.project}/<fileId>.`,
        )
      const file = await clientCurseforgeV1.getModFile(marketRef.project, marketRef.file)
      const dependencies =
        input.dependencies === false
          ? []
          : ((await getSWRV(
              getCurseforgeDependenciesModel(
                ref(file),
                ref(instance.runtime.minecraft),
                ref(curseforgeLoaderType(currentLoader(context)) ?? FileModLoaderType.Any),
                swrvConfig,
              ),
              swrvConfig,
            )) ?? [])
      const filesToResolve = getRequiredCurseforgeInstallFiles(
        file,
        dependencies,
        installedCurseforge,
      )
      files = await modsService.resolveFromMarket({
        market: MarketType.CurseForge,
        file: filesToResolve,
        instancePath: context.scope,
      })
      const artifactDependencies =
        input.dependencies === false
          ? []
          : await resolveArtifactDependencies(file.downloadUrl, context, new Set())
      if (artifactDependencies.length) {
        files.push(
          ...(await modsService.resolveFromMarket({
            market: MarketType.Modrinth,
            version: artifactDependencies,
            instancePath: context.scope,
          })),
        )
      }
    }
    const oldFiles = getReplacedModFiles(files, capabilities.context.mods.value)
    const manifest = await instanceInstall.stageInstanceFiles({
      path: context.scope,
      oldFiles,
      files,
    })
    return {
      files: files.map((file) => file.path),
      manifest: {
        files: manifest.files.map((file) => file.path),
        oldFiles: manifest.oldFiles.map((file) => file.path),
      },
    }
  }

  function createCommandOperations(
    context: AgentRunContext,
    vfs: Awaited<ReturnType<typeof createVfsTools>>,
    runtimeChange: AgentRuntimeChangeTracker,
  ): AgentCommandOperations {
    const diagnoseRuntimeMods = async () => {
      try {
        const modDiagnosis = (await capabilities.context.diagnoseModCompatibility({
          added: [],
          removed: [],
        })) as any
        return { modDiagnosis, guidance: getAgentModCompatibilityGuidance(modDiagnosis) }
      } catch (error) {
        return {
          modDiagnosis: {
            status: 'error',
            error: error instanceof Error ? error.message : String(error),
          },
          guidance: [
            'Mod compatibility diagnosis failed. Run `invoke_tool({ name: "mod_update_check" })` before launching.',
          ],
        }
      }
    }
    const artifactKey = { agentId: context.agentId, scope: context.scope }
    return {
      listVfs: (path) => vfs.list(path),
      readVfs: (input) => vfs.read(input.path, input.tailLines, input.offset, input.limit),
      removeVfs: vfs.remove,
      listDocuments: () => agentService.listDocuments(),
      searchDocuments: (input) => agentService.searchDocuments(input),
      readDocument: (id) => agentService.readDocument(id),
      getSystemInfo: (signal) => baseService.getSystemInfo(context.scope),
      async queryModrinth(input, signal) {
        if (input.kind === 'tags') {
          if (input.tag === 'loaders') return clientModrinthV2.getLoaderTags(signal)
          if (input.tag === 'game-versions') return clientModrinthV2.getGameVersionTags(signal)
          return clientModrinthV2.getLicenseTags(signal)
        }
        if (input.kind === 'projects') {
          return input.ids.length === 1
            ? clientModrinthV2.getProject(input.ids[0], signal)
            : clientModrinthV2.getProjects(input.ids, signal)
        }
        if (input.kind === 'versions') {
          const result =
            input.ids.length === 1
              ? clientModrinthV2.getProjectVersion(input.ids[0], signal)
              : clientModrinthV2.getProjectVersionsById(input.ids, signal)
          return decorateModrinthVersions(await result)
        }
        if (input.kind === 'versions-by-hash') {
          if (input.latest) {
            const options = {
              algorithm: input.algorithm,
              loaders: input.loaders,
              gameVersions: input.gameVersions,
            }
            const result =
              input.hashes.length === 1
                ? clientModrinthV2.getLatestProjectVersion(input.hashes[0], options, signal)
                : clientModrinthV2.getLatestVersionsFromHashes(input.hashes, options, signal)
            return decorateModrinthVersions(await result)
          }
          const result =
            input.hashes.length === 1
              ? clientModrinthV2.getProjectVersionByHash(
                  input.hashes[0],
                  { algorithm: input.algorithm, multiple: input.multiple },
                  signal,
                )
              : clientModrinthV2.getProjectVersionsByHash(input.hashes, input.algorithm, signal)
          return decorateModrinthVersions(await result)
        }
        if (input.kind === 'authenticated-user') {
          await modrinthAuthenticatedAPI.interact()
          const authenticatedUser = modrinthAuthenticatedAPI.userData.value
          if (!authenticatedUser) throw new Error('Modrinth login is required')
          return authenticatedUser
        }
        if (input.kind === 'team')
          return clientModrinthV2.getProjectTeamMembers(input.project, signal)
        if (input.related === 'projects') return clientModrinthV2.getUserProjects(input.id, signal)
        if (input.related === 'followed')
          return clientModrinthV2.getUserFollowedProjects(input.id, signal)
        if (input.related === 'collections')
          return clientModrinthV2.getCollections(input.id, signal)
        return clientModrinthV2.getUser(input.id, signal)
      },
      async mutateModrinth(input, signal) {
        const deleting =
          input.kind === 'unfollow' ||
          input.kind === 'collection-remove' ||
          input.kind === 'collection-delete'
        const detail =
          'collection' in input ? input.collection : 'project' in input ? input.project : input.name
        await confirmAgentActionForRun(
          context,
          {
            title: 'Modify Modrinth account',
            message: `Allow the agent to run ${input.kind}?`,
            details: [detail],
            confirmLabel: deleting ? 'Remove' : 'Confirm',
            destructive: deleting,
          },
          signal,
        )
        if (input.kind === 'follow') await modrinthAuthenticatedAPI.followProject(input.project)
        else if (input.kind === 'unfollow')
          await modrinthAuthenticatedAPI.unfollowProject(input.project)
        else if (input.kind === 'collection-create')
          await modrinthAuthenticatedAPI.createCollection(
            input.name,
            input.description,
            input.projects,
          )
        else if (input.kind === 'collection-add')
          await modrinthAuthenticatedAPI.addToCollection(input.collection, input.project)
        else if (input.kind === 'collection-remove')
          await modrinthAuthenticatedAPI.removeFromCollection(input.collection, input.project)
        else if (input.kind === 'collection-delete')
          await modrinthAuthenticatedAPI.deleteCollection(input.collection)
        return { ok: true, action: input.kind }
      },
      async getModrinthCategories(input, signal) {
        const categories = await clientModrinthV2.getCategoryTags(signal)
        return {
          source: 'modrinth',
          type: input.type,
          categories: categories
            .filter((category) => !input.type || category.project_type === input.type)
            .map((category) => ({
              id: category.name,
              name: category.name,
              type: category.project_type,
              group: category.header,
            })),
        }
      },
      async searchModrinth(input, signal) {
        const instance = currentInstance(context)
        const facets: string[][] = [[`project_type:${input.type}`]]
        const resolvedFilters = resolveAgentMarketFilters(instance.runtime, input)
        const gameVersion = resolvedFilters.gameVersion
        const loader =
          input.loader ??
          (input.type === 'mod' || input.type === 'modpack' ? resolvedFilters.loader : undefined)
        if (gameVersion) facets.push([`versions:${gameVersion}`])
        if (loader) facets.push([`categories:${loader}`])
        if (input.categories.length)
          facets.push(input.categories.map((category) => `categories:${category}`))
        if (input.license) facets.push([`license:${input.license}`])
        if (input.environment === 'client') {
          facets.push(
            ['client_side:optional', 'client_side:required'],
            ['server_side:optional', 'server_side:unsupported'],
          )
        } else if (input.environment === 'server') {
          facets.push(
            ['client_side:optional', 'client_side:unsupported'],
            ['server_side:optional', 'server_side:required'],
          )
        }
        const result = await clientModrinthV2.searchProjects(
          {
            query: input.query,
            facets: JSON.stringify(facets),
            index: input.index,
            limit: input.limit,
            offset: (input.page - 1) * input.limit,
          },
          signal,
        )
        const totalPages = Math.ceil(result.total_hits / input.limit)
        const projects = result.hits.map(withModrinthSearchInstallRef)
        return {
          filters: input.all ? { all: true } : { gameVersion, loader },
          total: result.total_hits,
          page: input.page,
          pageSize: input.limit,
          totalPages,
          hasNextPage: input.page < totalPages,
          projects,
          presentation: {
            type: 'market-project-list',
            source: 'modrinth',
            query: input.query,
            total: result.total_hits,
            page: input.page,
            pageSize: input.limit,
            totalPages,
            items: projects.map((project) => ({
              provider: 'modrinth',
              projectType: project.project_type,
              id: project.project_id,
              title: project.title,
              description: project.description,
              icon: project.icon_url,
              author: project.author,
              downloads: project.downloads,
              installRef: project.installRef,
            })),
          },
        }
      },
      async getModrinthVersions(input, signal) {
        const instance = currentInstance(context)
        const resolvedFilters = resolveAgentMarketFilters(instance.runtime, input)
        const gameVersion = resolvedFilters.gameVersion
        let loader = resolvedFilters.loader
        if (!input.loader && !input.all) {
          const project = await clientModrinthV2.getProject(input.project, signal).catch(() => undefined)
          if (
            project?.project_type === 'shader' ||
            project?.project_type === 'resourcepack' ||
            project?.project_type === 'datapack'
          ) {
            loader = undefined
          }
        }
        const loaders =
          loader === 'neoforge' && gameVersion === '1.20.1' && !input.loader
            ? ['neoforge', 'forge']
            : loader
              ? [loader]
              : undefined
        const versions = await clientModrinthV2.getProjectVersions(
          input.project,
          {
            gameVersions: gameVersion ? [gameVersion] : undefined,
            loaders,
            featured: input.featured,
          },
          signal,
        )
        const offset = (input.page - 1) * input.limit
        const totalPages = Math.ceil(versions.length / input.limit)
        return {
          project: input.project,
          filters: input.all ? { all: true } : { gameVersion, loader, ...(loaders && loaders.length > 1 ? { loaders } : {}) },
          total: versions.length,
          page: input.page,
          pageSize: input.limit,
          totalPages,
          hasNextPage: input.page < totalPages,
          versions: versions.slice(offset, offset + input.limit).map((version) => ({
            id: version.id,
            name: version.name,
            versionNumber: version.version_number,
            gameVersions: version.game_versions,
            loaders: version.loaders,
            installRef: `modrinth:${input.project}@${version.id}`,
          })),
        }
      },
      async getCurseforgeCategories(input, signal) {
        const categories = await clientCurseforgeV1.getCategories(signal)
        return {
          source: 'curseforge',
          classId: input.classId,
          categories: categories
            .filter(
              (category) =>
                input.classId === undefined || category.parentCategoryId === input.classId,
            )
            .sort((left, right) => (left.displayIndex ?? 0) - (right.displayIndex ?? 0))
            .map((category) => ({
              id: category.id,
              name: category.name,
              slug: category.slug,
              isClass: category.isClass,
              classId: category.classId,
              parentCategoryId: category.parentCategoryId,
            })),
        }
      },
      async queryCurseforge(input, signal) {
        if (input.kind === 'projects') {
          return input.ids.length === 1
            ? clientCurseforgeV1.getMod(input.ids[0], signal)
            : clientCurseforgeV1.getMods(input.ids, signal)
        }
        if (input.kind === 'file')
          return decorateCurseforgeFiles(
            await clientCurseforgeV1.getModFile(input.project, input.file, signal),
          )
        if (input.kind === 'files')
          return decorateCurseforgeFiles(await clientCurseforgeV1.getFiles(input.ids, signal))
        if (input.kind === 'description')
          return clientCurseforgeV1.getModDescription(input.project, signal)
        if (input.kind === 'changelog')
          return clientCurseforgeV1.getModFileChangelog(input.project, input.file, signal)
        return input.fuzzy
          ? clientCurseforgeV1.getFingerprintsFuzzyMatchesByGameId(432, input.fingerprints, signal)
          : clientCurseforgeV1.getFingerprintsMatchesByGameId(432, input.fingerprints, signal)
      },
      async searchCurseforge(input, signal) {
        const instance = currentInstance(context)
        const filters = resolveAgentMarketFilters(instance.runtime, {
          gameVersion: input.gameVersion,
          loader: input.loaders[0],
          all: input.all,
        })
        const gameVersion = filters.gameVersion
        const loaders = input.all
          ? []
          : input.loaders.length
            ? input.loaders
            : filters.loader
              ? [curseforgeLoaderName(filters.loader as AgentLoader)]
              : []
        const result = await clientCurseforgeV1.searchMods(
          {
            searchFilter: input.query || undefined,
            classId: input.classId ?? CurseforgeBuiltinClassId.mod,
            categoryId: input.category,
            slug: input.slug,
            gameVersion,
            modLoaderTypes: loaders,
            gameVersionTypeId: input.gameVersionType,
            sortField: input.sort as ModsSearchSortField | undefined,
            sortOrder: input.order,
            index: (input.page - 1) * input.limit,
            pageSize: input.limit,
          },
          signal,
        )
        const totalPages = Math.ceil(result.pagination.totalCount / input.limit)
        return {
          filters: input.all ? { all: true } : { gameVersion, loaders },
          total: result.pagination.totalCount,
          page: input.page,
          pageSize: input.limit,
          totalPages,
          hasNextPage: input.page < totalPages,
          projects: result.data,
          presentation: {
            type: 'market-project-list',
            source: 'curseforge',
            query: input.query,
            total: result.pagination.totalCount,
            page: input.page,
            pageSize: input.limit,
            totalPages,
            items: result.data.map((project) => ({
              provider: 'curseforge',
              projectType: 'mod',
              id: String(project.id),
              title: project.name,
              description: project.summary,
              icon: project.logo?.thumbnailUrl || project.logo?.url,
              author: project.authors?.map((author) => author.name).join(', '),
              downloads: project.downloadCount,
            })),
          },
        }
      },
      async getCurseforgeFiles(input, signal) {
        const instance = currentInstance(context)
        const { gameVersion, loader } = resolveAgentMarketFilters(instance.runtime, input)
        const result = await clientCurseforgeV1.getModFiles(
          {
            modId: input.project,
            gameVersion,
            modLoaderType: curseforgeLoaderType(loader),
            gameVersionTypeId: input.gameVersionType,
            index: (input.page - 1) * input.limit,
            pageSize: input.limit,
          },
          signal,
        )
        const totalPages = Math.ceil(result.pagination.totalCount / input.limit)
        return {
          project: input.project,
          filters: input.all ? { all: true } : { gameVersion, loader },
          total: result.pagination.totalCount,
          page: input.page,
          pageSize: input.limit,
          totalPages,
          hasNextPage: input.page < totalPages,
          files: result.data.map((file) => ({
            id: file.id,
            name: file.displayName,
            filename: file.fileName,
            gameVersions: file.gameVersions,
            installRef: `curseforge:${input.project}/${file.id}`,
          })),
        }
      },
      async listLoaderMetadata(input) {
        const loader = input.loader
        const minecraft = input.minecraft ?? currentInstance(context).runtime.minecraft
        const result = await loaderVersions(loader, minecraft, input.refresh)
        const rawVersions = Array.isArray(result) ? result : result.loaderVersions
        const versions =
          loader === 'neoforge' ? sortNeoForgeVersions(rawVersions as string[]) : rawVersions
        return { loader, minecraft, versions: versions.slice(0, input.limit) }
      },
      async listMinecraftMetadata(input) {
        const result = await metadata.getMinecraftVersions(input.refresh)
        const matching = input.type
          ? result.versions.filter((version) => version.type === input.type)
          : result.versions
        return {
          latest: result.latest,
          type: input.type ?? 'all',
          count: Math.min(matching.length, input.limit),
          total: matching.length,
          versions: matching.slice(0, input.limit).map((version) => ({
            id: version.id,
            type: version.type,
            releaseTime: version.releaseTime,
          })),
        }
      },
      async listLocalVersions(input) {
        if (input.refresh) await versionService.refreshVersions(true)
        const versions = await versionService.getLocalVersions()
        const entries = input.server ? versions.servers : versions.local
        return {
          kind: input.server ? 'server' : 'client',
          count: entries.length,
          versions: entries,
        }
      },
      async getLocalVersion(input) {
        const versions = await versionService.getLocalVersions()
        if (input.server) {
          const header = versions.servers.find((version) => version.id === input.id)
          if (!header) throw new Error(`Local server version not found: ${input.id}`)
          const resolved = await versionService.resolveServerVersion(input.id)
          return {
            ...header,
            resolved: {
              id: resolved.id,
              minecraftVersion: resolved.minecraftVersion,
              mainClass: resolved.mainClass,
              jar: resolved.jar,
              libraries: resolved.libraries.length,
            },
          }
        }
        const header = versions.local.find((version) => version.id === input.id)
        if (!header) throw new Error(`Local client version not found: ${input.id}`)
        const resolved = await versionService.resolveLocalVersion(input.id)
        return {
          ...header,
          resolved: {
            id: resolved.id,
            minecraftVersion: resolved.minecraftVersion,
            type: resolved.type,
            inheritances: resolved.inheritances,
            mainClass: resolved.mainClass,
            javaVersion: resolved.javaVersion,
            libraries: resolved.libraries.length,
          },
        }
      },
      async refreshLocalVersions(input) {
        if (!input.id) {
          await versionService.refreshVersions(true)
        } else if (input.server) {
          await versionService.refreshServerVersion(input.id)
        } else {
          await versionService.refreshVersion(input.id)
        }
        const versions = await versionService.getLocalVersions()
        const entries = input.server ? versions.servers : versions.local
        return {
          ok: true,
          kind: input.server ? 'server' : 'client',
          refreshed: input.id ?? 'all',
          count: entries.length,
        }
      },
      async deleteLocalVersion(input, signal) {
        const versions = await versionService.getLocalVersions()
        if (!versions.local.some((version) => version.id === input.id))
          throw new Error(`Local client version not found: ${input.id}`)
        await confirmAgentActionForRun(
          context,
          {
            title: 'Delete local version',
            message: `Delete local Minecraft version ${input.id}?`,
            details: [input.id],
            confirmLabel: 'Delete',
            destructive: true,
          },
          signal,
        )
        await versionService.deleteVersion(input.id)
        return { ok: true, deleted: input.id }
      },
      async openLocalVersion(input) {
        const opened = input.id
          ? await versionService.showVersionDirectory(input.id)
          : await versionService.showVersionsDirectory()
        return { ok: opened, version: input.id ?? null }
      },
      async getInstanceRuntime() {
        const instance = currentInstance(context)
        return {
          instance: instance.path,
          name: instance.name,
          runtime: instance.runtime,
          resolvedVersion: instance.version || null,
        }
      },
      async setInstanceRuntime(input) {
        const instance = currentInstance(context)
        const runtime: Partial<PartialRuntimeVersions> = {}
        if (input.minecraft) runtime.minecraft = input.minecraft
        if (input.loader || input.noLoader) {
          runtime.forge = ''
          runtime.neoForged = ''
          runtime.fabricLoader = ''
          runtime.quiltLoader = ''
          runtime.optifine = ''
          runtime.labyMod = ''
        }
        if (input.loader === 'forge') runtime.forge = input.loaderVersion
        else if (input.loader === 'neoforge') runtime.neoForged = input.loaderVersion
        else if (input.loader === 'fabric') runtime.fabricLoader = input.loaderVersion
        else if (input.loader === 'quilt') runtime.quiltLoader = input.loaderVersion
        const nextRuntime: PartialRuntimeVersions = { ...instance.runtime, ...runtime }
        const runtimeChanged = isAgentRuntimeCompatibilityChanged(instance.runtime, nextRuntime)
        await instanceService.editInstance({
          instancePath: context.scope,
          runtime: nextRuntime,
          version: '',
        })
        runtimeChange.pending ||= runtimeChanged
        return {
          ok: true,
          edited: ['runtime'],
          runtime: nextRuntime,
          installPending: true,
          note: 'Run `runtime_install` to install and resolve this runtime.',
        }
      },
      async discardInstanceManifest() {
        const manifest = await instanceInstall.getInstanceInstallManifest(context.scope)
        if (!manifest) return { ok: true, discarded: 0, note: 'No pending instance manifest.' }
        await confirmAgentActionForRun(context, {
          title: 'Discard instance manifest',
          message: 'Discard all staged instance file changes?',
          details: [currentInstance(context).name],
          confirmLabel: 'Discard',
          destructive: true,
        })
        await instanceInstall.discardInstanceInstallManifest(context.scope)
        return { ok: true, discarded: manifest.files.length + manifest.oldFiles.length }
      },
      async getServerStatus() {
        return capabilities.context.getServerStatus()
      },
      async installServer() {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Install server',
          message: 'Install the dedicated server build?',
          details: [instance.name],
          confirmLabel: 'Install',
        })
        return capabilities.context.installServer()
      },
      async deployServerMods(input) {
        const paths = input.compatible
          ? undefined
          : input.paths.map((path) => {
              const name = path.replace(/^\.?\/+/, '').replace(/^mods\//, '')
              const mod = capabilities.context.mods.value.find(
                (value) => value.path === path || value.fileName === name || value.modId === name,
              )
              return mod?.path ?? path
            })
        await confirmAgentActionForRun(context, {
          title: 'Deploy server mods',
          message: 'Deploy mods into the local server folder?',
          details: paths ?? ['All server-compatible enabled mods'],
          confirmLabel: 'Deploy',
        })
        return capabilities.context.deployServerMods(paths)
      },
      async startServer(input) {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Start server',
          message: 'Launch the local dedicated server?',
          details: [instance.name],
          confirmLabel: 'Start',
        })
        return capabilities.context.launchServer({ nogui: input.nogui })
      },
      async stopServer(input) {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Stop server',
          message: 'Stop the running local server?',
          details: [instance.name],
          confirmLabel: 'Stop',
          destructive: true,
        })
        await capabilities.context.killGame('server', input.force)
        return { ok: true }
      },
      async getRemoteServerStatus() {
        return capabilities.context.getRemoteServerStatus()
      },
      async testRemoteServerConnection() {
        return capabilities.context.testRemoteServerConnection()
      },
      async installRemoteServerService() {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Install remote service',
          message: 'Install the systemd service on the remote host?',
          details: [instance.name],
          confirmLabel: 'Continue',
        })
        return capabilities.context.installRemoteServerService()
      },
      async uninstallRemoteServerService() {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Uninstall remote service',
          message: 'Remove the systemd service from the remote host?',
          details: [instance.name],
          confirmLabel: 'Stop',
          destructive: true,
        })
        return capabilities.context.uninstallRemoteServerService()
      },
      async startRemoteServer() {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Start remote server',
          message: 'Start the remote server?',
          details: [instance.name],
          confirmLabel: 'Continue',
        })
        return capabilities.context.startRemoteServer()
      },
      async stopRemoteServer() {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Stop remote server',
          message: 'Stop the running remote server?',
          details: [instance.name],
          confirmLabel: 'Stop',
          destructive: true,
        })
        return capabilities.context.stopRemoteServer()
      },
      async restartRemoteServer() {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Restart remote server',
          message: 'Restart the remote server?',
          details: [instance.name],
          confirmLabel: 'Stop',
          destructive: true,
        })
        return capabilities.context.restartRemoteServer()
      },
      async selectAccount(input) {
        const account = capabilities.context.accounts.value.find(
          (value) =>
            value.id === input.ref ||
            value.username === input.ref ||
            value.profiles?.[value.selectedProfile]?.name === input.ref,
        )
        if (!account) throw new Error(`Account not found: ${input.ref}`)
        capabilities.context.selectAccount(account.id)
        return { ok: true, id: account.id, username: account.username }
      },
      async diagnoseJava() {
        const status = capabilities.context.javaStatus.value
        if (!status) return { available: false, note: 'Java status is not available yet.' }
        const selected = status.java
        return {
          available: true,
          issue: capabilities.context.javaIssue.value ?? 'none',
          noJavaFound: !!status.noJava,
          requiredMajorVersion: status.javaVersion?.majorVersion,
          compatibility: compatibilityLabel(status.compatible),
          selectedJava: selected
            ? {
                path: selected.path,
                version: selected.version,
                majorVersion: selected.majorVersion,
                valid: selected.valid,
              }
            : null,
          installedJavas: capabilities.context.javaList.value.map((java) => ({
            path: java.path,
            version: java.version,
            majorVersion: java.majorVersion,
            valid: java.valid,
          })),
        }
      },
      async listJava(input) {
        if (input.refresh) await capabilities.context.refreshJavaList(true)
        return capabilities.context.javaList.value.map((java) => ({
          path: java.path,
          version: java.version,
          majorVersion: java.majorVersion,
          arch: java.arch,
          valid: java.valid,
          selected: java.path === currentInstance(context).java,
        }))
      },
      async selectJava(input) {
        const instance = currentInstance(context)
        if (!input.path) {
          await instanceService.editInstance({ instancePath: instance.path, java: '' })
          return { ok: true, mode: 'auto' }
        }
        const java = capabilities.context.javaList.value.find((value) => value.path === input.path)
        if (!java)
          throw new Error(`Java path is not in the launcher local Java list: ${input.path}`)
        if (!java.valid) throw new Error(`Java path is invalid: ${input.path}`)
        await instanceService.editInstance({ instancePath: instance.path, java: java.path })
        return {
          ok: true,
          mode: 'manual',
          path: java.path,
          version: java.version,
          majorVersion: java.majorVersion,
          arch: java.arch,
        }
      },
      async installJava(input) {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Install Java',
          message: 'Install a compatible Java runtime for the selected instance?',
          details: [instance.name],
          confirmLabel: 'Continue',
        })
        return capabilities.context.installJava()
      },
      async checkModDependencies() {
        return capabilities.context.checkModDependencies()
      },
      async installModDependencies() {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Install mod dependencies',
          message: 'Install the missing required mod dependencies?',
          details: [instance.name],
          confirmLabel: 'Continue',
        })
        return capabilities.context.installModDependencies()
      },
      async scanUnusedMods() {
        return capabilities.context.scanUnusedMods()
      },
      async checkModUpdates(input) {
        return capabilities.context.checkModUpdates(input)
      },
      async stageModUpdates() {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Stage mod updates',
          message: 'Add the available compatible mod updates to the instance manifest?',
          details: [instance.name],
          confirmLabel: 'Continue',
        })
        return capabilities.context.stageModUpdates()
      },
      async importWorld(input) {
        const instance = currentInstance(context)
        await confirmAgentActionForRun(context, {
          title: 'Import world',
          message: 'Import this world into the selected instance?',
          details: [input.path],
          confirmLabel: 'Continue',
        })
        const importedPath = await savesService.importSave({
          instancePath: instance.path,
          path: input.path,
          saveName: input.name,
        })
        return { ok: true, importedPath }
      },
      async exportWorld(input) {
        const instance = currentInstance(context)
        const save = capabilities.context.saves.value.find(
          (value) => value.name === input.world || value.path === input.world,
        )
        if (!save) throw new Error(`World not found: ${input.world}`)
        await savesService.exportSave({
          instancePath: instance.path,
          saveName: save.name,
          destination: input.destination,
          zip: input.zip,
        })
        return { ok: true, world: save.name, destination: input.destination, zip: input.zip }
      },
      async cloneWorld(input) {
        const instance = currentInstance(context)
        const save = capabilities.context.saves.value.find(
          (value) => value.name === input.world || value.path === input.world,
        )
        if (!save) throw new Error(`World not found: ${input.world}`)
        const destination = input.destination
          ? instances.allInstances.value.find(
              (value) => value.path === input.destination || value.name === input.destination,
            )?.path
          : instance.path
        if (!destination) throw new Error(`Instance not found: ${input.destination}`)
        await savesService.cloneSave({
          srcInstancePath: instance.path,
          destInstancePath: destination,
          saveName: save.name,
          newSaveName: input.name,
        })
        return { ok: true, world: save.name, name: input.name, destination }
      },
      async linkWorldAsServer(input) {
        const instance = currentInstance(context)
        const save = capabilities.context.saves.value.find(
          (value) => value.name === input.world || value.path === input.world,
        )
        if (!save) throw new Error(`World not found: ${input.world}`)
        await savesService.linkSaveAsServerWorld({
          instancePath: instance.path,
          saveName: save.name,
        })
        return { ok: true, linked: save.name }
      },
      async diagnoseInstance() {
        return summarizeInstallInstruction(capabilities.context.installInstruction.value)
      },
      async repairInstance() {
        const instance = currentInstance(context)
        await confirmInstall(
          context,
          'Repair instance',
          'Install missing files for the selected instance?',
          instance.name,
        )
        const before = summarizeInstallInstruction(capabilities.context.installInstruction.value)
        await capabilities.context.fixInstanceInstall()
        return {
          ok: true,
          before,
          after: summarizeInstallInstruction(capabilities.context.installInstruction.value),
        }
      },
      async duplicateInstance(input) {
        const source = input.source
          ? instances.allInstances.value.find(
              (value) => value.path === input.source || value.name === input.source,
            )?.path
          : context.scope
        if (!source) throw new Error(`Instance not found: ${input.source}`)
        await confirmAgentActionForRun(context, {
          title: 'Duplicate instance',
          message: 'Duplicate this instance and its content?',
          details: [source],
          confirmLabel: 'Continue',
        })
        const path = await instanceService.duplicateInstance(source)
        return { ok: true, path, from: source, selected: false }
      },
      async grepConfig(input) {
        if (!input.pattern) throw new Error('pattern must not be empty')
        const requestedPath = String(input.path ?? '')
        if (requestedPath.startsWith('artifacts/')) {
          return agentService.grepArtifact(artifactKey, {
            path: requestedPath,
            pattern: input.pattern,
            ignoreCase: input.ignoreCase,
            offset: input.offset,
            limit: input.limit,
          })
        }
        if (requestedPath && isExtendedInstanceVfsPath(requestedPath)) {
          const normalizedPath = normalizeVfsPath(requestedPath, context.scope)
          const offset = typeof input.offset === 'number' ? Math.max(0, Math.trunc(input.offset)) : 0
          const limit =
            typeof input.limit === 'number'
              ? Math.max(1, Math.min(200, Math.trunc(input.limit)))
              : 200
          const res = await agentService.invokeDynamicTool(
            'vfs_grep',
            {
              instanceId: context.scope,
              path: normalizedPath,
              pattern: input.pattern,
              ignoreCase: input.ignoreCase,
              offset,
              limit,
            },
            { skipConfirm: true },
          )
          if (!res.ok) {
            if (res.error?.code === 'not_found') {
              return { matches: [], offset, limit, hasMore: false }
            }
            throw new Error(res.error?.message || `Failed to search ${normalizedPath}`)
          }
          const data = res.data as {
            matches?: unknown[]
            truncated?: boolean
            hasMore?: boolean
          }
          const matches = Array.isArray(data?.matches) ? data.matches : []
          return {
            matches,
            offset,
            limit,
            hasMore: Boolean(data?.hasMore ?? data?.truncated),
          }
        }
        return grepAgentInstanceFiles(input, {
          listConfigs: () => optionsService.getInstanceConfigFiles(context.scope),
          readConfig: (file) => optionsService.getInstanceConfig(context.scope, file),
          listLogs: () => logService.listLogs(context.scope),
          readLog: (file) => logService.getLogContent(context.scope, file),
          listCrashReports: () => logService.listCrashReports(context.scope),
          readCrashReport: (file) => logService.getCrashReportContent(context.scope, file),
          listServerLogs: () => logService.listServerLogs(context.scope),
          readServerLog: (file) => logService.getServerLogContent(context.scope, file),
        })
      },
      async moveResource(input) {
        const source = normalizeVfsPath(input.source, context.scope)
        const destination = normalizeVfsPath(input.destination, context.scope)
        const enabling =
          source.endsWith('.disabled') && destination === source.slice(0, -'.disabled'.length)
        const disabling = !source.endsWith('.disabled') && destination === `${source}.disabled`
        if (!enabling && !disabling)
          throw new Error('mv only supports adding or removing the .disabled suffix')
        const [kind, ...parts] = source.split('/')
        const name = parts.join('/')
        if (!name || !['mods', 'resourcepacks', 'shaderpacks'].includes(kind))
          throw new Error(`Unsupported move path: ${source}`)
        const enabled = enabling
        if (kind === 'mods') {
          const resource = capabilities.context.mods.value.find(
            (value) => value.fileName === name || value.path === name || value.path === source,
          )
          if (!resource) throw new Error(`Mod not found: ${name}`)
          const method = enabled ? modsService.enable : modsService.disable
          await method({ path: context.scope, files: [resource.path] })
        } else if (kind === 'resourcepacks') {
          const resource = capabilities.context.resourcePacks.value.find(
            (value) =>
              value.fileName === name ||
              value.path === name ||
              value.path === source ||
              value.name === name,
          )
          if (!resource) throw new Error(`Resource pack not found: ${name}`)
          if (enabled) await capabilities.context.enableResourcePack([resource])
          else await capabilities.context.disableResourcePack([resource])
        } else {
          const resource = capabilities.context.shaderPacks.value.find(
            (value) => value.fileName === name || value.path === name || value.path === source,
          )
          if (!resource) throw new Error(`Shader pack not found: ${name}`)
          capabilities.context.selectShaderPack(enabled ? resource.fileName : undefined)
        }
        return { ok: true, source, destination, enabled }
      },
      async wait(input, signal) {
        const startedAt = Date.now()
        const timeoutMs =
          input.timeoutSeconds === undefined ? undefined : input.timeoutSeconds * 1_000
        if (signal?.aborted) throw new Error('Wait aborted')
        if (input.gameProcess === undefined) {
          if (timeoutMs === undefined)
            throw new Error('A timeout is required when no game process is provided')
          await new Promise<void>((resolve, reject) => {
            const cleanup = () => signal?.removeEventListener('abort', abort)
            const timer = setTimeout(() => {
              cleanup()
              resolve()
            }, timeoutMs)
            const abort = () => {
              clearTimeout(timer)
              cleanup()
              reject(new Error('Wait aborted'))
            }
            signal?.addEventListener('abort', abort, { once: true })
          })
          return { ok: true, waitedSeconds: input.timeoutSeconds }
        }

        const pid = input.gameProcess
        let timer: ReturnType<typeof setTimeout> | undefined
        let onAbort: (() => void) | undefined
        let onExit:
          | ((event: { pid: number; code?: number; signal?: string; launchId: string }) => void)
          | undefined
        const exit = new Promise<Record<string, unknown>>((resolve) => {
          onExit = (event) => {
            if (event.pid !== pid) return
            resolve({
              ok: true,
              gameProcess: pid,
              launchId: event.launchId,
              exited: true,
              code: event.code,
              signal: event.signal,
              elapsedMs: Date.now() - startedAt,
            })
          }
          launchService.on('minecraft-exit', onExit)
        })
        try {
          const process = await launchService.getGameProcess(pid)
          if (process?.options.gameDirectory !== context.scope) {
            return {
              ok: true,
              gameProcess: pid,
              exited: true,
              found: false,
              elapsedMs: Date.now() - startedAt,
            }
          }
          const waits: Promise<Record<string, unknown>>[] = [exit]
          if (timeoutMs !== undefined) {
            waits.push(
              new Promise((resolve) => {
                timer = setTimeout(
                  () =>
                    resolve({
                      ok: true,
                      gameProcess: pid,
                      launchId: process.launchId,
                      exited: false,
                      timedOut: true,
                      elapsedMs: Date.now() - startedAt,
                    }),
                  timeoutMs,
                )
              }),
            )
          }
          if (signal) {
            waits.push(
              new Promise((_, reject) => {
                onAbort = () => reject(new Error('Wait aborted'))
                signal.addEventListener('abort', onAbort, { once: true })
              }),
            )
          }
          return await Promise.race(waits)
        } finally {
          if (timer) clearTimeout(timer)
          if (onExit) launchService.removeListener('minecraft-exit', onExit)
          if (onAbort) signal?.removeEventListener('abort', onAbort)
        }
      },
      async navigateUi(input, signal) {
        return uiHandler({ action: 'navigate', path: input.path }, signal)
      },
    }
  }

  async function createLauncherTools(context: AgentRunContext): Promise<AgentTool[]> {
    const runtimeChange = { pending: false }
    const vfs = await createVfsTools(context, runtimeChange)
    const ops = createCommandOperations(context, vfs, runtimeChange)
    const presentStagedInstall = createAgentStagedInstallPresenter()
    const stageCommand = async (commandId: string, ref: string) => {
      const payload = { ref, instance: context.scope }
      const result =
        commandId === 'mod.install'
          ? await stageModWithDependencies(payload, context)
          : await commandHost.dispatch(commandId, payload)
      return presentStagedInstall(commandId, result, context.scope)
    }
    const localTools = createLauncherDynamicTools(ops, {
      installMod: ({ ref }) => stageCommand('mod.install', ref),
      installResourcePack: ({ ref }) => stageCommand('resourcepack.install', ref),
      installShaderPack: ({ ref }) => stageCommand('shaderpack.install', ref),
      installSave: ({ ref }) => stageCommand('save.install', ref),
    })
    const catalog = createUnifiedDynamicToolCatalog(
      localTools,
      {
        listDynamicTools: (options) => agentService.listDynamicTools(options),
        invokeDynamicTool: (name, args) => agentService.invokeDynamicTool(name, args),
      },
      {
        excludeMainTools: LAUNCHER_EXCLUDED_MAIN_TOOLS,
        defaultInstanceId: context.scope,
      },
    )

    async function readVirtualResource(rawPath: string): Promise<unknown> {
      const normalized = rawPath.replace(/\/+$/, '')
      if (normalized === 'v:skills') {
        const docs = await agentService.listDocuments()
        return {
          path: 'v:skills/',
          skills: docs.map((doc) => ({
            ...doc,
            path: `v:skills/${doc.id}`,
          })),
        }
      }
      if (normalized.startsWith('v:skills/')) {
        const id = normalized.slice('v:skills/'.length)
        if (!id) throw new Error('Skill ID is required, e.g. "v:skills/shaderpack-enable".')
        return agentService.readDocument(id)
      }
      if (normalized === 'v:tools') {
        const tools = await catalog.list({ includeSchema: false })
        return {
          path: 'v:tools/',
          tools: tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            ...(tool.category ? { category: tool.category } : {}),
            mutating: !tool.readonly,
            path: `v:tools/${tool.name}`,
          })),
        }
      }
      if (normalized.startsWith('v:tools/')) {
        const name = normalized.slice('v:tools/'.length)
        if (!name) throw new Error('Tool name is required, e.g. "v:tools/modrinth_search".')
        const tool = await catalog.schema(name)
        if (!tool) {
          return {
            ok: false,
            error: { code: 'not_found', message: `Unknown tool: ${name}` },
          }
        }
        return {
          path: `v:tools/${name}`,
          name: tool.name,
          description: tool.description,
          ...(tool.category ? { category: tool.category } : {}),
          mutating: !tool.readonly,
          inputSchema: tool.inputSchema ?? { type: 'object', properties: {} },
        }
      }
      if (normalized === 'v:system') {
        return baseService.getSystemInfo(context.scope)
      }
      if (normalized === 'v:instances') {
        return {
          selected: instances.selectedInstance.value,
          instances: instances.allInstances.value.map((inst) => ({
            path: inst.path,
            name: inst.name,
            runtime: inst.runtime,
            author: inst.author,
            description: inst.description,
          })),
        }
      }
      if (normalized === 'v:accounts') {
        return {
          selectedId: user.userProfile.value?.id ?? null,
          accounts: user.users.value.map((account) => ({
            id: account.id,
            username: account.username,
            authority: account.authority,
            selectedProfile: account.selectedProfile,
          })),
        }
      }
      if (normalized === 'v:java') {
        return ops.listJava({ refresh: false })
      }
      if (normalized === 'v:versions') {
        return ops.listLocalVersions({ server: false, refresh: false })
      }
      if (normalized.startsWith('v:versions/')) {
        const id = normalized.slice('v:versions/'.length)
        if (!id) throw new Error('Version ID is required, e.g. "v:versions/1.21.1".')
        return ops.getLocalVersion({ id, server: false })
      }
      if (normalized === 'v:manifest') {
        const manifest = await instanceInstall.watchInstanceInstall(context.scope)
        return manifest
      }
      if (normalized === 'v:server') {
        return ops.getServerStatus()
      }
      if (normalized === 'v:remote') {
        return ops.getRemoteServerStatus()
      }
      if (normalized === 'v:processes') {
        return (await launchService.getGameProcesses()).filter(
          (process) => process.options.gameDirectory === context.scope,
        )
      }
      throw new Error(
        `Unknown virtual resource: ${rawPath}. Supported: v:skills/, v:skills/<id>, v:tools/, v:tools/<name>, v:system, v:instances, v:accounts, v:java, v:versions, v:versions/<id>, v:manifest, v:server, v:remote, v:processes.`,
      )
    }

    const readTool: AgentTool = {
      name: 'read',
      label: 'Read',
      description: `Read an instance VFS file, list an instance VFS directory, or read a virtual resource (v:skills/, v:skills/<id>, v:tools/, v:tools/<name>, v:system, v:instances, v:accounts, v:java, v:versions, v:versions/<id>, v:manifest, v:server, v:remote, v:processes). Auto-detects directories vs files. Resource directories (mods, resourcepacks, shaderpacks) return at most ${RESOURCE_LIST_LIMIT} entries per page; use offset to paginate.`,
      parameters: Schema.Object({
        path: Schema.String({
          description:
            'Relative instance VFS path (e.g. ".", "mods", "instance.json", "config/iris.properties", "logs/latest.log", "artifacts/...") or virtual resource URI (e.g. "v:skills/", "v:tools/", "v:system").',
        }),
        offset: Schema.Optional(
          Schema.Number({
            description:
              'Pagination offset (entry index for resource directories, or character offset for artifacts).',
          }),
        ),
        limit: Schema.Optional(
          Schema.Number({
            description: 'Character limit for artifact reads.',
          }),
        ),
        tailLines: Schema.Optional(
          Schema.Number({
            description: 'Number of trailing lines to read for log files (default 200, max 2000).',
          }),
        ),
      }),
      executionMode: 'parallel',
      async execute(_id, args: any) {
        const rawPath = String(args?.path ?? '.')
        if (rawPath.startsWith('v:')) {
          return textResult(await readVirtualResource(rawPath))
        }
        if (isVfsDirectoryPath(rawPath)) {
          return textResult(await vfs.list(rawPath, args?.offset))
        }
        return textResult(await vfs.read(rawPath, args?.tailLines, args?.offset, args?.limit))
      },
    }

    const writeTool: AgentTool = {
      name: 'write',
      label: 'Write',
      description:
        'Create or edit an allowlisted instance VFS file (config/*, kubejs/*, defaultconfigs/*, scripts/*, datapacks/*, optionsshaders.txt, server/*, remote/server/*) or allowlisted non-runtime fields in instance.json. Read first and pass its returned revision as baseRevision. Provide content for a full rewrite, or replacements for sequential exact literal search/replace edits (first match by default unless all=true).',
      parameters: Schema.Object({
        path: Schema.String({
          description:
            'Relative instance VFS path, e.g. "instance.json", "config/iris.properties", "kubejs/server_scripts/recipes.js", "defaultconfigs/example.toml", "optionsshaders.txt", "server/server.properties".',
        }),
        baseRevision: Schema.Union([Schema.String(), Schema.Null()], {
          description: 'Revision returned by read, or null only when creating a new file.',
        }),
        create: Schema.Optional(
          Schema.Boolean({ description: 'Set true only to create a missing config file.' }),
        ),
        content: Schema.Optional(
          Schema.String({
            description: 'Complete replacement content. Mutually exclusive with replacements.',
          }),
        ),
        replacements: Schema.Optional(
          Schema.Array(
            Schema.Object({
              match: Schema.String({
                description: 'Exact literal text to find in the current file content.',
              }),
              replace: Schema.String({ description: 'Literal replacement text.' }),
              all: Schema.Optional(
                Schema.Boolean({
                  description:
                    'Replace every occurrence. Defaults to false (first occurrence only).',
                }),
              ),
            }),
            { description: 'Sequential exact literal edits. Mutually exclusive with content.' },
          ),
        ),
      }),
      executionMode: 'sequential',
      async execute(_id, args: any) {
        return textResult(await vfs.write(args))
      },
    }

    const searchTool: AgentTool = {
      name: 'search',
      label: 'Search',
      description:
        'Search instance VFS files (config/*, kubejs/*, defaultconfigs/*, scripts/*, datapacks/*, logs, crash-reports, or returned artifacts/... paths), built-in skills (path: "v:skills"), or dynamic tools (path: "v:tools").',
      parameters: Schema.Object({
        query: Schema.String({
          minLength: 1,
          description: 'Search pattern (for VFS grep) or keywords (for v:skills / v:tools).',
        }),
        path: Schema.Optional(
          Schema.String({
            description:
              'Search scope: "v:skills" to search built-in skills, "v:tools" to filter dynamic tools, or a relative instance VFS path (e.g. "config", "kubejs", "defaultconfigs", "scripts", "datapacks", "logs", "artifacts/..."). Defaults to instance config/VFS.',
          }),
        ),
        prefix: Schema.Optional(
          Schema.String({
            description: 'Optional tool name prefix filter when path is "v:tools".',
          }),
        ),
        ignoreCase: Schema.Optional(
          Schema.Boolean({ description: 'Case-insensitive match for VFS grep (default false).' }),
        ),
        offset: Schema.Optional(Schema.Integer({ minimum: 0 })),
        limit: Schema.Optional(Schema.Integer({ minimum: 1, maximum: 500 })),
      }),
      executionMode: 'parallel',
      async execute(_id, args: any, signal) {
        const rawPath = typeof args?.path === 'string' ? args.path.replace(/\/+$/, '') : undefined
        const query = String(args?.query ?? '')
        if (rawPath === 'v:skills') {
          const limit =
            typeof args?.limit === 'number'
              ? Math.max(1, Math.min(25, Math.floor(args.limit)))
              : 10
          const results = await agentService.searchDocuments({ query, limit })
          return textResult({
            path: 'v:skills',
            query,
            results: results.map((doc) => ({
              ...doc,
              path: `v:skills/${doc.id}`,
            })),
          })
        }
        if (rawPath === 'v:tools') {
          const allTools = await catalog.list({
            prefix: typeof args?.prefix === 'string' ? args.prefix : undefined,
            query,
            includeSchema: false,
          })
          const limit =
            typeof args?.limit === 'number'
              ? Math.max(1, Math.min(200, Math.floor(args.limit)))
              : 30
          const tools = allTools.slice(0, limit)
          return textResult({
            path: 'v:tools',
            query,
            total: allTools.length,
            tools: tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              ...(tool.category ? { category: tool.category } : {}),
              mutating: !tool.readonly,
              path: `v:tools/${tool.name}`,
            })),
          })
        }
        return textResult(
          await ops.grepConfig(
            {
              pattern: query,
              path: rawPath,
              ignoreCase: Boolean(args?.ignoreCase),
              offset: typeof args?.offset === 'number' ? args.offset : undefined,
              limit: typeof args?.limit === 'number' ? args.limit : undefined,
            },
            signal,
          ),
        )
      },
    }

    const invokeTool: AgentTool = {
      name: 'invoke_tool',
      label: 'Invoke Launcher Tool',
      description:
        'Execute a dynamic XMCL launcher tool by exact name with typed JSON arguments. Discover tools via read("v:tools/") or search({ path: "v:tools", query }), and inspect exact schemas via read("v:tools/<name>"). Invalid arguments return the exact JSON schema for immediate self-correction.',
      parameters: Schema.Object({
        name: Schema.String({
          minLength: 1,
          description: 'Exact dynamic tool name from v:tools/.',
        }),
        args: Schema.Optional(
          Schema.Record(Schema.String(), Schema.Unknown(), {
            description: 'Typed JSON arguments object matching the tool schema.',
          }),
        ),
      }),
      executionMode: 'sequential',
      async execute(_id, rawInput: any, signal) {
        const input = (rawInput ?? {}) as {
          name?: string
          args?: Record<string, unknown>
        }
        if (!input.name) {
          return textResult({
            ok: false,
            error: {
              code: 'validation',
              message:
                'Field "name" is required. Discover available tools with read({ path: "v:tools/" }) or search({ path: "v:tools", query: "..." }).',
            },
          })
        }
        const result = await catalog.invoke(input.name, input.args ?? {}, signal)
        return textResult(result)
      },
    }

    return [readTool, writeTool, searchTool, invokeTool]
  }

  return { createLauncherTools }
}

export function useCssAgentToolFactory() {
  const themeService = useService(ThemeServiceKey)
  const instances = injection(kInstances)
  const user = injection(kUserContext)
  const router = useRouter()
  const uiHandler = createAgentUiHandler({
    router,
    selectedInstance: instances.selectedInstance,
    instances: instances.allInstances,
    selectAccount: user.select,
    confirm: requestAgentConfirmation,
  })

  const uiTool: AgentTool = {
    name: 'ui',
    label: 'Launcher UI',
    description: 'Inspect the XMCL user interface for CSS selectors and computed styles.',
    parameters: actionObjectSchema(
      ['query_dom', 'get_computed_style', 'get_dom_outline'],
      {
        selector: {
          type: 'string',
          description:
            'CSS selector. Required for query_dom and get_computed_style; optional for get_dom_outline.',
        },
        limit: { type: 'number', description: 'Max elements for query_dom (1-50).' },
        properties: {
          type: 'array',
          items: { type: 'string' },
          description: 'CSS properties for get_computed_style.',
        },
        maxDepth: { type: 'number', description: 'Tree depth for get_dom_outline (1-8).' },
      },
      'Which UI inspection to run.',
    ),
    executionMode: 'parallel',
    async execute(_id, input, signal) {
      return textResult(await uiHandler(input as any, signal))
    },
  }

  async function createCssTools() {
    return [
      {
        name: 'get_custom_css',
        label: 'Read custom CSS',
        description: 'Read the current global custom CSS and enabled state.',
        parameters: Schema.Object({}),
        executionMode: 'parallel',
        async execute() {
          const [css, theme] = await Promise.all([
            themeService.getCustomCss(),
            themeService.getCurrentTheme(),
          ])
          return textResult({ css, enabled: !!theme?.settings?.customCssEnabled })
        },
      },
      {
        name: 'set_custom_css',
        label: 'Write custom CSS',
        description: 'Replace the complete global custom CSS document.',
        parameters: Schema.Object({ css: Schema.String() }),
        executionMode: 'sequential',
        async execute(_id: string, args: any) {
          await themeService.setCustomCss(args.css)
          return textResult({ ok: true, length: args.css.length })
        },
      },
      {
        name: 'set_custom_css_enabled',
        label: 'Enable custom CSS',
        description: 'Enable or disable global custom CSS.',
        parameters: Schema.Object({ enabled: Schema.Boolean() }),
        executionMode: 'sequential',
        async execute(_id: string, args: any) {
          const current = (await themeService.getCurrentTheme()) ?? {
            ui: 'keystone',
            version: 1,
            assets: {},
            settings: {},
          }
          await themeService.setCurrentTheme({
            ...current,
            settings: { ...current.settings, customCssEnabled: args.enabled },
          })
          return textResult({ ok: true, enabled: args.enabled })
        },
      },
      uiTool,
    ] as AgentTool[]
  }

  return { createCssTools }
}
