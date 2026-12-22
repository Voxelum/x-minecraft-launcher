import type {
  AgentDynamicToolResult,
  AgentDynamicToolSummary,
  AgentUiConfirmDecision,
  AgentUiConfirmPayload,
} from '@xmcl/runtime-api'
import { toJSONSchema, type ZodType } from 'zod'
import { agentCommands, commandByName, type ControlDeps } from '../agentControl/registry'
import { formatInputError } from '../agentControl/schemas'

export const MUTATING_DYNAMIC_TOOLS = new Set<string>([
  'instances_create',
  'instances_edit',
  'instances_duplicate',
  'instances_delete',
  'vfs_write',
  'vfs_rollback',
  'vfs_delete',
  'install_discard',
  'install_apply',
  'import_modpack',
  'runtime_install',
  'launch',
  'process_stop',
  'task_cancel',
  'custom_css_set',
  'resource_toggle',
  'worlds_import',
  'worlds_export',
  'worlds_clone',
  'version_delete',
  'world_link_server',
  'server_mods_deploy',
  'server_world_backup',
  'server_start',
  'server_stop',
  'server_console_command',
  'remote_service',
  'remote_console_command',
  'remote_file_write',
  'remote_deploy',
  'java_install',
  'instance_repair',
  'mod_dependencies_install',
  'mod_update_stage',
  'model_export',
  'blueprint_export',
  'datapack_export',
  'skin_save',
  'dedicated_server_create',
  'dedicated_server_update',
  'dedicated_server_deploy_instance',
  'dedicated_server_start',
  'dedicated_server_advance',
  'dedicated_server_stop',
  'dedicated_server_console_command',
  'dedicated_server_world_reset',
  'dedicated_server_cancel',
])

const HIGH_RISK_TOOLS = new Set<string>([
  'instances_delete',
  'vfs_delete',
  'install_discard',
  'process_stop',
  'version_delete',
  'server_stop',
  'dedicated_server_create',
  'dedicated_server_cancel',
  'dedicated_server_world_reset',
  'dedicated_server_stop',
])

const HIGH_RISK_REMOTE_SERVICE_ACTIONS = new Set<string>(['uninstall', 'stop', 'restart'])

const STAGED_VFS_RM_PREFIXES = ['mods/', 'resourcepacks/', 'shaderpacks/']

function normalizeVfsRmPath(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/^\/+/, '').replace(/\\/g, '/')
}

export function requiresDynamicToolConfirmation(
  name: string,
  args: Record<string, unknown> = {},
): boolean {
  if (name === 'fetch') {
    const method = (typeof args.method === 'string' ? args.method : 'GET').toUpperCase()
    return method !== 'GET'
  }
  if (name === 'vfs_rm') {
    const normalized = normalizeVfsRmPath(args.path)
    if (STAGED_VFS_RM_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
      return false
    }
    return true
  }
  if (name === 'remote_deploy' && args.previewOnly === true) {
    return false
  }
  return MUTATING_DYNAMIC_TOOLS.has(name)
}

function resolveDynamicToolRisk(name: string, args: Record<string, unknown>): 'high' | 'medium' {
  if (name === 'fetch') {
    const method = (typeof args.method === 'string' ? args.method : 'GET').toUpperCase()
    return method === 'DELETE' ? 'high' : 'medium'
  }
  if (name === 'vfs_rm') {
    return 'high'
  }
  if (name === 'remote_service') {
    const action = typeof args.action === 'string' ? args.action : ''
    return HIGH_RISK_REMOTE_SERVICE_ACTIONS.has(action) ? 'high' : 'medium'
  }
  return HIGH_RISK_TOOLS.has(name) ? 'high' : 'medium'
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function pushDetail(details: string[], label: string, value: unknown) {
  if (value === undefined || value === null || value === '') return
  if (typeof value === 'boolean') {
    details.push(`${label}: ${value ? 'yes' : 'no'}`)
  } else {
    details.push(`${label}: ${String(value)}`)
  }
}

export function describeDynamicToolConfirmation(
  name: string,
  args: Record<string, unknown>,
  description: string,
): AgentUiConfirmPayload {
  const risk = resolveDynamicToolRisk(name, args)
  const details: string[] = []

  switch (name) {
    case 'instances_create': {
      pushDetail(details, 'Name', args.name)
      pushDetail(details, 'Minecraft', args.minecraft)
      pushDetail(details, 'Fabric', args.fabricLoader)
      pushDetail(details, 'Forge', args.forge)
      pushDetail(details, 'Quilt', args.quiltLoader)
      pushDetail(details, 'NeoForge', args.neoForged)
      return {
        title: 'Create instance',
        description,
        details,
        confirmLabel: 'Create',
        risk,
        actionId: name,
      }
    }
    case 'instances_edit': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Name', args.name)
      pushDetail(details, 'Minecraft', args.minecraft)
      if (args.noLoader === true) details.push('Loaders: clear all (vanilla)')
      if (args.clearOtherLoaders === true) details.push('Other loaders: clear')
      if (args.fabricLoader !== undefined) details.push(`Fabric: ${args.fabricLoader === '' ? '(clear)' : String(args.fabricLoader)}`)
      if (args.forge !== undefined) details.push(`Forge: ${args.forge === '' ? '(clear)' : String(args.forge)}`)
      if (args.quiltLoader !== undefined) details.push(`Quilt: ${args.quiltLoader === '' ? '(clear)' : String(args.quiltLoader)}`)
      if (args.neoForged !== undefined) details.push(`NeoForge: ${args.neoForged === '' ? '(clear)' : String(args.neoForged)}`)
      if (args.java !== undefined) details.push(`Java: ${args.java === '' ? '(auto)' : String(args.java)}`)
      pushDetail(details, 'Min memory (MiB)', args.minMemory)
      pushDetail(details, 'Max memory (MiB)', args.maxMemory)
      return {
        title: 'Edit instance',
        description,
        details,
        confirmLabel: 'Save',
        risk,
        actionId: name,
      }
    }
    case 'instances_duplicate': {
      pushDetail(details, 'Instance', args.instanceId)
      return {
        title: 'Duplicate instance',
        description,
        details,
        confirmLabel: 'Duplicate',
        risk,
        actionId: name,
      }
    }
    case 'instances_delete': {
      pushDetail(details, 'Instance', args.instanceId)
      const deleteFiles = args.deleteFiles !== false
      details.push(deleteFiles ? 'Delete files on disk' : 'Keep files on disk')
      return {
        title: 'Delete instance',
        description,
        details,
        confirmLabel: 'Delete',
        risk,
        actionId: name,
      }
    }
    case 'install_discard': {
      pushDetail(details, 'Instance', args.instanceId)
      return {
        title: 'Discard instance manifest',
        description,
        details,
        confirmLabel: 'Discard',
        risk,
        actionId: name,
      }
    }
    case 'install_apply': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Side', args.side)
      return {
        title: 'Apply staged changes',
        description,
        details,
        confirmLabel: 'Apply',
        risk,
        actionId: name,
      }
    }
    case 'import_modpack': {
      pushDetail(details, 'Path', args.path)
      return {
        title: 'Import modpack',
        description,
        details,
        confirmLabel: 'Import',
        risk,
        actionId: name,
      }
    }
    case 'runtime_install': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Side', args.side)
      return {
        title: 'Install Minecraft runtime',
        description,
        details,
        confirmLabel: 'Install',
        risk,
        actionId: name,
      }
    }
    case 'launch': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Side', args.side)
      pushDetail(details, 'Account', args.user)
      return {
        title: 'Launch Minecraft',
        description,
        details,
        confirmLabel: 'Launch',
        risk,
        actionId: name,
      }
    }
    case 'process_stop': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'PID', args.pid)
      if (args.force === true) details.push('Force kill: yes')
      return {
        title: 'Stop game process',
        description,
        details,
        confirmLabel: 'Stop',
        risk,
        actionId: name,
      }
    }
    case 'resource_toggle': {
      const kind = nonEmptyString(args.kind) ?? 'resource'
      const action = nonEmptyString(args.action) ?? 'update'
      const resourceName = nonEmptyString(args.name) ?? ''
      const batchNames = Array.isArray(args.names)
        ? args.names.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : []
      const allNames = Array.from(new Set([...batchNames, ...(resourceName ? [resourceName] : [])]))
      const titlePrefix = action === 'enable'
        ? 'Enable'
        : action === 'disable'
          ? 'Disable'
          : action === 'remove'
            ? 'Stage removal of'
            : 'Update'
      if (allNames.length === 1) {
        details.push(`${kind}: ${allNames[0]}`)
      } else if (allNames.length > 1) {
        const preview = allNames.slice(0, 8).join(', ')
        details.push(`${kind}s (${allNames.length}): ${preview}${allNames.length > 8 ? `, … (+${allNames.length - 8} more)` : ''}`)
      }
      pushDetail(details, 'Instance', args.instanceId)
      const countSuffix = allNames.length > 1 ? ` ${allNames.length} ${kind}s` : ` ${kind}`
      return {
        title: `${titlePrefix}${countSuffix}`,
        description,
        details,
        confirmLabel: action === 'enable' ? 'Enable' : action === 'disable' ? 'Disable' : action === 'remove' ? 'Stage removal' : 'Confirm',
        risk,
        actionId: name,
      }
    }
    case 'worlds_import': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Path', args.path)
      pushDetail(details, 'Name', args.name)
      return {
        title: 'Import world',
        description,
        details,
        confirmLabel: 'Import',
        risk,
        actionId: name,
      }
    }
    case 'worlds_export': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'World', args.world)
      pushDetail(details, 'Destination', args.destination)
      return {
        title: 'Export world',
        description,
        details,
        confirmLabel: 'Export',
        risk,
        actionId: name,
      }
    }
    case 'worlds_clone': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'World', args.world)
      pushDetail(details, 'New name', args.name)
      pushDetail(details, 'Destination instance', args.destinationInstanceId)
      return {
        title: 'Clone world',
        description,
        details,
        confirmLabel: 'Clone',
        risk,
        actionId: name,
      }
    }
    case 'version_delete': {
      pushDetail(details, 'Version', args.id)
      return {
        title: 'Delete local version',
        description,
        details,
        confirmLabel: 'Delete',
        risk,
        actionId: name,
      }
    }
    case 'world_link_server': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'World', args.saveName ?? args.world)
      return {
        title: 'Link world to local server',
        description,
        details,
        confirmLabel: 'Link',
        risk,
        actionId: name,
      }
    }
    case 'server_mods_deploy': {
      pushDetail(details, 'Instance', args.instanceId)
      const files = Array.isArray(args.files) ? args.files : Array.isArray(args.paths) ? args.paths : undefined
      if (files && files.length > 0) {
        details.push(`Mods: ${files.length} selected`)
      } else {
        details.push('Mods: all enabled server-compatible mods')
      }
      return {
        title: 'Deploy mods to local server',
        description,
        details,
        confirmLabel: 'Deploy',
        risk,
        actionId: name,
      }
    }
    case 'server_start': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Version', args.version)
      if (args.nogui !== undefined) pushDetail(details, 'No GUI', args.nogui)
      return {
        title: 'Start local server',
        description,
        details,
        confirmLabel: 'Start',
        risk,
        actionId: name,
      }
    }
    case 'server_stop': {
      pushDetail(details, 'Instance', args.instanceId)
      if (args.force === true) details.push('Force kill: yes')
      return {
        title: 'Stop local server',
        description,
        details,
        confirmLabel: 'Stop',
        risk,
        actionId: name,
      }
    }
    case 'model_export': {
      pushDetail(details, 'Project', args.id)
      pushDetail(details, 'Resource pack', args.packName ?? (args.id ? `xmcl-${String(args.id)}` : undefined))
      pushDetail(details, 'Instance', args.instanceId)
      if (args.enablePack === true) details.push('Enable pack: yes')
      return {
        title: 'Export model resource pack',
        description,
        details,
        confirmLabel: 'Export',
        risk,
        actionId: name,
      }
    }
    case 'blueprint_export': {
      pushDetail(details, 'Project', args.id)
      pushDetail(details, 'Format', args.format ?? 'litematic')
      pushDetail(details, 'File', args.fileName ?? args.id)
      pushDetail(details, 'Save', args.saveName)
      pushDetail(details, 'Instance', args.instanceId)
      return {
        title: 'Export voxel blueprint',
        description,
        details,
        confirmLabel: 'Export',
        risk,
        actionId: name,
      }
    }
    case 'datapack_export': {
      pushDetail(details, 'Project', args.id)
      pushDetail(details, 'Data pack', args.packName ?? (args.id ? `xmcl-${String(args.id)}` : undefined))
      pushDetail(details, 'World save', args.saveName ?? '(global datapacks)')
      if (Array.isArray(args.linkedModelProjectIds) && args.linkedModelProjectIds.length > 0) {
        details.push(`Paired 3D models: ${args.linkedModelProjectIds.join(', ')}`)
      }
      pushDetail(details, 'Instance', args.instanceId)
      return {
        title: 'Export data pack',
        description,
        details,
        confirmLabel: 'Export',
        risk,
        actionId: name,
      }
    }
    case 'skin_save': {
      const target = nonEmptyString(args.target) ?? 'closet'
      const titleMap: Record<string, { title: string; confirmLabel: string }> = {
        closet: { title: 'Save skin to Local Closet', confirmLabel: 'Save' },
        file: { title: 'Export skin PNG file', confirmLabel: 'Export' },
        upload: { title: 'Upload skin to Minecraft account', confirmLabel: 'Upload' },
        closet_and_upload: { title: 'Save skin & upload to Minecraft account', confirmLabel: 'Save & Upload' },
      }
      const meta = titleMap[target] ?? { title: 'Save player skin', confirmLabel: 'Save' }
      pushDetail(details, 'Skin project', args.id)
      pushDetail(details, 'Name', args.name)
      pushDetail(details, 'Target', target)
      pushDetail(details, 'Account', args.userId)
      pushDetail(details, 'Output file', args.outputPath)
      pushDetail(details, 'Replace closet entry', args.replaceClosetSkinId)
      return {
        title: meta.title,
        description,
        details,
        confirmLabel: meta.confirmLabel,
        risk,
        actionId: name,
      }
    }
    case 'remote_service': {
      const action = nonEmptyString(args.action) ?? 'manage'
      const labels: Record<string, { title: string; confirmLabel: string }> = {
        install: { title: 'Install remote server service', confirmLabel: 'Install' },
        uninstall: { title: 'Uninstall remote server service', confirmLabel: 'Uninstall' },
        start: { title: 'Start remote server service', confirmLabel: 'Start' },
        stop: { title: 'Stop remote server service', confirmLabel: 'Stop' },
        restart: { title: 'Restart remote server service', confirmLabel: 'Restart' },
      }
      const label = labels[action] ?? { title: `Remote server service: ${action}`, confirmLabel: 'Confirm' }
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Action', action)
      return {
        title: label.title,
        description,
        details,
        confirmLabel: label.confirmLabel,
        risk,
        actionId: name,
      }
    }
    case 'server_console_command': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Command', args.command)
      pushDetail(details, 'PID', args.pid)
      return {
        title: 'Run local server console command',
        description,
        details,
        confirmLabel: 'Run command',
        risk,
        actionId: name,
      }
    }
    case 'remote_console_command': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Command', args.command)
      return {
        title: 'Run remote server console command',
        description,
        details,
        confirmLabel: 'Run command',
        risk,
        actionId: name,
      }
    }
    case 'remote_file_write': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'File', args.file)
      return {
        title: 'Write remote server file',
        description,
        details,
        confirmLabel: 'Write file',
        risk,
        actionId: name,
      }
    }
    case 'remote_deploy': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Preview only', args.previewOnly)
      return {
        title: 'Deploy instance to remote server',
        description,
        details,
        confirmLabel: 'Deploy',
        risk,
        actionId: name,
      }
    }
    case 'java_install': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Major version', args.majorVersion)
      return {
        title: 'Install Java runtime',
        description,
        details,
        confirmLabel: 'Install',
        risk,
        actionId: name,
      }
    }
    case 'instance_repair': {
      pushDetail(details, 'Instance', args.instanceId)
      return {
        title: 'Repair instance',
        description,
        details,
        confirmLabel: 'Repair',
        risk,
        actionId: name,
      }
    }
    case 'mod_dependencies_install': {
      pushDetail(details, 'Instance', args.instanceId)
      return {
        title: 'Stage missing mod dependencies',
        description,
        details,
        confirmLabel: 'Stage',
        risk,
        actionId: name,
      }
    }
    case 'fetch': {
      const method = (typeof args.method === 'string' ? args.method : 'GET').toUpperCase()
      pushDetail(details, 'Method', method)
      pushDetail(details, 'URL', args.url)
      return {
        title: `Send ${method} request`,
        description,
        details,
        confirmLabel: 'Send',
        risk,
        actionId: name,
      }
    }
    case 'vfs_rm': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Path', args.path)
      return {
        title: 'Delete instance file',
        description,
        details,
        confirmLabel: 'Delete',
        risk,
        actionId: name,
      }
    }
    case 'mod_update_stage': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Policy', args.policy)
      if (args.skipVersion !== undefined) pushDetail(details, 'Skip mismatched MC version', args.skipVersion)
      if (args.releaseOnly !== undefined) pushDetail(details, 'Release only', args.releaseOnly)
      return {
        title: 'Stage mod updates',
        description,
        details,
        confirmLabel: 'Stage',
        risk,
        actionId: name,
      }
    }
    case 'dedicated_server_create': {
      pushDetail(details, 'Offer', args.offerId)
      pushDetail(details, 'Offer version', args.offerVersion)
      pushDetail(details, 'Name', args.name)
      pushDetail(details, 'Subdomain', args.subdomain)
      return {
        title: 'Create dedicated server (billing)',
        description,
        details,
        confirmLabel: 'Subscribe & Create',
        risk,
        actionId: name,
      }
    }
    case 'dedicated_server_update': {
      pushDetail(details, 'Server', args.serviceId)
      pushDetail(details, 'Name', args.name)
      pushDetail(details, 'Subdomain', args.subdomain)
      pushDetail(details, 'Idle auto-stop (min)', args.idleAutoStopMinutes)
      pushDetail(details, 'Online mode', args.onlineMode)
      pushDetail(details, 'MOTD', args.motd)
      pushDetail(details, 'Max players', args.maxPlayers)
      pushDetail(details, 'View distance', args.viewDistance)
      pushDetail(details, 'Difficulty', args.difficulty)
      pushDetail(details, 'Gamemode', args.gamemode)
      pushDetail(details, 'PvP', args.pvp)
      pushDetail(details, 'Whitelist', args.whitelistEnabled)
      return {
        title: 'Update dedicated server settings',
        description,
        details,
        confirmLabel: 'Save',
        risk,
        actionId: name,
      }
    }
    case 'server_world_backup': {
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Label', args.label)
      return {
        title: 'Backup local server world',
        description,
        details,
        confirmLabel: 'Backup World',
        risk,
        actionId: name,
      }
    }
    case 'dedicated_server_deploy_instance': {
      pushDetail(details, 'Server', args.serviceId)
      pushDetail(details, 'Instance', args.instanceId)
      pushDetail(details, 'Online mode', args.onlineMode)
      pushDetail(details, 'MOTD', args.motd)
      pushDetail(details, 'Max players', args.maxPlayers)
      if (Array.isArray(args.excludeMods) && args.excludeMods.length > 0) {
        details.push(`Exclude mods: ${args.excludeMods.join(', ')}`)
      }
      return {
        title: 'Deploy instance to dedicated server',
        description,
        details,
        confirmLabel: 'Deploy',
        risk,
        actionId: name,
      }
    }
    case 'dedicated_server_start': {
      pushDetail(details, 'Server', args.serviceId)
      return {
        title: 'Start dedicated server (billing)',
        description,
        details,
        confirmLabel: 'Start Server',
        risk,
        actionId: name,
      }
    }
    case 'dedicated_server_advance': {
      pushDetail(details, 'Server', args.serviceId)
      pushDetail(details, 'Action', args.action)
      pushDetail(details, 'Force emergency', args.forceEmergency)
      return {
        title: 'Advance dedicated server lifecycle',
        description,
        details,
        confirmLabel: 'Advance',
        risk,
        actionId: name,
      }
    }
    case 'dedicated_server_stop': {
      pushDetail(details, 'Server', args.serviceId)
      pushDetail(details, 'Generation', args.generation)
      return {
        title: 'Stop dedicated server',
        description,
        details,
        confirmLabel: 'Save & Stop',
        risk,
        actionId: name,
      }
    }
    case 'dedicated_server_console_command': {
      pushDetail(details, 'Server', args.serviceId)
      pushDetail(details, 'Command', args.command)
      return {
        title: 'Run dedicated server command',
        description,
        details,
        confirmLabel: 'Run Command',
        risk,
        actionId: name,
      }
    }
    case 'dedicated_server_world_reset': {
      pushDetail(details, 'Server', args.serviceId)
      return {
        title: 'Reset dedicated server world',
        description,
        details,
        confirmLabel: 'Reset World',
        risk,
        actionId: name,
      }
    }
    case 'dedicated_server_cancel': {
      pushDetail(details, 'Server', args.serviceId)
      return {
        title: 'Cancel dedicated server subscription',
        description,
        details,
        confirmLabel: 'Cancel Subscription',
        risk,
        actionId: name,
      }
    }
    default: {
      for (const [key, value] of Object.entries(args)) {
        if (value === undefined || value === null || value === '') continue
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
          details.push(`${key}: ${String(value).slice(0, 120)}`)
        }
        if (details.length >= 6) break
      }
      return {
        title: `Run ${name}`,
        description,
        ...(details.length > 0 ? { details } : {}),
        risk,
        actionId: name,
      }
    }
  }
}

export function isMutatingDynamicTool(name: string): boolean {
  return MUTATING_DYNAMIC_TOOLS.has(name)
}

export function toToolJsonSchema(schema: ZodType): Record<string, unknown> {
  return toJSONSchema(schema) as Record<string, unknown>
}

export function listTools(options?: { includeSchema?: boolean }): AgentDynamicToolSummary[] {
  const includeSchema = options?.includeSchema === true
  return agentCommands.map((command) => {
    const summary: AgentDynamicToolSummary = {
      name: command.name,
      description: command.description,
      mutating: isMutatingDynamicTool(command.name),
    }
    if (includeSchema) {
      summary.inputSchema = toToolJsonSchema(command.inputSchema)
    }
    return summary
  })
}

export interface InvokeDynamicToolOptions {
  deps: ControlDeps
  confirm?: (payload: AgentUiConfirmPayload) => Promise<AgentUiConfirmDecision>
  skipConfirm?: boolean
}

export async function invokeTool(
  name: string,
  args: Record<string, unknown>,
  options: InvokeDynamicToolOptions,
): Promise<AgentDynamicToolResult> {
  const command = commandByName(name)
  if (!command) {
    return {
      ok: false,
      error: {
        code: 'not_found',
        message: `Unknown tool: ${name}`,
        retryable: false,
      },
    }
  }

  const parsed = command.inputSchema.safeParse(args ?? {})
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: 'validation',
        message: formatInputError(name, command.inputSchema, parsed.error),
        retryable: true,
      },
      schema: toToolJsonSchema(command.inputSchema),
    }
  }

  if (requiresDynamicToolConfirmation(name, args ?? {}) && !options.skipConfirm && options.confirm) {
    const decision = await options.confirm(
      describeDynamicToolConfirmation(name, args ?? {}, command.description),
    )
    if (decision === 'decline') {
      return {
        ok: false,
        error: {
          code: 'denied',
          message: 'User declined action',
          retryable: false,
        },
      }
    }
  }

  const result = await command.run(args ?? {}, options.deps)
  if (result.ok) {
    return {
      ok: true,
      data: result.data,
    }
  }
  return {
    ok: false,
    error: {
      code: result.error.code,
      message: result.error.message,
      retryable: result.error.retryable,
    },
  }
}
