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
            `Non-editable instance.json field(s): ${disallowed.join(', ')}. Use invoke_tool({ name: "instances_edit" }) for Minecraft/loader runtime changes.`,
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
      async queryModrinth(input) {
        if (input.kind === 'authenticated-user') {
          await modrinthAuthenticatedAPI.interact()
          const authenticatedUser = modrinthAuthenticatedAPI.userData.value
          if (!authenticatedUser) throw new Error('Modrinth login is required')
          return authenticatedUser
        }
        throw new Error(`Unsupported Modrinth query: ${String((input as { kind?: unknown }).kind)}`)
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
      async getServerStatus() {
        return capabilities.context.getServerStatus()
      },
      async getRemoteServerStatus() {
        return capabilities.context.getRemoteServerStatus()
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
      async navigateUi(input, signal) {
        return uiHandler({ action: 'navigate', path: input.path }, signal)
      },
    }
  }

  async function createLauncherTools(context: AgentRunContext): Promise<AgentTool[]> {
    const runtimeChange = { pending: false }
    const vfs = await createVfsTools(context, runtimeChange)
    const ops = createCommandOperations(context, vfs, runtimeChange)
    const localTools = createLauncherDynamicTools(ops)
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
