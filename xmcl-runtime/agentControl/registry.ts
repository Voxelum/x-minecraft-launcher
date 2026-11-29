import {
  agentError,
  failure,
  success,
  VirtualPathSchema,
  type CommandResult,
  type Grant,
  type InstanceId,
  type TaskId,
  type WritableRoot,
  asChangeId,
  asContentHash,
  asInstanceId,
  asTaskId,
} from '@xmcl/runtime-api'
import type { ZodType } from 'zod'
import type { LauncherPort } from './port'
import {
  importModpackSchema,
  installApplySchema,
  installPlanSchema,
  installStageSchema,
  instanceOnlySchema,
  instancesCreateSchema,
  instancesDeleteSchema,
  launchSchema,
  logsReadSchema,
  modrinthSearchSchema,
  modrinthVersionsSchema,
  noInputSchema,
  parseInput,
  processStopSchema,
  runtimeInstallSchema,
  taskIdSchema,
  vfsDeleteSchema,
  vfsGrepSchema,
  vfsListSchema,
  vfsReadSchema,
  vfsRollbackSchema,
  vfsWriteSchema,
} from './schemas'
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
  paired: boolean
  grant: Grant | undefined
  changesRoot: string
  tasks: TaskBook
  signal: AbortSignal
  rememberInstance(id: InstanceId): void
  forgetInstance(id: InstanceId): void
}

export interface AgentCommand {
  name: string
  description: string
  requiresPair: boolean
  inputSchema: ZodType
  run(raw: unknown, deps: ControlDeps): Promise<CommandResult<unknown>>
}

function caught(error: unknown) {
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
  if (!deps.paired || !deps.grant)
    return agentError('denied', 'Session is not paired', { retryable: false })
  if (!deps.grant.instanceIds.includes(instanceId))
    return agentError('denied', 'Instance is outside the paired scope', { retryable: false })
  const root = deps.port.instanceRoot(instanceId)
  if (!root)
    return agentError('not_found', 'Instance directory is not available', { retryable: false })
  return { root, roots: deps.grant.writableRoots }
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

function startTask(
  deps: ControlDeps,
  work: (signal: AbortSignal) => Promise<unknown>,
): CommandResult<{ taskId: TaskId }> {
  return success({
    taskId: deps.tasks.start((signal) => work(AbortSignal.any([signal, deps.signal]))),
  })
}

export const agentCommands: readonly AgentCommand[] = [
  {
    name: 'capabilities',
    description:
      'Report pairing state, granted instances, writable roots, and whether this server pushes events.',
    requiresPair: false,
    inputSchema: noInputSchema,
    async run(raw, deps) {
      const input = parseInput('capabilities', noInputSchema, raw)
      if (!input.ok) return input.result
      return success({
        protocol: 'xmcl-agent-control/1',
        phase: deps.paired ? 'paired' : 'unpaired',
        pushes: false,
        poll: ['task_status', 'task_cancel'],
        writableRoots: deps.grant?.writableRoots ?? [],
        instanceIds: deps.grant?.instanceIds ?? [],
        allowNewInstances: deps.grant?.allowNewInstances ?? false,
        tools: agentCommands.map((command) => command.name),
      })
    },
  },
  {
    name: 'instances_list',
    description:
      'List instances in the paired scope. Each entry includes minecraft, fabricLoader, forge, quiltLoader, neoForged, and the resolved version id.',
    requiresPair: true,
    inputSchema: noInputSchema,
    async run(raw, deps) {
      const input = parseInput('instances_list', noInputSchema, raw)
      if (!input.ok) return input.result
      const all = await deps.port.listInstances()
      const allowed = new Set(deps.grant?.instanceIds ?? [])
      return success({ instances: all.filter((instance) => allowed.has(instance.id)) })
    },
  },
  {
    name: 'instances_create',
    description:
      'Create a managed instance and add it to this session scope. Set minecraft to a version such as "1.20.1" and fabricLoader to a concrete version such as "0.16.14", or "latest". "latest" is resolved to the current stable loader and that version is what gets stored. The fields are not named version or loader.',
    requiresPair: true,
    inputSchema: instancesCreateSchema,
    async run(raw, deps) {
      const input = parseInput('instances_create', instancesCreateSchema, raw)
      if (!input.ok) return input.result
      if (!deps.grant?.allowNewInstances)
        return failure(
          agentError('denied', 'This session cannot create instances', { retryable: false }),
        )
      let created
      try {
        created = await deps.port.createInstance(input.data)
      } catch (error) {
        return failure(caught(error))
      }
      deps.rememberInstance(created.id)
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
    name: 'instances_delete',
    description:
      'Remove an instance this session created or was granted. deleteFiles defaults to true and deletes the instance directory, so a mistaken create can be cleaned up.',
    requiresPair: true,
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
      deps.forgetInstance(id)
      return success({ deleted: id, deleteFiles: input.data.deleteFiles ?? true })
    },
  },
  {
    name: 'vfs_list',
    description:
      'List one directory inside a granted writable root. Symlinks are reported and not followed. With no path, only the granted roots are listed. mods, instance.json, and other paths outside the grant are omitted and vfs_read will not open them.',
    requiresPair: true,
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
          writableRoots: scope.roots,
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
    requiresPair: true,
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
          writableRoots: scope.roots,
          changesRoot: deps.changesRoot,
        },
        input.data.offset,
        input.data.limit,
      )
    },
  },
  {
    name: 'vfs_grep',
    description: 'Search granted text files with a bounded regular expression.',
    requiresPair: true,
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
        roots: scope.roots as readonly WritableRoot[],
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
    requiresPair: true,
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
          writableRoots: scope.roots,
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
    requiresPair: true,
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
        writableRoots: scope.roots,
      })
    },
  },
  {
    name: 'vfs_delete',
    description: 'Delete one text file inside a granted root when expectedHash still matches.',
    requiresPair: true,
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
          writableRoots: scope.roots,
          changesRoot: deps.changesRoot,
          signal: deps.signal,
        },
        asContentHash(input.data.expectedHash),
      )
    },
  },
  {
    name: 'accounts_list',
    description:
      'List accounts the launcher can already launch. The account with launchWillUse true is used when launch omits user. Pass accounts[].id as launch.user. This does not log in and does not return tokens. The word offline is an authority alias, not an account id.',
    requiresPair: true,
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
      'Search Modrinth for projects. Pass instanceId so results match that instance Minecraft version and loader. Each hit.best.ref is a modrinth:<projectId>@<versionId> ready for install_plan. Nothing is downloaded.',
    requiresPair: true,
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
            query: input.data.query,
            instanceId: input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined,
            limit: input.data.limit,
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
      'List Modrinth versions for a project id or slug. With instanceId, only versions for that Minecraft version and loader are returned. Each version.ref is ready for install_plan.',
    requiresPair: true,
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
            project: input.data.project,
            instanceId: input.data.instanceId ? asInstanceId(input.data.instanceId) : undefined,
            limit: input.data.limit,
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
    requiresPair: true,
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
      'Stage a market ref and, by default, its required Modrinth dependencies. Optional dependencies stay out unless includeOptional names them. A blocked plan stages nothing. Nothing is copied until install_apply.',
    requiresPair: true,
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
    requiresPair: true,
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
    name: 'install_apply',
    description:
      'Apply the pending install manifest. side server or both also copies server-eligible jars into instance/server/mods. Client-only mods (Modrinth server_side unsupported) are skipped. Returns a taskId immediately.',
    requiresPair: true,
    inputSchema: installApplySchema,
    async run(raw, deps) {
      const input = parseInput('install_apply', installApplySchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      return startTask(deps, (signal) => deps.port.applyInstall(id, signal, input.data.side ?? 'client'))
    },
  },
  {
    name: 'import_modpack',
    description: 'Import a local modpack archive into a new instance. Returns a taskId.',
    requiresPair: true,
    inputSchema: importModpackSchema,
    async run(raw, deps) {
      const input = parseInput('import_modpack', importModpackSchema, raw)
      if (!input.ok) return input.result
      if (!deps.grant?.allowNewInstances)
        return failure(
          agentError('denied', 'This session cannot import instances', { retryable: false }),
        )
      return startTask(deps, async (signal) => {
        const imported = await deps.port.importModpack(input.data.path, signal)
        deps.rememberInstance(imported.instanceId)
        return imported
      })
    },
  },
  {
    name: 'runtime_install',
    description:
      'Install the Minecraft runtime already stored on the instance. Set that version with instances_create minecraft and fabricLoader; this tool does not accept version or loader. side client installs the client. side server installs the dedicated server. Returns a taskId.',
    requiresPair: true,
    inputSchema: runtimeInstallSchema,
    async run(raw, deps) {
      const input = parseInput('runtime_install', runtimeInstallSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      return startTask(deps, (signal) =>
        deps.port.installRuntime(id, signal, input.data.side ?? 'client'),
      )
    },
  },
  {
    name: 'launch',
    description:
      'Launch the instance. Omit user to launch the account accounts_list marks launchWillUse. user is that account id, not the word offline. side server launches a dedicated server. Returns a taskId. The account token is not returned.',
    requiresPair: true,
    inputSchema: launchSchema,
    async run(raw, deps) {
      const input = parseInput('launch', launchSchema, raw)
      if (!input.ok) return input.result
      const id = asInstanceId(input.data.instanceId)
      const scope = scoped(deps, id)
      if ('code' in scope) return failure(scope)
      return startTask(deps, (signal) =>
        deps.port.launch(id, signal, { side: input.data.side, user: input.data.user }),
      )
    },
  },
  {
    name: 'processes_list',
    description:
      'List Minecraft processes for one instance. instanceId is required. ready is true only when phase is "window-ready", which means process stdout contained a window marker such as LWJGL, OpenAL, a resource reload, or "Preparing level". A running game can already have written KubeJS lines to latest.log while ready is false. Use logs_read with name "latest.log" to confirm startup. logUpdated is true when that log was written after this process was launched.',
    requiresPair: true,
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
    requiresPair: true,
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
    requiresPair: true,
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
    name: 'task_status',
    description: 'Poll a task started by this session.',
    requiresPair: true,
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
    requiresPair: true,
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
    name: 'session_revoke',
    description: 'Revoke this paired session.',
    requiresPair: true,
    inputSchema: noInputSchema,
    async run(raw) {
      const input = parseInput('session_revoke', noInputSchema, raw)
      if (!input.ok) return input.result
      return success({ revoke: true })
    },
  },
]

export function commandByName(name: string) {
  return agentCommands.find((command) => command.name === name)
}
