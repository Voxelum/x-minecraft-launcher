import {
  agentError,
  failure,
  success,
  VirtualPathSchema,
  type CommandResult,
  type InstanceId,
  type TaskId,
  asChangeId,
  asContentHash,
  asInstanceId,
  asTaskId,
} from '@xmcl/runtime-api'
import type { ZodType } from 'zod'
import { HttpFetchError } from './httpFetch'
import type { LauncherPort } from './port'
import {
  clientDiagnoseSchema,
  clientLogsSearchSchema,
  curseforgeFilesSchema,
  curseforgeSearchSchema,
  customCssSetSchema,
  dedicatedServerAdvanceSchema,
  dedicatedServerCancelSchema,
  dedicatedServerCatalogSchema,
  dedicatedServerConsoleCommandSchema,
  dedicatedServerConsoleReadSchema,
  dedicatedServerCreateSchema,
  dedicatedServerDeployInstanceSchema,
  dedicatedServerDiagnosticsReadSchema,
  dedicatedServerGetSchema,
  dedicatedServerListSchema,
  dedicatedServerStartSchema,
  dedicatedServerStopSchema,
  dedicatedServerUpdateSchema,
  dedicatedServerWorldDownloadSchema,
  dedicatedServerWorldResetSchema,
  fetchSchema,
  gameWaitSchema,
  importModpackSchema,
  installApplySchema,
  installPlanSchema,
  installStageSchema,
  instanceDiagnoseSchema,
  instanceOnlySchema,
  instanceRepairSchema,
  instancesCreateSchema,
  instancesDeleteSchema,
  instancesEditSchema,
  javaDiagnoseSchema,
  javaInstallSchema,
  launchEvidenceReadSchema,
  launchSchema,
  logsReadSchema,
  modDependenciesCheckSchema,
  modDependenciesInstallSchema,
  modInspectSchema,
  modsDiagnoseSchema,
  modUnusedScanSchema,
  modUpdateCheckSchema,
  modUpdateStageSchema,
  modrinthSearchSchema,
  modrinthVersionsSchema,
  noInputSchema,
  parseInput,
  processStopSchema,
  remoteConsoleCommandSchema,
  remoteDeploySchema,
  remoteFileReadSchema,
  remoteFileWriteSchema,
  remoteLogsReadSchema,
  remoteServiceSchema,
  remoteStatusSchema,
  remoteTestSchema,
  resourceToggleSchema,
  runtimeInstallSchema,
  serverConsoleCommandSchema,
  serverDiagnoseSchema,
  serverLogsSearchSchema,
  serverModInspectSchema,
  serverModsDeploySchema,
  serverStartSchema,
  serverStopSchema,
  serverWaitReadySchema,
  serverWorldBackupSchema,
  taskIdSchema,
  versionDeleteSchema,
  versionMetadataSchema,
  versionOpenSchema,
  versionRefreshSchema,
  vfsDeleteSchema,
  vfsGrepSchema,
  vfsListSchema,
  vfsReadSchema,
  vfsRmSchema,
  vfsRollbackSchema,
  vfsWriteSchema,
  worldLinkServerSchema,
  worldsCloneSchema,
  worldsExportSchema,
  worldsImportSchema,
  multiplayerLogsReadSchema,
  multiplayerNetworkDiagnosticsSchema,
  multiplayerStatusSchema,
} from './schemas'
import { studioCommands, type RenderModelPreviewFn } from './studioCommands'
import { TaskBook } from './tasks'
import {
  grepVirtualFiles,
  listVirtualDirectory,
  readVirtualFile,
  deleteVirtualFile,
  rollbackChange,
  writeVirtualFile,
} from './vfs'

export interface ControlDeps {
  port: LauncherPort
  changesRoot: string
  tasks: TaskBook
  signal: AbortSignal
  renderModelPreview?: RenderModelPreviewFn
}

export interface AgentCommand {
  name: string
  description: string
  inputSchema: ZodType
  run(raw: unknown, deps: ControlDeps): Promise<CommandResult<unknown>>
}

function caught(error: unknown) {
  if (error instanceof HttpFetchError) {
    return error.agentError
  }
  const record =
    error && typeof error === 'object'
      ? (error as { code?: unknown; retryable?: unknown })
      : {}
  const code = record.code === 'not_found' || record.code === 'denied' || record.code === 'conflict' || record.code === 'validation'
    ? record.code
    : 'unavailable'
  return agentError(code, error instanceof Error ? error.message : String(error), {
    retryable: record.retryable === true || code === 'unavailable',
  })
}

function scoped(deps: ControlDeps, instanceId: InstanceId) {
  const root = deps.port.instanceRoot(instanceId)
  if (!root)
    return agentError('not_found', 'Instance directory is not available', { retryable: false })
  return { root }
}

function unsafePath(raw: unknown) {
  if (!raw || typeof raw !== 'object' || !('path' in raw)) return undefined
  const path = (raw as { path?: unknown }).path
  if (typeof path !== 'string' || VirtualPathSchema.safeParse(path).success) return undefined
  return agentError(
    'denied',
    'Invalid virtual path. Use a relative path such as kubejs/startup_scripts/marker.js, with no leading slash, no "./" prefix, and no "." or ".." segments.',
    { retryable: false },
  )
}

const DEFAULT_TASK_WAIT_MS = 30_000

async function runLongRunningTask(
  deps: ControlDeps,
  work: (signal: AbortSignal) => Promise<unknown>,
  timeoutMs = DEFAULT_TASK_WAIT_MS,
): Promise<CommandResult<Record<string, unknown>>> {
  const taskId = deps.tasks.start((signal) => work(AbortSignal.any([signal, deps.signal])))
  const view = await deps.tasks.wait(taskId, timeoutMs, deps.signal)
  if (!view) {
    return success({ taskId })
  }
  if (view.state === 'running') {
    return success({ ...view, timedOut: timeoutMs > 0 })
  }
  return success({ ...view })
}

export const agentCommands: readonly AgentCommand[] = [
  {
    name: 'capabilities',
    description:
      'Report whether this server pushes events, and list the tool names.',
    inputSchema: noInputSchema,
    async run(raw, deps) {
      const input = parseInput('capabilities', noInputSchema, raw)
      if (!input.ok) return input.result
      return success({
        protocol: 'xmcl-agent-control/1',
        pushes: false,
        poll: ['task_status', 'task_cancel'],
        tools: agentCommands.map((command) => command.name),
      })
    },
  },
  {
    name: 'instances_list',
    description:
      'List instances the launcher can see. Each entry includes minecraft, fabricLoader, forge, quiltLoader, neoForged, and the resolved version id.',
    inputSchema: noInputSchema,
    async run(raw, deps) {
      const input = parseInput('instances_list', noInputSchema, raw)
      if (!input.ok) return input.result
      return success({ instances: await deps.port.listInstances() })
    },
  },
  {
    name: 'instances_create',
    description:
      'Create a managed instance. Set minecraft to a version such as "1.20.1" and fabricLoader to a concrete version such as "0.16.14", or "latest". "latest" is resolved to the current stable loader and that version is what gets stored. The fields are not named version or loader.',
    inputSchema: instancesCreateSchema,
    async run(raw, deps) {
      const input = parseInput('instances_create', instancesCreateSchema, raw)
      if (!input.ok) return input.result
      let created
      try {
        created = await deps.port.createInstance(input.data)
      } catch (error) {
        return failure(caught(error))
      }
      return success({
        ...created,
        ...(created.minecraft
          ? {}
          : {
              hint: 'minecraft is empty, so runtime_install uses the launcher default version. Delete this instance and create it again with minecraft and fabricLoader.',
            }),
      })
    },
  },
  {
    name: 'instances_edit',
    description:
      'Update an existing instance name, Minecraft version, mod loader versions ("latest" resolves to the concrete version, empty string "" clears a loader), Java executable path, or JVM memory limits.',
    inputSchema: instancesEditSchema,
    async run(raw, deps) {
      const input = parseInput('instances_edit', instancesEditSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.editInstance) {
        return failure(
          agentError('unavailable', 'Instance editing is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(
          await deps.port.editInstance({
            ...input.data,
            instanceId: id,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'instances_duplicate',
    description: 'Duplicate an existing instance (copies configuration and files into a new managed instance).',
    inputSchema: instanceOnlySchema,
    async run(raw, deps) {
      const input = parseInput('instances_duplicate', instanceOnlySchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.duplicateInstance) {
        return failure(
          agentError('unavailable', 'Instance duplication is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(await deps.port.duplicateInstance(id))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'instances_delete',
    description:
      'Remove an instance. deleteFiles defaults to true and deletes the instance directory, so a mistaken create can be cleaned up.',
    inputSchema: instancesDeleteSchema,
    async run(raw, deps) {
      const input = parseInput('instances_delete', instancesDeleteSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      try {
        await deps.port.deleteInstance(id, input.data.deleteFiles ?? true)
      } catch (error) {
        return failure(caught(error))
      }
      return success({ deleted: id, deleteFiles: input.data.deleteFiles ?? true })
    },
  },
  {
    name: 'vfs_list',
    description:
      'List one directory inside an instance. Symlinks are reported and not followed. With no path, the instance directory is listed. libraries, versions, assets, and jre are omitted.',
    inputSchema: vfsListSchema,
    async run(raw, deps) {
      const blocked = unsafePath(raw)
      if (blocked) return failure(blocked)
      const input = parseInput('vfs_list', vfsListSchema, raw)
      if (!input.ok) return input.result
      const scope = scoped(deps, asInstanceId(input.data.instanceId))
      if ('code' in scope) return failure(scope)
      const path = input.data.path ? VirtualPathSchema.safeParse(input.data.path) : undefined
      if (path && !path.success)
        return failure(agentError('validation', 'Invalid virtual path', { retryable: true }))
      return listVirtualDirectory(
        {
          instanceRoot: scope.root,
          instanceId: asInstanceId(input.data.instanceId),
          virtualPath: path?.success ? path.data : undefined,
          changesRoot: deps.changesRoot,
        },
        input.data.offset,
        input.data.limit,
      )
    },
  },
  {
    name: 'vfs_read',
    description: 'Read a bounded slice of a text file and return its sha256.',
    inputSchema: vfsReadSchema,
    async run(raw, deps) {
      const blocked = unsafePath(raw)
      if (blocked) return failure(blocked)
      const input = parseInput('vfs_read', vfsReadSchema, raw)
      if (!input.ok) return input.result
      const path = VirtualPathSchema.safeParse(input.data.path)
      if (!path.success)
        return failure(agentError('denied', 'Invalid virtual path', { retryable: false }))
      const scope = scoped(deps, asInstanceId(input.data.instanceId))
      if ('code' in scope) return failure(scope)
      return readVirtualFile(
        {
          instanceRoot: scope.root,
          instanceId: asInstanceId(input.data.instanceId),
          virtualPath: path.data,
          changesRoot: deps.changesRoot,
        },
        input.data.offset,
        input.data.limit,
      )
    },
  },
  {
    name: 'vfs_grep',
    description: 'Search instance text files with a bounded regular expression.',
    inputSchema: vfsGrepSchema,
    async run(raw, deps) {
      const blocked = unsafePath(raw)
      if (blocked) return failure(blocked)
      const input = parseInput('vfs_grep', vfsGrepSchema, raw)
      if (!input.ok) return input.result
      const scope = scoped(deps, asInstanceId(input.data.instanceId))
      if ('code' in scope) return failure(scope)
      const path = input.data.path ? VirtualPathSchema.safeParse(input.data.path) : undefined
      if (path && !path.success)
        return failure(agentError('validation', 'Invalid virtual path', { retryable: true }))
      return grepVirtualFiles({
        instanceRoot: scope.root,
        pattern: input.data.pattern,
        path: path?.success ? path.data : undefined,
        ignoreCase: input.data.ignoreCase,
        offset: input.data.offset,
        limit: input.data.limit,
      })
    },
  },
  {
    name: 'vfs_write',
    description:
      'Create or edit a text file, then return a changeId. kind "content" plus expectedHash null creates the file and missing parent directories such as kubejs/startup_scripts before the first launch; content is the full text. kind "content" plus expectedHash from vfs_read replaces the whole file. kind "replacements" requires that hash and replacements: [{ match, replace, all? }], where match is exact text, not a regular expression.',
    inputSchema: vfsWriteSchema,
    async run(raw, deps) {
      const blocked = unsafePath(raw)
      if (blocked) return failure(blocked)
      const input = parseInput('vfs_write', vfsWriteSchema, raw)
      if (!input.ok) return input.result
      const path = VirtualPathSchema.safeParse(input.data.path)
      if (!path.success)
        return failure(agentError('denied', 'Invalid virtual path', { retryable: false }))
      const scope = scoped(deps, asInstanceId(input.data.instanceId))
      if ('code' in scope) return failure(scope)
      const hash =
        input.data.expectedHash === null ? null : asContentHash(input.data.expectedHash.toLowerCase())
      const write =
        input.data.kind === 'content'
          ? {
              kind: 'content' as const,
              expectedHash: hash,
              content: input.data.content ?? '',
              validate: input.data.validate,
            }
          : {
              kind: 'replacements' as const,
              expectedHash: hash as NonNullable<typeof hash>,
              replacements: input.data.replacements ?? [],
              validate: input.data.validate,
            }
      return writeVirtualFile(
        {
          instanceRoot: scope.root,
          instanceId: asInstanceId(input.data.instanceId),
          virtualPath: path.data,
          changesRoot: deps.changesRoot,
          signal: deps.signal,
        },
        write,
      )
    },
  },
  {
    name: 'vfs_rollback',
    description: 'Restore a file to the bytes recorded for a changeId.',
    inputSchema: vfsRollbackSchema,
    async run(raw, deps) {
      const input = parseInput('vfs_rollback', vfsRollbackSchema, raw)
      if (!input.ok) return input.result
      const scope = scoped(deps, asInstanceId(input.data.instanceId))
      if ('code' in scope) return failure(scope)
      return rollbackChange({
        instanceRoot: scope.root,
        instanceId: asInstanceId(input.data.instanceId),
        changeId: asChangeId(input.data.changeId),
        changesRoot: deps.changesRoot,
      })
    },
  },
  {
    name: 'vfs_delete',
    description: 'Delete one text file inside the instance when expectedHash still matches.',
    inputSchema: vfsDeleteSchema,
    async run(raw, deps) {
      const blocked = unsafePath(raw)
      if (blocked) return failure(blocked)
      const input = parseInput('vfs_delete', vfsDeleteSchema, raw)
      if (!input.ok) return input.result
      const path = VirtualPathSchema.safeParse(input.data.path)
      if (!path.success)
        return failure(agentError('denied', 'Invalid virtual path', { retryable: false }))
      const scope = scoped(deps, asInstanceId(input.data.instanceId))
      if ('code' in scope) return failure(scope)
      return deleteVirtualFile(
        {
          instanceRoot: scope.root,
          instanceId: asInstanceId(input.data.instanceId),
          virtualPath: path.data,
          changesRoot: deps.changesRoot,
          signal: deps.signal,
        },
        asContentHash(input.data.expectedHash),
      )
    },
  },
  {
    name: 'vfs_rm',
    description:
      'Remove an instance file or world: mods/<file>, resourcepacks/<file>, and shaderpacks/<file> stage removal into the install manifest (no immediate deletion); saves/<name>, logs/<name>, crash-reports/<name>, and config|kubejs|defaultconfigs|scripts|datapacks|server/<rel> delete directly.',
    inputSchema: vfsRmSchema,
    async run(raw, deps) {
      const blocked = unsafePath(raw)
      if (blocked) return failure(blocked)
      const input = parseInput('vfs_rm', vfsRmSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.vfsRm) {
        return failure(
          agentError('unavailable', 'VFS removal is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      if (input.data.instanceId) {
        const scope = scoped(deps, asInstanceId(input.data.instanceId))
        if ('code' in scope) return failure(scope)
      }
      try {
        return success(
          await deps.port.vfsRm({
            instanceId: input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined,
            path: input.data.path,
            changesRoot: deps.changesRoot,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'fetch',
    description:
      'Perform an HTTPS request to allowlisted Minecraft/modding API hosts (api.modrinth.com, api.curseforge.com, launchermeta.mojang.com, piston-meta.mojang.com, piston-data.mojang.com, meta.fabricmc.net, meta.quiltmc.org, maven.neoforged.net, files.minecraftforge.net). Launcher credentials (CurseForge API key, Modrinth OAuth) are injected automatically by the host.',
    inputSchema: fetchSchema,
    async run(raw, deps) {
      const input = parseInput('fetch', fetchSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.httpFetch) {
        return failure(
          agentError('unavailable', 'Allowlisted HTTP fetch is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(
          await deps.port.httpFetch({
            url: input.data.url,
            method: input.data.method,
            headers: input.data.headers,
            body: input.data.body,
            timeoutMs: input.data.timeoutMs,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'accounts_list',
    description:
      'List accounts the launcher can already launch. The account with launchWillUse true is used when launch omits user. Pass accounts[].id as launch.user. This does not log in and does not return tokens. The word offline is an authority alias, not an account id.',
    inputSchema: noInputSchema,
    async run(raw, deps) {
      const input = parseInput('accounts_list', noInputSchema, raw)
      if (!input.ok) return input.result
      const accounts = await deps.port.listAccounts()
      return success({
        accounts,
        launchWillUse: accounts.find((account) => account.launchWillUse)?.id ?? null,
      })
    },
  },
  {
    name: 'modrinth_search',
    description:
      'Search Modrinth for projects (mods by default, or pass projectType: "resourcepack" | "shader" | "modpack" | "datapack"). Pass instanceId so results match that instance Minecraft version and (for mods/modpacks) loader. Each hit.best.ref is a modrinth:<projectId>@<versionId> ready for install_plan. Nothing is downloaded.',
    inputSchema: modrinthSearchSchema,
    async run(raw, deps) {
      const input = parseInput('modrinth_search', modrinthSearchSchema, raw)
      if (!input.ok) return input.result
      if (input.data.instanceId) {
        const scope = scoped(deps, asInstanceId(input.data.instanceId))
        if ('code' in scope) return failure(scope)
      }
      try {
        return success(
          await deps.port.searchModrinth({
            ...input.data,
            instanceId: input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'modrinth_versions',
    description:
      'List Modrinth versions for a project id or slug. With instanceId, versions are filtered to that Minecraft version and (for mods/modpacks; skipped for shaders, resource packs, and datapacks) loader. Each version.ref is ready for install_plan.',
    inputSchema: modrinthVersionsSchema,
    async run(raw, deps) {
      const input = parseInput('modrinth_versions', modrinthVersionsSchema, raw)
      if (!input.ok) return input.result
      if (input.data.instanceId) {
        const scope = scoped(deps, asInstanceId(input.data.instanceId))
        if ('code' in scope) return failure(scope)
      }
      try {
        return success(
          await deps.port.listModrinthVersions({
            ...input.data,
            instanceId: input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'curseforge_search',
    description:
      'Search CurseForge for projects (classId 6 = Mods by default; 12 Resource Packs, 17 Worlds, 4471 Modpacks, 6552 Shaders). Pass instanceId to filter by Minecraft version and (for mods) loader. Each file.ref is curseforge:<projectId>/<fileId> ready for install_plan / install_stage.',
    inputSchema: curseforgeSearchSchema,
    async run(raw, deps) {
      const input = parseInput('curseforge_search', curseforgeSearchSchema, raw)
      if (!input.ok) return input.result
      if (input.data.instanceId) {
        const scope = scoped(deps, asInstanceId(input.data.instanceId))
        if ('code' in scope) return failure(scope)
      }
      if (!deps.port.searchCurseforge) {
        return failure(
          agentError('unavailable', 'CurseForge search is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(
          await deps.port.searchCurseforge({
            ...input.data,
            instanceId: input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'curseforge_files',
    description:
      'List CurseForge files for a projectId. With instanceId, filters by Minecraft version and (for mods) loader. Each file.ref is curseforge:<projectId>/<fileId> ready for install_plan / install_stage.',
    inputSchema: curseforgeFilesSchema,
    async run(raw, deps) {
      const input = parseInput('curseforge_files', curseforgeFilesSchema, raw)
      if (!input.ok) return input.result
      if (input.data.instanceId) {
        const scope = scoped(deps, asInstanceId(input.data.instanceId))
        if ('code' in scope) return failure(scope)
      }
      if (!deps.port.listCurseforgeFiles) {
        return failure(
          agentError('unavailable', 'CurseForge file listing is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(
          await deps.port.listCurseforgeFiles({
            ...input.data,
            instanceId: input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'install_plan',
    description:
      'Inspect one market version against this instance. ref comes from modrinth_search hit.best.ref or modrinth_versions version.ref, shaped modrinth:<projectId>@<versionId>. Returns required, optional, incompatible, and embedded dependencies. Nothing is downloaded.',
    inputSchema: installPlanSchema,
    async run(raw, deps) {
      const input = parseInput('install_plan', installPlanSchema, raw)
      if (!input.ok) return input.result
      const scope = scoped(deps, asInstanceId(input.data.instanceId))
      if ('code' in scope) return failure(scope)
      return success(
        await deps.port.planMarket({
          instanceId: asInstanceId(input.data.instanceId),
          ref: input.data.ref,
          includeOptional: input.data.includeOptional,
          signal: deps.signal,
        }),
      )
    },
  },
  {
    name: 'install_stage',
    description:
      'Stage a market ref. Defaults to kind "mod" (staging the ref plus required dependencies unless dependencies is "none"). Pass kind "resourcepack", "shaderpack", or "save" to stage non-mod market assets. Nothing is copied until install_apply.',
    inputSchema: installStageSchema,
    async run(raw, deps) {
      const input = parseInput('install_stage', installStageSchema, raw)
      if (!input.ok) return input.result
      const scope = scoped(deps, asInstanceId(input.data.instanceId))
      if ('code' in scope) return failure(scope)
      return success(
        await deps.port.stageMarket({
          instanceId: asInstanceId(input.data.instanceId),
          ref: input.data.ref,
          kind: input.data.kind,
          dependencies: input.data.dependencies,
          includeOptional: input.data.includeOptional,
          signal: deps.signal,
        }),
      )
    },
  },
  {
    name: 'install_status',
    description: 'Read the pending install manifest.',
    inputSchema: instanceOnlySchema,
    async run(raw, deps) {
      const input = parseInput('install_status', instanceOnlySchema, raw)
      if (!input.ok) return input.result
      const scope = scoped(deps, asInstanceId(input.data.instanceId))
      if ('code' in scope) return failure(scope)
      return success(await deps.port.installStatus(asInstanceId(input.data.instanceId)))
    },
  },
  {
    name: 'install_discard',
    description: 'Discard the pending install manifest for an instance without applying it.',
    inputSchema: instanceOnlySchema,
    async run(raw, deps) {
      const input = parseInput('install_discard', instanceOnlySchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.discardInstall) {
        return failure(
          agentError('unavailable', 'Discarding install manifests is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(await deps.port.discardInstall(id))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'install_apply',
    description:
      'Apply the pending install manifest. side server or both also copies server-eligible jars into instance/server/mods. Client-only mods (Modrinth server_side unsupported) are skipped. Waits up to timeoutMs (default 30000ms) for completion before returning a running taskId.',
    inputSchema: installApplySchema,
    async run(raw, deps) {
      const input = parseInput('install_apply', installApplySchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      return runLongRunningTask(
        deps,
        (signal) => deps.port.applyInstall(id, signal, input.data.side ?? 'client'),
        input.data.timeoutMs,
      )
    },
  },
  {
    name: 'import_modpack',
    description:
      'Import a local modpack archive into a new instance. Waits up to timeoutMs (default 30000ms) for completion before returning a running taskId.',
    inputSchema: importModpackSchema,
    async run(raw, deps) {
      const input = parseInput('import_modpack', importModpackSchema, raw)
      if (!input.ok) return input.result
      return runLongRunningTask(
        deps,
        async (signal) => {
          const imported = await deps.port.importModpack(input.data.path, signal)
          return imported
        },
        input.data.timeoutMs,
      )
    },
  },
  {
    name: 'runtime_install',
    description:
      'Install the Minecraft runtime already stored on the instance. Set that version with instances_create minecraft and fabricLoader; this tool does not accept version or loader. side client installs the client. side server installs the dedicated server. Waits up to timeoutMs (default 30000ms) for completion before returning a running taskId.',
    inputSchema: runtimeInstallSchema,
    async run(raw, deps) {
      const input = parseInput('runtime_install', runtimeInstallSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      return runLongRunningTask(
        deps,
        (signal) => deps.port.installRuntime(id, signal, input.data.side ?? 'client'),
        input.data.timeoutMs,
      )
    },
  },
  {
    name: 'launch',
    description:
      'Launch the instance. Omit user to launch the account accounts_list marks launchWillUse. user is that account id, not the word offline. side server launches a dedicated server. Waits up to timeoutMs (default 30000ms) for completion before returning a running taskId. The account token is not returned.',
    inputSchema: launchSchema,
    async run(raw, deps) {
      const input = parseInput('launch', launchSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      return runLongRunningTask(
        deps,
        (signal) => deps.port.launch(id, signal, { side: input.data.side, user: input.data.user }),
        input.data.timeoutMs,
      )
    },
  },
  {
    name: 'processes_list',
    description:
      'List Minecraft processes for one instance. instanceId is required. ready is true only when phase is "window-ready", which means process stdout contained a window marker such as LWJGL, OpenAL, a resource reload, or "Preparing level". A running game can already have written KubeJS lines to latest.log while ready is false. Use logs_read with name "latest.log" to confirm startup. logUpdated is true when that log was written after this process was launched.',
    inputSchema: instanceOnlySchema,
    async run(raw, deps) {
      const input = parseInput('processes_list', instanceOnlySchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      return success({
        processes: await deps.port.listProcesses(id),
        note: 'ready is the window-ready flag, not proof that the game has started logging. Read logs_read name "latest.log" for startup scripts and Done.',
      })
    },
  },
  {
    name: 'process_stop',
    description: 'Stop one Minecraft process for this instance.',
    inputSchema: processStopSchema,
    async run(raw, deps) {
      const input = parseInput('process_stop', processStopSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      await deps.port.stopProcess(id, input.data.pid, input.data.force)
      return success({ stopped: input.data.pid })
    },
  },
  {
    name: 'logs_read',
    description:
      'Read a bounded tail of one instance log file. name is the file name, such as latest.log, not a path. This is launcher output, not in-game control.',
    inputSchema: logsReadSchema,
    async run(raw, deps) {
      const input = parseInput('logs_read', logsReadSchema, raw)
      if (!input.ok) return input.result
      if (
        input.data.name.includes('/') ||
        input.data.name.includes('\\') ||
        input.data.name.includes('..')
      ) {
        return failure(
          agentError('denied', 'Log name must be a single file name', { retryable: false }),
        )
      }
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      const log = await deps.port.readLog(id, input.data.name, input.data.side ?? 'client')
      if (!log.exists) {
        return success({
          name: input.data.name,
          exists: false,
          lines: [],
          truncated: false,
          returned: 0,
        })
      }
      const normalized = log.content.replace(/\r\n/g, '\n')
      const lines = normalized.length === 0 ? [] : normalized.replace(/\n$/, '').split('\n')
      const tailLines = input.data.tailLines ?? 200
      const sliced = lines.slice(-tailLines)
      return success({
        name: input.data.name,
        exists: true,
        lines: sliced,
        truncated: lines.length > sliced.length,
        returned: sliced.length,
      })
    },
  },
  {
    name: 'mods_diagnose',
    description:
      'Inspect installed mods in an instance for missing dependencies, version incompatibilities, loader mismatches, and duplicate mod IDs using local mod metadata.',
    inputSchema: modsDiagnoseSchema,
    async run(raw, deps) {
      const input = parseInput('mods_diagnose', modsDiagnoseSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.diagnoseMods) {
        return failure(
          agentError('unavailable', 'Mod diagnosis is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      return success(await deps.port.diagnoseMods(id))
    },
  },
  {
    name: 'java_list',
    description: 'List installed Java runtimes known to the launcher.',
    inputSchema: noInputSchema,
    async run(raw, deps) {
      const input = parseInput('java_list', noInputSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.listJava) {
        return failure(
          agentError('unavailable', 'Java listing is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      return success({ java: await deps.port.listJava() })
    },
  },
  {
    name: 'resourcepacks_list',
    description: 'List resource packs installed in an instance.',
    inputSchema: instanceOnlySchema,
    async run(raw, deps) {
      const input = parseInput('resourcepacks_list', instanceOnlySchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.listResourcePacks) {
        return failure(
          agentError('unavailable', 'Resource pack listing is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      return success({ resourcePacks: await deps.port.listResourcePacks(id) })
    },
  },
  {
    name: 'shaderpacks_list',
    description: 'List shader packs installed in an instance.',
    inputSchema: instanceOnlySchema,
    async run(raw, deps) {
      const input = parseInput('shaderpacks_list', instanceOnlySchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.listShaderPacks) {
        return failure(
          agentError('unavailable', 'Shader pack listing is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      return success({ shaderPacks: await deps.port.listShaderPacks(id) })
    },
  },
  {
    name: 'saves_list',
    description: 'List Minecraft worlds (saves) in an instance.',
    inputSchema: instanceOnlySchema,
    async run(raw, deps) {
      const input = parseInput('saves_list', instanceOnlySchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.listSaves) {
        return failure(
          agentError('unavailable', 'Saves listing is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      return success({ saves: await deps.port.listSaves(id) })
    },
  },
  {
    name: 'custom_css_get',
    description: 'Read the current launcher theme custom CSS and whether it is enabled.',
    inputSchema: noInputSchema,
    async run(raw, deps) {
      const input = parseInput('custom_css_get', noInputSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.getCustomCss) {
        return failure(
          agentError('unavailable', 'Custom CSS is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      return success(await deps.port.getCustomCss())
    },
  },
  {
    name: 'custom_css_set',
    description: 'Update the launcher theme custom CSS and/or toggle whether it is enabled.',
    inputSchema: customCssSetSchema,
    async run(raw, deps) {
      const input = parseInput('custom_css_set', customCssSetSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.setCustomCss) {
        return failure(
          agentError('unavailable', 'Custom CSS is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(await deps.port.setCustomCss(input.data))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'resource_toggle',
    description:
      'Enable, disable, or stage-remove one or a batch (`names`) of mods, resource packs, or shader packs in an instance. Supports batch mod bisecting in a single confirmation. Removals are staged into the install manifest (apply with install_apply).',
    inputSchema: resourceToggleSchema,
    async run(raw, deps) {
      const input = parseInput('resource_toggle', resourceToggleSchema, raw)
      if (!input.ok) return input.result
      if (!input.data.name && (!input.data.names || input.data.names.length === 0)) {
        return failure(agentError('validation', 'resource_toggle requires `name` or non-empty `names`', { retryable: true }))
      }
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.toggleResource) {
        return failure(
          agentError('unavailable', 'Resource toggling is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(
          await deps.port.toggleResource({
            instanceId: id,
            kind: input.data.kind,
            name: input.data.name,
            names: input.data.names,
            action: input.data.action,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'system_info',
    description: 'Read host OS, CPU, memory, and disk info for diagnostics.',
    inputSchema: noInputSchema,
    async run(raw, deps) {
      const input = parseInput('system_info', noInputSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.getSystemInfo) {
        return failure(
          agentError('unavailable', 'System info is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(await deps.port.getSystemInfo())
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'version_metadata',
    description:
      'Query available Minecraft, Fabric, Forge, Quilt, or NeoForge versions from the launcher metadata catalog. Forge and NeoForge require minecraft.',
    inputSchema: versionMetadataSchema,
    async run(raw, deps) {
      const input = parseInput('version_metadata', versionMetadataSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.getVersionMetadata) {
        return failure(
          agentError('unavailable', 'Version metadata is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      if (input.data.instanceId) {
        const scope = scoped(deps, asInstanceId(input.data.instanceId))
        if ('code' in scope) return failure(scope)
      }
      try {
        return success(
          await deps.port.getVersionMetadata({
            ...input.data,
            instanceId: input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'versions_list',
    description: 'List locally installed Minecraft and mod loader versions.',
    inputSchema: noInputSchema,
    async run(raw, deps) {
      const input = parseInput('versions_list', noInputSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.listLocalVersions) {
        return failure(
          agentError('unavailable', 'Local version listing is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success({ local: await deps.port.listLocalVersions() })
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'launches_list',
    description:
      'List recent launch history records for an instance, including exit codes, states, and available evidence files.',
    inputSchema: instanceOnlySchema,
    async run(raw, deps) {
      const input = parseInput('launches_list', instanceOnlySchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.listLaunches) {
        return failure(
          agentError('unavailable', 'Launch history is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success({ launches: await deps.port.listLaunches(id) })
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'launch_evidence_read',
    description:
      'Read bounded trailing lines of a launch evidence file (game.log, debug.log, crash-report.txt, or launcher-output.log) for a launchId or "latest".',
    inputSchema: launchEvidenceReadSchema,
    async run(raw, deps) {
      const input = parseInput('launch_evidence_read', launchEvidenceReadSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.readLaunchEvidence) {
        return failure(
          agentError('unavailable', 'Launch evidence reading is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(
          await deps.port.readLaunchEvidence({
            instanceId: id,
            launchId: input.data.launchId,
            evidence: input.data.evidence,
            tailLines: input.data.tailLines,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'worlds_import',
    description: 'Import a Minecraft world directory or zip archive into an instance saves folder.',
    inputSchema: worldsImportSchema,
    async run(raw, deps) {
      const input = parseInput('worlds_import', worldsImportSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.importWorld) {
        return failure(
          agentError('unavailable', 'World import is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(
          await deps.port.importWorld({
            instanceId: id,
            path: input.data.path,
            name: input.data.name,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'worlds_export',
    description: 'Export a Minecraft world from an instance to a zip archive or directory.',
    inputSchema: worldsExportSchema,
    async run(raw, deps) {
      const input = parseInput('worlds_export', worldsExportSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      if (!deps.port.exportWorld) {
        return failure(
          agentError('unavailable', 'World export is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(
          await deps.port.exportWorld({
            instanceId: id,
            world: input.data.world,
            destination: input.data.destination,
            zip: input.data.zip,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'worlds_clone',
    description: 'Clone a Minecraft world within the same instance or into another managed instance.',
    inputSchema: worldsCloneSchema,
    async run(raw, deps) {
      const input = parseInput('worlds_clone', worldsCloneSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      const destId = input.data.destinationInstanceId
        ? asInstanceId(input.data.destinationInstanceId)
        : undefined
      if (destId) {
        const destScope = scoped(deps, destId)
        if ('code' in destScope) return failure(destScope)
      }
      if (!deps.port.cloneWorld) {
        return failure(
          agentError('unavailable', 'World cloning is not available on this launcher host', {
            retryable: false,
          }),
        )
      }
      try {
        return success(
          await deps.port.cloneWorld({
            instanceId: id,
            world: input.data.world,
            name: input.data.name,
            destinationInstanceId: destId,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'version_refresh',
    description: 'Refresh local Minecraft client or server version metadata.',
    inputSchema: versionRefreshSchema,
    async run(raw, deps) {
      const input = parseInput('version_refresh', versionRefreshSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.refreshVersion) {
        return failure(agentError('unavailable', 'Version refresh is not available on this launcher host', { retryable: false }))
      }
      const side = input.data.side ?? (input.data.server ? 'server' : 'client')
      try {
        return success(await deps.port.refreshVersion({ id: input.data.id, side }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'version_delete',
    description: 'Delete a locally installed client Minecraft version.',
    inputSchema: versionDeleteSchema,
    async run(raw, deps) {
      const input = parseInput('version_delete', versionDeleteSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.deleteVersion) {
        return failure(agentError('unavailable', 'Version deletion is not available on this launcher host', { retryable: false }))
      }
      try {
        return success(await deps.port.deleteVersion({ id: input.data.id }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'version_open',
    description: 'Open the local versions folder (or a specific version directory) in the OS file manager.',
    inputSchema: versionOpenSchema,
    async run(raw, deps) {
      const input = parseInput('version_open', versionOpenSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.openVersion) {
        return failure(agentError('unavailable', 'Opening version directory is not available on this launcher host', { retryable: false }))
      }
      try {
        return success(await deps.port.openVersion({ id: input.data.id }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'world_link_server',
    description: 'Link a singleplayer world save as the local server world for an instance.',
    inputSchema: worldLinkServerSchema,
    async run(raw, deps) {
      const input = parseInput('world_link_server', worldLinkServerSchema, raw)
      if (!input.ok) return input.result
      const saveName = input.data.saveName ?? input.data.world
      if (!saveName) {
        return failure(agentError('validation', 'world_link_server requires saveName', { retryable: true }))
      }
      if (!deps.port.linkServerWorld) {
        return failure(agentError('unavailable', 'Linking server world is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.linkServerWorld({ instanceId, saveName }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'game_wait',
    description:
      'Wait for a running Minecraft process to reach window-ready (`waitFor: "ready"`) or exit/crash (returning structured crash analysis if it fails), or sleep for a bounded timeout.',
    inputSchema: gameWaitSchema,
    async run(raw, deps) {
      const input = parseInput('game_wait', gameWaitSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.waitForGame) {
        return failure(agentError('unavailable', 'Waiting for game process is not available on this launcher host', { retryable: false }))
      }
      const pid = input.data.pid ?? input.data.gameProcess
      const timeoutMs =
        input.data.timeoutMs ?? (input.data.timeoutSeconds !== undefined ? input.data.timeoutSeconds * 1000 : undefined)
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.waitForGame({
            instanceId,
            pid,
            waitFor: input.data.waitFor,
            timeoutMs,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'client_diagnose',
    description:
      'Run deterministic Minecraft client crash & compatibility diagnosis: inspects crash-reports/*.txt, hs_err_pid*.log, logs/latest.log, logs/debug.log, launches/latest, and mods_diagnose (including breaks/conflicts/loader/Java mismatches) to classify GPU/OpenGL, shader/Sodium/Iris, mod-vs-mod conflict, loader mismatch, Mixin, OOM, or corrupt config crashes.',
    inputSchema: clientDiagnoseSchema,
    async run(raw, deps) {
      const input = parseInput('client_diagnose', clientDiagnoseSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.diagnoseClient) {
        return failure(agentError('unavailable', 'Client crash diagnosis is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.diagnoseClient({
            instanceId,
            lines: input.data.lines,
            crashReportName: input.data.crashReportName,
            launchId: input.data.launchId,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'client_logs_search',
    description:
      'Stream-search or tail arbitrarily large client logs (including >8 MiB logs/debug.log, rotated logs/*.log.gz, crash-reports/*.txt, and hs_err_pid*.log) with optional regex and context lines.',
    inputSchema: clientLogsSearchSchema,
    async run(raw, deps) {
      const input = parseInput('client_logs_search', clientLogsSearchSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.searchClientLogs) {
        return failure(agentError('unavailable', 'Client log search is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.searchClientLogs({
            instanceId,
            source: input.data.source,
            fileName: input.data.fileName,
            query: input.data.query,
            ignoreCase: input.data.ignoreCase,
            contextLines: input.data.contextLines,
            tailLines: input.data.tailLines,
            limit: input.data.limit,
            offset: input.data.offset,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'mod_inspect',
    description:
      'Inspect mod JARs in client mods/ (default), server/mods/, or both to reverse-lookup which JAR owns a crashing class, package prefix, mixin config, or modId, and inspect declared depends/breaks/conflicts version ranges.',
    inputSchema: modInspectSchema,
    async run(raw, deps) {
      const input = parseInput('mod_inspect', modInspectSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.inspectServerMods) {
        return failure(agentError('unavailable', 'Mod inspection is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.inspectServerMods({
            instanceId,
            scope: input.data.scope ?? 'client',
            query: input.data.query,
            clientOnlyOnly: input.data.clientOnlyOnly,
            limit: input.data.limit,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'server_mods_deploy',
    description: 'Deploy mods from an instance to its local server (defaults to all enabled server-compatible mods, automatically filtering client-only mods and any excludeMods).',
    inputSchema: serverModsDeploySchema,
    async run(raw, deps) {
      const input = parseInput('server_mods_deploy', serverModsDeploySchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.deployServerMods) {
        return failure(agentError('unavailable', 'Deploying server mods is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.deployServerMods({
            instanceId,
            files: input.data.files ?? input.data.paths,
            excludeMods: input.data.excludeMods,
            compatible: input.data.compatible,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'server_diagnose',
    description:
      'Run deterministic server crash & health diagnosis across Local, Remote SSH, or Together Dedicated servers: inspects crash reports, hs_err, latest/debug logs, systemd journal/OOM exit codes, server runtime, port conflicts, and deployed server/mods for client-only or duplicate mods.',
    inputSchema: serverDiagnoseSchema,
    async run(raw, deps) {
      const input = parseInput('server_diagnose', serverDiagnoseSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.diagnoseServer) {
        return failure(agentError('unavailable', 'Server diagnosis is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.diagnoseServer({
            instanceId,
            target: input.data.target,
            serviceId: input.data.serviceId,
            lines: input.data.lines,
            crashReportName: input.data.crashReportName,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'server_logs_search',
    description:
      'Search or tail arbitrarily large server logs (including >2 MiB debug.log, rotated .log.gz, crash-reports, hs_err, SSH systemd journal, and Together cloud crash diagnostics) with optional regex and context lines.',
    inputSchema: serverLogsSearchSchema,
    async run(raw, deps) {
      const input = parseInput('server_logs_search', serverLogsSearchSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.searchServerLogs) {
        return failure(agentError('unavailable', 'Server log search is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.searchServerLogs({
            instanceId,
            target: input.data.target,
            serviceId: input.data.serviceId,
            source: input.data.source,
            fileName: input.data.fileName,
            query: input.data.query,
            ignoreCase: input.data.ignoreCase,
            contextLines: input.data.contextLines,
            tailLines: input.data.tailLines,
            limit: input.data.limit,
            offset: input.data.offset,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'server_mod_inspect',
    description:
      'Inspect mod JARs in server/mods (or client mods) to reverse-lookup which JAR owns a crashing class, package prefix, mixin config, or modId, and flag client-only mod suspects.',
    inputSchema: serverModInspectSchema,
    async run(raw, deps) {
      const input = parseInput('server_mod_inspect', serverModInspectSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.inspectServerMods) {
        return failure(agentError('unavailable', 'Server mod inspection is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.inspectServerMods({
            instanceId,
            scope: input.data.scope,
            query: input.data.query,
            clientOnlyOnly: input.data.clientOnlyOnly,
            limit: input.data.limit,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'server_wait_ready',
    description:
      'Wait for a starting Minecraft server (Local, Remote SSH, or Together) to finish booting (Done! For help, type "help") or crash, returning structured crash analysis if it fails.',
    inputSchema: serverWaitReadySchema,
    async run(raw, deps) {
      const input = parseInput('server_wait_ready', serverWaitReadySchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.waitForServerReady) {
        return failure(agentError('unavailable', 'Waiting for server readiness is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.waitForServerReady({
            instanceId,
            target: input.data.target,
            serviceId: input.data.serviceId,
            timeoutMs: input.data.timeoutMs,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'server_world_backup',
    description:
      'Create a compressed .tar.gz backup of the local server world under server/backups/ before performing world-level crash repairs (e.g. ticking entity/block recovery).',
    inputSchema: serverWorldBackupSchema,
    async run(raw, deps) {
      const input = parseInput('server_world_backup', serverWorldBackupSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.backupServerWorld) {
        return failure(agentError('unavailable', 'Server world backup is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.backupServerWorld({
            instanceId,
            label: input.data.label,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'server_start',
    description: 'Start the local Minecraft server for an instance (requires accepted EULA).',
    inputSchema: serverStartSchema,
    async run(raw, deps) {
      const input = parseInput('server_start', serverStartSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.startServer) {
        return failure(agentError('unavailable', 'Starting local server is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.startServer({
            instanceId,
            nogui: input.data.nogui,
            version: input.data.version,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'server_stop',
    description: 'Stop the running local Minecraft server for an instance.',
    inputSchema: serverStopSchema,
    async run(raw, deps) {
      const input = parseInput('server_stop', serverStopSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.stopServer) {
        return failure(agentError('unavailable', 'Stopping local server is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.stopServer({ instanceId, force: input.data.force }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'server_console_command',
    description: 'Send a single-line Minecraft console command to a running local server for an instance.',
    inputSchema: serverConsoleCommandSchema,
    async run(raw, deps) {
      const input = parseInput('server_console_command', serverConsoleCommandSchema, raw)
      if (!input.ok) return input.result
      if (/[\r\n]/.test(input.data.command)) {
        return failure(agentError('validation', 'Console command must be a single line.', { retryable: false }))
      }
      if (!deps.port.sendServerConsoleCommand) {
        return failure(agentError('unavailable', 'Sending local server console commands is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.sendServerConsoleCommand({
            instanceId,
            command: input.data.command,
            pid: input.data.pid,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'remote_test',
    description: 'Test the SSH connection to the configured remote server for an instance.',
    inputSchema: remoteTestSchema,
    async run(raw, deps) {
      const input = parseInput('remote_test', remoteTestSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.testRemoteServer) {
        return failure(agentError('unavailable', 'Remote server testing is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.testRemoteServer({ instanceId }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'remote_service',
    description: 'Manage the systemd service on the configured remote server (install, uninstall, start, stop, restart).',
    inputSchema: remoteServiceSchema,
    async run(raw, deps) {
      const input = parseInput('remote_service', remoteServiceSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.runRemoteService) {
        return failure(agentError('unavailable', 'Remote server service management is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.runRemoteService({ instanceId, action: input.data.action }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'remote_status',
    description: 'Probe live status of the configured remote SSH server (connectivity, systemd service state, PID, load, memory, disk).',
    inputSchema: remoteStatusSchema,
    async run(raw, deps) {
      const input = parseInput('remote_status', remoteStatusSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.getRemoteServerStatus) {
        return failure(agentError('unavailable', 'Remote server status is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.getRemoteServerStatus({ instanceId }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'remote_logs_read',
    description: 'Read logs from the configured remote SSH server: latest.log (default), debug.log, systemd journal, crash-reports/*.txt, or hs_err_pid*.log.',
    inputSchema: remoteLogsReadSchema,
    async run(raw, deps) {
      const input = parseInput('remote_logs_read', remoteLogsReadSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.readRemoteServerLogs) {
        return failure(agentError('unavailable', 'Reading remote server logs is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.readRemoteServerLogs({
            instanceId,
            lines: input.data.lines ?? 100,
            source: input.data.source,
            fileName: input.data.fileName,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'remote_console_command',
    description: 'Send a single-line Minecraft console command to the running remote SSH server via its systemd stdin socket.',
    inputSchema: remoteConsoleCommandSchema,
    async run(raw, deps) {
      const input = parseInput('remote_console_command', remoteConsoleCommandSchema, raw)
      if (!input.ok) return input.result
      if (/[\r\n]/.test(input.data.command)) {
        return failure(agentError('validation', 'Console command must be a single line.', { retryable: false }))
      }
      if (!deps.port.sendRemoteServerConsoleCommand) {
        return failure(agentError('unavailable', 'Sending remote server console commands is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.sendRemoteServerConsoleCommand({
            instanceId,
            command: input.data.command,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'remote_file_read',
    description: 'Read an allowlisted server configuration file (e.g. server.properties, ops.json, whitelist.json) from the remote SSH server.',
    inputSchema: remoteFileReadSchema,
    async run(raw, deps) {
      const input = parseInput('remote_file_read', remoteFileReadSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.readRemoteServerFile) {
        return failure(agentError('unavailable', 'Reading remote server files is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.readRemoteServerFile({ instanceId, file: input.data.file }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'remote_file_write',
    description: 'Overwrite an allowlisted server configuration file on the remote SSH server.',
    inputSchema: remoteFileWriteSchema,
    async run(raw, deps) {
      const input = parseInput('remote_file_write', remoteFileWriteSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.writeRemoteServerFile) {
        return failure(agentError('unavailable', 'Writing remote server files is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.writeRemoteServerFile({
            instanceId,
            file: input.data.file,
            content: input.data.content,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'remote_deploy',
    description: 'Preview or deploy the instance server runtime, mods, configs, and world to the configured remote SSH server.',
    inputSchema: remoteDeploySchema,
    async run(raw, deps) {
      const input = parseInput('remote_deploy', remoteDeploySchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.deployRemoteServer) {
        return failure(agentError('unavailable', 'Remote server deployment is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.deployRemoteServer({
            instanceId,
            previewOnly: input.data.previewOnly,
            policies: input.data.policies,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'java_diagnose',
    description: 'Diagnose Java compatibility for an instance.',
    inputSchema: javaDiagnoseSchema,
    async run(raw, deps) {
      const input = parseInput('java_diagnose', javaDiagnoseSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.diagnoseJava) {
        return failure(agentError('unavailable', 'Java diagnostics are not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.diagnoseJava({ instanceId }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'java_install',
    description: 'Install a compatible Java runtime for an instance (or a specific major version).',
    inputSchema: javaInstallSchema,
    async run(raw, deps) {
      const input = parseInput('java_install', javaInstallSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.installJava) {
        return failure(agentError('unavailable', 'Java installation is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.installJava({ instanceId, majorVersion: input.data.majorVersion }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'instance_diagnose',
    description: 'Diagnose issues with an instance (version resolution, libraries, assets, Java).',
    inputSchema: instanceDiagnoseSchema,
    async run(raw, deps) {
      const input = parseInput('instance_diagnose', instanceDiagnoseSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.diagnoseInstance) {
        return failure(agentError('unavailable', 'Instance diagnostics are not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.diagnoseInstance({ instanceId }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'instance_repair',
    description: 'Repair missing or corrupted files in an instance.',
    inputSchema: instanceRepairSchema,
    async run(raw, deps) {
      const input = parseInput('instance_repair', instanceRepairSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.repairInstance) {
        return failure(agentError('unavailable', 'Instance repair is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.repairInstance({ instanceId }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'mod_dependencies_check',
    description: 'Check for missing required mod dependencies in an instance.',
    inputSchema: modDependenciesCheckSchema,
    async run(raw, deps) {
      const input = parseInput('mod_dependencies_check', modDependenciesCheckSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.checkModDependencies) {
        return failure(agentError('unavailable', 'Mod dependency checking is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.checkModDependencies({ instanceId, signal: deps.signal }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'mod_dependencies_install',
    description: 'Stage missing required mod dependencies into the pending instance install manifest.',
    inputSchema: modDependenciesInstallSchema,
    async run(raw, deps) {
      const input = parseInput('mod_dependencies_install', modDependenciesInstallSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.installModDependencies) {
        return failure(agentError('unavailable', 'Mod dependency installation is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.installModDependencies({ instanceId, signal: deps.signal }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'mod_unused_scan',
    description: 'Scan for unused library mods in an instance.',
    inputSchema: modUnusedScanSchema,
    async run(raw, deps) {
      const input = parseInput('mod_unused_scan', modUnusedScanSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.scanUnusedMods) {
        return failure(agentError('unavailable', 'Unused mod scanning is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(await deps.port.scanUnusedMods({ instanceId, signal: deps.signal }))
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'mod_update_check',
    description: 'Check for available compatible mod updates in an instance.',
    inputSchema: modUpdateCheckSchema,
    async run(raw, deps) {
      const input = parseInput('mod_update_check', modUpdateCheckSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.checkModUpdates) {
        return failure(agentError('unavailable', 'Mod update checking is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.checkModUpdates({
            instanceId,
            policy: input.data.policy,
            skipVersion: input.data.skipVersion,
            releaseOnly: input.data.releaseOnly,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'mod_update_stage',
    description: 'Stage available compatible mod updates into the pending instance install manifest.',
    inputSchema: modUpdateStageSchema,
    async run(raw, deps) {
      const input = parseInput('mod_update_stage', modUpdateStageSchema, raw)
      if (!input.ok) return input.result
      if (!deps.port.stageModUpdates) {
        return failure(agentError('unavailable', 'Mod update staging is not available on this launcher host', { retryable: false }))
      }
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      try {
        return success(
          await deps.port.stageModUpdates({
            instanceId,
            policy: input.data.policy,
            skipVersion: input.data.skipVersion,
            releaseOnly: input.data.releaseOnly,
            mods: input.data.mods,
            signal: deps.signal,
          }),
        )
      } catch (error) {
        return failure(caught(error))
      }
    },
  },
  {
    name: 'task_status',
    description: 'Poll a task started through this server.',
    inputSchema: taskIdSchema,
    async run(raw, deps) {
      const input = parseInput('task_status', taskIdSchema, raw)
      if (!input.ok) return input.result
      const view = deps.tasks.poll(asTaskId(input.data.taskId))
      if (!view) return failure(agentError('not_found', 'Task not found', { retryable: false }))
      return success(view)
    },
  },
  {
    name: 'task_cancel',
    description: 'Cancel a task by aborting its AbortController.',
    inputSchema: taskIdSchema,
    async run(raw, deps) {
      const input = parseInput('task_cancel', taskIdSchema, raw)
      if (!input.ok) return input.result
      const view = deps.tasks.cancel(asTaskId(input.data.taskId))
      if (!view) return failure(agentError('not_found', 'Task not found', { retryable: false }))
      return success(view)
    },
  },
  {
    name: 'dedicated_server_catalog',
    description:
      'List available Together Dedicated Server rental regions, recommended region, DNS base domain, and tier offers/pricing.',
    inputSchema: dedicatedServerCatalogSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_catalog', dedicatedServerCatalogSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.getDedicatedRentalCatalog
      return runDedicatedPortCall(fn ? () => fn() : undefined)
    },
  },
  {
    name: 'dedicated_server_list',
    description:
      'List all rented Together Dedicated Servers for the signed-in account, including current allocation status, hostname, and IP.',
    inputSchema: dedicatedServerListSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_list', dedicatedServerListSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.listDedicatedRentalServices
      return runDedicatedPortCall(fn ? async () => ({ services: await fn() }) : undefined)
    },
  },
  {
    name: 'dedicated_server_get',
    description:
      'Get full details and active allocation state for a specific rented Together Dedicated Server.',
    inputSchema: dedicatedServerGetSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_get', dedicatedServerGetSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.getDedicatedRentalService
      return runDedicatedPortCall(fn ? () => fn(input.data.serviceId) : undefined)
    },
  },
  {
    name: 'dedicated_server_console_read',
    description:
      'Read recent Minecraft server console log lines, online player count/names, and last error for a rented Together Dedicated Server.',
    inputSchema: dedicatedServerConsoleReadSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_console_read', dedicatedServerConsoleReadSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.getDedicatedRentalConsole
      return runDedicatedPortCall(fn ? () => fn(input.data.serviceId) : undefined)
    },
  },
  {
    name: 'dedicated_server_diagnostics_read',
    description:
      'Read persisted crash reports, hs_err log, latest/debug log tails, exit code, OOM status, and deployed mod list for a rented Together Dedicated Server (persists even after a failed allocation releases).',
    inputSchema: dedicatedServerDiagnosticsReadSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_diagnostics_read', dedicatedServerDiagnosticsReadSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.getDedicatedRentalDiagnostics
      return runDedicatedPortCall(fn ? () => fn(input.data.serviceId) : undefined)
    },
  },
  {
    name: 'dedicated_server_world_download',
    description:
      'Get a short-lived signed download URL and SHA-256 digest for the latest saved world snapshot of a rented Together Dedicated Server.',
    inputSchema: dedicatedServerWorldDownloadSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_world_download', dedicatedServerWorldDownloadSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.getDedicatedRentalWorldDownload
      return runDedicatedPortCall(fn ? () => fn(input.data.serviceId) : undefined)
    },
  },
  {
    name: 'dedicated_server_create',
    description:
      'Subscribe to and create a new rented Together Dedicated Server from a catalog offer (billing mutation).',
    inputSchema: dedicatedServerCreateSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_create', dedicatedServerCreateSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.createDedicatedRentalService
      return runDedicatedPortCall(fn ? () => fn(input.data) : undefined)
    },
  },
  {
    name: 'dedicated_server_update',
    description:
      'Update settings for a rented Together Dedicated Server (name, subdomain, idleAutoStopMinutes, or server.properties options).',
    inputSchema: dedicatedServerUpdateSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_update', dedicatedServerUpdateSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.updateDedicatedRentalService
      const { serviceId, ...patch } = input.data
      return runDedicatedPortCall(fn ? () => fn(serviceId, patch) : undefined)
    },
  },
  {
    name: 'dedicated_server_deploy_instance',
    description:
      'Deploy a local launcher instance (loader, server-compatible mods via official CDN refs, and lean config bundle; automatically skips client-only mods) onto a rented Together Dedicated Server.',
    inputSchema: dedicatedServerDeployInstanceSchema,
    async run(raw, deps) {
      const input = parseInput(
        'dedicated_server_deploy_instance',
        dedicatedServerDeployInstanceSchema,
        raw,
      )
      if (!input.ok) return input.result
      const fn = deps.port.deployInstanceToDedicatedRental
      const instanceId = input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined
      return runDedicatedPortCall(
        fn
          ? () =>
              fn({
                serviceId: input.data.serviceId,
                instanceId,
                onlineMode: input.data.onlineMode,
                motd: input.data.motd,
                maxPlayers: input.data.maxPlayers,
                selectedModPaths: input.data.selectedModPaths,
                excludeMods: input.data.excludeMods,
              })
          : undefined,
      )
    },
  },
  {
    name: 'dedicated_server_start',
    description:
      'Start a rented Together Dedicated Server (provisions dedicated server instance and begins usage billing).',
    inputSchema: dedicatedServerStartSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_start', dedicatedServerStartSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.startDedicatedRentalService
      return runDedicatedPortCall(fn ? () => fn(input.data) : undefined)
    },
  },
  {
    name: 'dedicated_server_advance',
    description:
      'Advance a starting or stopping Together Dedicated Server one lifecycle step (reconcile, bootstrap, or release).',
    inputSchema: dedicatedServerAdvanceSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_advance', dedicatedServerAdvanceSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.advanceDedicatedRentalService
      return runDedicatedPortCall(fn ? () => fn(input.data) : undefined)
    },
  },
  {
    name: 'dedicated_server_stop',
    description:
      'Gracefully save the world snapshot and stop a running Together Dedicated Server.',
    inputSchema: dedicatedServerStopSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_stop', dedicatedServerStopSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.stopDedicatedRentalService
      const { serviceId, generation } = input.data
      return runDedicatedPortCall(fn ? () => fn({ serviceId, generation }) : undefined)
    },
  },
  {
    name: 'dedicated_server_console_command',
    description:
      'Execute a Minecraft server console command (e.g. op, whitelist add, gamerule, say) on a running Together Dedicated Server.',
    inputSchema: dedicatedServerConsoleCommandSchema,
    async run(raw, deps) {
      const input = parseInput(
        'dedicated_server_console_command',
        dedicatedServerConsoleCommandSchema,
        raw,
      )
      if (!input.ok) return input.result
      const fn = deps.port.sendDedicatedRentalConsoleCommand
      return runDedicatedPortCall(fn ? () => fn(input.data) : undefined)
    },
  },
  {
    name: 'dedicated_server_world_reset',
    description:
      'Wipe and reset the saved world snapshot on a stopped Together Dedicated Server (irreversible).',
    inputSchema: dedicatedServerWorldResetSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_world_reset', dedicatedServerWorldResetSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.resetDedicatedRentalWorld
      return runDedicatedPortCall(fn ? () => fn(input.data.serviceId) : undefined)
    },
  },
  {
    name: 'dedicated_server_cancel',
    description:
      'Cancel a stopped Together Dedicated Server subscription.',
    inputSchema: dedicatedServerCancelSchema,
    async run(raw, deps) {
      const input = parseInput('dedicated_server_cancel', dedicatedServerCancelSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.cancelDedicatedRentalService
      return runDedicatedPortCall(fn ? () => fn(input.data.serviceId) : undefined)
    },
  },
  {
    name: 'multiplayer_status',
    description:
      'Read live Together Home P2P / WebRTC multiplayer status (group/room state, members, NAT type, UPnP router, local IPs, exposed LAN ports, ICE/TURN server metadata, and sanitized peer connections without SDP or credentials).',
    inputSchema: multiplayerStatusSchema,
    async run(raw, deps) {
      const input = parseInput('multiplayer_status', multiplayerStatusSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.getMultiplayerStatus
      return runMultiplayerPortCall(fn ? () => fn() : undefined)
    },
  },
  {
    name: 'multiplayer_network_diagnostics',
    description:
      'Inspect local launcher network environment for P2P troubleshooting (OS platform, network interfaces, launcher proxy/transport settings, redacted env proxy presence, and Together Home TURN relay allowance).',
    inputSchema: multiplayerNetworkDiagnosticsSchema,
    async run(raw, deps) {
      const input = parseInput('multiplayer_network_diagnostics', multiplayerNetworkDiagnosticsSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.getMultiplayerNetworkDiagnostics
      return runMultiplayerPortCall(fn ? () => fn(input.data) : undefined)
    },
  },
  {
    name: 'multiplayer_logs_read',
    description:
      'Read recent lines from the launcher multiplayer/WebRTC log file (multiplayer.log) for P2P, ICE, signaling, and TURN relay troubleshooting.',
    inputSchema: multiplayerLogsReadSchema,
    async run(raw, deps) {
      const input = parseInput('multiplayer_logs_read', multiplayerLogsReadSchema, raw)
      if (!input.ok) return input.result
      const fn = deps.port.readMultiplayerLogs
      return runMultiplayerPortCall(fn ? () => fn(input.data) : undefined)
    },
  },
  ...studioCommands,
]

function multiplayerDiagnosticsUnavailable() {
  return failure(
    agentError(
      'unavailable',
      'Multiplayer P2P diagnostics are not available on this launcher host.',
      { retryable: false },
    ),
  )
}

async function runMultiplayerPortCall<T>(
  fn: (() => Promise<T>) | undefined,
): Promise<CommandResult<unknown>> {
  if (!fn) return multiplayerDiagnosticsUnavailable()
  try {
    return success(await fn())
  } catch (error) {
    return failure(caught(error))
  }
}

function dedicatedServerUnavailable() {
  return failure(
    agentError(
      'unavailable',
      'Dedicated server rental is not available on this launcher host. Sign in to your XMCL account to manage Together Dedicated Servers.',
      { retryable: false },
    ),
  )
}

async function runDedicatedPortCall<T>(
  fn: (() => Promise<T>) | undefined,
): Promise<CommandResult<unknown>> {
  if (!fn) return dedicatedServerUnavailable()
  try {
    return success(await fn())
  } catch (error) {
    return failure(caught(error))
  }
}

export function commandByName(name: string) {
  return agentCommands.find((command) => command.name === name)
}
