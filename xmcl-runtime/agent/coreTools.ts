import {
  asContentHash,
  asInstanceId,
  VirtualPathSchema,
  type AgentBubblePayload,
  type AgentBubbleTone,
  type AgentConversationKey,
  type AgentDynamicToolResult,
  type AgentDynamicToolSummary,
  type AgentToolPresentation,
  type AgentUiConfirmDecision,
  type AgentUiConfirmPayload,
  type InstanceId,
} from '@xmcl/runtime-api'
import { createHash, randomUUID } from 'node:crypto'
import type { ControlDeps } from '../agentControl/registry'
import {
  grepVirtualFiles,
  listVirtualDirectory,
  readVirtualFile,
  readVirtualFileTail,
  writeVirtualFile,
} from '../agentControl/vfs'
import type { AgentArtifactStore } from './artifacts'
import type { AgentSkillStore } from './skills'
import { invokeTool, listTools } from './dynamicTools'
import type { AgentTool } from './loop'
import type { AgentRendererBridge } from './rendererBridge'
import type { LlmImagePart } from '@xmcl/runtime-api'
import type { StudioToolImageAttachment, StudioVisualToolData } from '../agentControl/studioCommands'
import {
  createAgentTools,
  multimodalResult,
  wrapAgentToolsWithErrorNormalization,
  wrapAgentToolsWithResultSpill,
  type AgentToolDefinition,
} from './toolSupport'

export const LAUNCHER_EXCLUDED_MAIN_TOOLS: ReadonlySet<string> = new Set([
  // Top-level VFS tools already exposed directly via read/write/search/vfs_rm
  'vfs_list',
  'vfs_read',
  'vfs_write',
  'vfs_delete',
  'vfs_grep',
  // Note: vfs_rollback is intentionally NOT excluded because main write() produces real changeIds.
  // Read-only VFS duplicates already directly readable via read()
  'resourcepacks_list',
  'shaderpacks_list',
  'saves_list',
  'logs_read',
  'launches_list',
  'launch_evidence_read',
  // Pure read-only status/list tools replaced by Virtual Resources (v:*)
  'instances_list',
  'accounts_list',
  'processes_list',
  'install_status',
  'java_list',
  'system_info',
  'versions_list',
  // CSS-agent-only tools out of scope for the launcher agent
  'custom_css_get',
  'custom_css_set',
])

const ALLOWLISTED_INSTANCE_JSON_FIELDS = new Set<string>([
  'name',
  'author',
  'description',
  'url',
  'icon',
  'minMemory',
  'maxMemory',
  'vmOptions',
  'mcOptions',
  'fastLaunch',
  'hideLauncher',
  'showLog',
  'disableAuthlibInjector',
  'disableElyByAuthlib',
  'assignMemory',
  'prependCommand',
  'preExecuteCommand',
])

const HIGH_RISK_INSTANCE_JSON_FIELDS = new Set<string>([
  'prependCommand',
  'preExecuteCommand',
])

const WRITE_ALLOWLIST_PREFIXES = [
  'config/',
  'kubejs/',
  'defaultconfigs/',
  'scripts/',
  'datapacks/',
  'server/',
]

const WRITE_ALLOWLIST_FILES = new Set<string>([
  'optionsshaders.txt',
])

export interface SubagentRunInput {
  task: string
  role?: 'creative' | 'modpack' | 'troubleshoot' | 'general'
  instancePath?: string
  maxTurns?: number
}

export interface SubagentRunOutput {
  summary: string
  presentation?: AgentToolPresentation
  turns: number
  toolCalls: number
  truncated?: boolean
}

export interface CreateMainAgentToolsDeps {
  key: AgentConversationKey
  /** Active Minecraft instance path for VFS/instance-scoped tools (decoupled from unified personal scope). */
  instancePath?: string
  /** Currently selected launcher account id (from renderer user context). */
  selectedUserId?: string
  /** Currently selected Minecraft player profile name (from renderer user context). */
  selectedProfileName?: string
  /** Currently selected Minecraft player profile UUID (from renderer user context). */
  selectedProfileId?: string
  /** Bound XMCL Together dedicated server serviceId for the active instance, if any. */
  dedicatedServiceId?: string
  /** Active server management target tab (`local`, `together`, or `remote`) when known. */
  serverTarget?: 'local' | 'together' | 'remote'
  controlDeps: ControlDeps
  skills: AgentSkillStore
  artifacts: AgentArtifactStore
  rendererBridge: AgentRendererBridge
  confirm: (payload: AgentUiConfirmPayload) => Promise<AgentUiConfirmDecision>
  readonly?: boolean
  /** Emit a short companion speech bubble to the launcher's bottom-right overlay. */
  emitBubble?: (bubble: AgentBubblePayload) => void
  /** Spawn an isolated child subagent run for focused multi-step work (creative studio, crash diagnosis, modpack planning). */
  runSubagent?: (input: SubagentRunInput, signal?: AbortSignal) => Promise<SubagentRunOutput>
  /** True when creating tools inside a spawned subagent (prevents recursive spawning). */
  isSubagent?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function normalizeVirtualPath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
}

function hashRevision(content: string): string {
  return `sha256:${createHash('sha256').update(content, 'utf8').digest('hex')}`
}

function isWritableVirtualFile(path: string): boolean {
  if (WRITE_ALLOWLIST_FILES.has(path)) return true
  return WRITE_ALLOWLIST_PREFIXES.some(prefix => path.startsWith(prefix))
}

function normalizeSearchText(value: string): string {
  return value
    .toLocaleLowerCase('en-US')
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function termVariants(term: string): string[] {
  const variants = [term]
  if (term.length > 3 && term.endsWith('s') && !term.endsWith('ss')) {
    variants.push(term.slice(0, -1))
  } else if (term.length > 2 && !term.endsWith('s')) {
    variants.push(`${term}s`)
  }
  return variants
}

function scoreToolMatch(tool: AgentDynamicToolSummary, prefix?: string, query?: string): number {
  if (prefix && !tool.name.startsWith(prefix)) return 0
  if (!query) return 1
  const normalizedQuery = normalizeSearchText(query)
  if (!normalizedQuery) return 1

  const nameNorm = normalizeSearchText(tool.name)
  const descNorm = normalizeSearchText(tool.description)
  const terms = normalizedQuery.split(' ').filter(Boolean)

  let score = 0
  if (nameNorm === normalizedQuery || tool.name.toLowerCase() === query.trim().toLowerCase()) {
    score += 30
  } else if (nameNorm.includes(normalizedQuery)) {
    score += 14
  } else if (descNorm.includes(normalizedQuery)) {
    score += 6
  }

  let matchedTerms = 0
  for (const term of terms) {
    const variants = termVariants(term)
    let termScore = 0
    if (variants.some(v => nameNorm.includes(v))) termScore += 8
    if (variants.some(v => descNorm.includes(v))) termScore += 2
    if (termScore > 0) {
      matchedTerms += 1
      score += termScore
    }
  }

  if (matchedTerms === 0) return 0
  if (terms.length > 1 && matchedTerms === terms.length) {
    score += 10
  }
  return score
}

const UI_BRIDGED_TOOLS: AgentDynamicToolSummary[] = [
  {
    name: 'ui_navigate',
    description: 'Navigate the XMCL launcher UI to a route path.',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', minLength: 1, description: 'Launcher UI route path (e.g. /mods, /setting).' },
      },
      required: ['path'],
    },
  },
  {
    name: 'user_select',
    description: 'Select a Minecraft user account by ID or username.',
    mutating: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Account ID.' },
        name: { type: 'string', description: 'Account username or profile name.' },
        ref: { type: 'string', description: 'Account ID or username.' },
      },
    },
  },
]

function listUnifiedDynamicTools(includeSchema: boolean): AgentDynamicToolSummary[] {
  const mainTools = listTools({ includeSchema }).filter(
    tool => !LAUNCHER_EXCLUDED_MAIN_TOOLS.has(tool.name),
  )
  const uiTools = UI_BRIDGED_TOOLS.map(tool =>
    includeSchema
      ? tool
      : { name: tool.name, description: tool.description, mutating: tool.mutating },
  )
  return [...mainTools, ...uiTools]
}

function getDynamicToolDescriptor(name: string): AgentDynamicToolSummary | undefined {
  return listUnifiedDynamicTools(true).find(tool => tool.name === name)
}

function schemaAcceptsInstanceId(schema?: Record<string, unknown>): boolean {
  if (!schema || !isRecord(schema.properties)) return false
  return 'instanceId' in schema.properties
}

function formatLineRange(content: string, offset?: number, limit?: number, tailLines?: number) {
  const lines = content.split('\n')
  if (typeof tailLines === 'number' && tailLines > 0) {
    const start = Math.max(0, lines.length - tailLines)
    return {
      content: lines.slice(start).join('\n'),
      totalLines: lines.length,
      startLine: start + 1,
      endLine: lines.length,
    }
  }
  if (typeof offset === 'number' || typeof limit === 'number') {
    const start = Math.max(0, (offset ?? 1) - 1)
    const count = Math.max(1, limit ?? 200)
    const slice = lines.slice(start, start + count)
    return {
      content: slice.join('\n'),
      totalLines: lines.length,
      startLine: start + 1,
      endLine: start + slice.length,
      hasMore: start + slice.length < lines.length,
    }
  }
  return { content, totalLines: lines.length }
}

export function createMainAgentTools(deps: CreateMainAgentToolsDeps): AgentTool[] {
  const { key, controlDeps, skills, artifacts, rendererBridge, confirm } = deps
  const isReadonly = deps.readonly === true

  const definitions: AgentToolDefinition[] = key.agentId === 'css'
    ? createCssToolDefinitions(controlDeps, rendererBridge, confirm, isReadonly)
    : createLauncherToolDefinitions(deps)

  const tools = createAgentTools(definitions)
  const normalized = wrapAgentToolsWithErrorNormalization(tools)
  return wrapAgentToolsWithResultSpill(
    normalized,
    (content, toolName) => artifacts.write(key, content, toolName),
  )
}

function createCssToolDefinitions(
  controlDeps: ControlDeps,
  rendererBridge: AgentRendererBridge,
  confirm: (payload: AgentUiConfirmPayload) => Promise<AgentUiConfirmDecision>,
  readonly: boolean,
): AgentToolDefinition[] {
  return [
    {
      name: 'read_css',
      description: 'Read the current global XMCL custom CSS document and enabled state.',
      readonly: true,
      parameters: { type: 'object', properties: {} },
      async execute() {
        if (!controlDeps.port.getCustomCss) {
          return { ok: false, error: 'Custom CSS is not supported in this runtime.' }
        }
        return controlDeps.port.getCustomCss()
      },
    },
    {
      name: 'write_css',
      description: 'Update the global XMCL custom CSS document and optionally enable or disable it.',
      parameters: {
        type: 'object',
        properties: {
          css: { type: 'string', description: 'Full CSS content to write.' },
          enabled: { type: 'boolean', description: 'Whether custom CSS should be enabled.' },
        },
      },
      async execute(args: { css?: string; enabled?: boolean }) {
        if (readonly) {
          return { ok: false, error: 'Cannot write custom CSS in read-only mode.' }
        }
        if (!controlDeps.port.setCustomCss) {
          return { ok: false, error: 'Custom CSS is not supported in this runtime.' }
        }
        const decision = await confirm({
          title: 'Update custom CSS',
          description: 'Save changes to the global XMCL custom CSS.',
          details: [
            ...(args.css !== undefined ? [`Length: ${args.css.length} chars`] : []),
            ...(args.enabled !== undefined ? [`Enabled: ${args.enabled ? 'yes' : 'no'}`] : []),
          ],
          confirmLabel: 'Save',
          risk: 'medium',
          actionId: 'write_css',
        })
        if (decision === 'decline') {
          return { ok: false, error: 'User declined custom CSS update.' }
        }
        return controlDeps.port.setCustomCss({ css: args.css, enabled: args.enabled })
      },
    },
    {
      name: 'query_dom',
      description: 'Query DOM elements in the launcher UI matching a CSS selector.',
      readonly: true,
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', minLength: 1 },
          limit: { type: 'number' },
        },
        required: ['selector'],
      },
      async execute(args: { selector: string; limit?: number }) {
        return rendererBridge.inspectDom('query_dom', args)
      },
    },
    {
      name: 'get_computed_style',
      description: 'Read computed CSS styles for an element matching a CSS selector.',
      readonly: true,
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string', minLength: 1 },
          properties: { type: 'array', items: { type: 'string' } },
        },
        required: ['selector'],
      },
      async execute(args: { selector: string; properties?: string[] }) {
        return rendererBridge.inspectDom('get_computed_style', args)
      },
    },
    {
      name: 'get_dom_outline',
      description: 'Inspect a compact DOM outline of the launcher UI.',
      readonly: true,
      parameters: {
        type: 'object',
        properties: {
          selector: { type: 'string' },
          maxDepth: { type: 'number' },
        },
      },
      async execute(args: { selector?: string; maxDepth?: number }) {
        return rendererBridge.inspectDom('get_dom_outline', args)
      },
    },
  ]
}

function createLauncherToolDefinitions(deps: CreateMainAgentToolsDeps): AgentToolDefinition[] {
  const { key, controlDeps, skills, artifacts, rendererBridge, confirm } = deps
  const isReadonly = deps.readonly === true
  const effectiveInstancePath = deps.instancePath || key.scope
  const instanceId: InstanceId = asInstanceId(effectiveInstancePath)

  const resolveInstanceRoot = (): string => {
    const root = controlDeps.port.instanceRoot(instanceId)
    if (!root) throw new Error(`Instance not found: ${effectiveInstancePath}`)
    return root
  }
  const forbiddenRoots: readonly string[] | undefined = undefined

  const definitions: AgentToolDefinition[] = [
    {
      name: 'read',
      description: 'Read an instance VFS directory/file, artifact, or virtual resource (`v:skills/`, `v:tools/`, `v:system`, `v:instances`, `v:accounts`, `v:java`, `v:versions`, `v:manifest`, `v:server`, `v:remote`, `v:processes`).',
      readonly: true,
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', minLength: 1, description: 'Relative VFS path, artifact path, or v:* virtual resource.' },
          offset: { type: 'number', description: 'Optional 1-based line offset (or character offset for artifacts).' },
          limit: { type: 'number', description: 'Optional max lines (or characters for artifacts).' },
          tailLines: { type: 'number', description: 'Optional number of lines from the end of a file.' },
        },
        required: ['path'],
      },
      async execute(args: { path: string; offset?: number; limit?: number; tailLines?: number }, signal?: AbortSignal) {
        const rawPath = String(args.path ?? '').trim()
        if (!rawPath) return { ok: false, error: 'Path is required.' }

        // 1. Virtual resources (v:*)
        if (rawPath.startsWith('v:')) {
          const vPath = rawPath.slice(2).replace(/^\/+/, '')
          if (vPath === 'skills' || vPath === 'skills/') {
            return { skills: await skills.list() }
          }
          if (vPath.startsWith('skills/')) {
            const id = vPath.slice('skills/'.length).replace(/\/+$/, '')
            return skills.read(id)
          }
          if (vPath === 'tools' || vPath === 'tools/') {
            return { tools: listUnifiedDynamicTools(false) }
          }
          if (vPath.startsWith('tools/')) {
            const name = vPath.slice('tools/'.length).replace(/\/+$/, '')
            const tool = getDynamicToolDescriptor(name)
            if (!tool) return { ok: false, error: `Unknown tool: ${name}` }
            return tool
          }
          if (vPath === 'system') {
            if (!controlDeps.port.getSystemInfo) return { ok: false, error: 'System info is unavailable.' }
            return controlDeps.port.getSystemInfo()
          }
          if (vPath === 'instances') {
            const instances = await controlDeps.port.listInstances()
            return { selected: effectiveInstancePath, instances }
          }
          if (vPath === 'accounts') {
            const rawAccounts = await controlDeps.port.listAccounts()
            const selectedAccount = (
              deps.selectedUserId
                ? rawAccounts.find(a => a.id === deps.selectedUserId)
                : undefined
            ) ?? rawAccounts.find(a => a.launchWillUse) ?? rawAccounts[0]
            const accounts = rawAccounts.map(account => ({
              ...account,
              selected: selectedAccount ? account.id === selectedAccount.id : false,
            }))
            const selected = selectedAccount
              ? {
                  id: selectedAccount.id,
                  username: selectedAccount.username,
                  authority: selectedAccount.authority,
                  profileId: deps.selectedProfileId || selectedAccount.profileId,
                  profileName: deps.selectedProfileName || selectedAccount.profileName,
                }
              : deps.selectedProfileName || deps.selectedProfileId
                ? {
                    id: deps.selectedUserId ?? '',
                    profileId: deps.selectedProfileId ?? '',
                    profileName: deps.selectedProfileName ?? '',
                  }
                : null
            return { selected, accounts }
          }
          if (vPath === 'java') {
            if (!controlDeps.port.listJava) return { ok: false, error: 'Java list is unavailable.' }
            return { java: await controlDeps.port.listJava() }
          }
          if (vPath === 'versions' || vPath === 'versions/') {
            if (!controlDeps.port.listLocalVersions) return { ok: false, error: 'Local versions are unavailable.' }
            return { versions: await controlDeps.port.listLocalVersions() }
          }
          if (vPath.startsWith('versions/')) {
            const id = vPath.slice('versions/'.length).replace(/\/+$/, '')
            if (!controlDeps.port.listLocalVersions) return { ok: false, error: 'Local versions are unavailable.' }
            const versions = await controlDeps.port.listLocalVersions()
            const match = versions.find(v => v.id === id)
            return match ?? { ok: false, error: `Local version not found: ${id}` }
          }
          if (vPath === 'manifest') {
            return controlDeps.port.installStatus(instanceId)
          }
          if (vPath === 'server') {
            const [processes, versions] = await Promise.all([
              controlDeps.port.listProcesses(instanceId),
              controlDeps.port.listLocalVersions?.().catch(() => []) ?? Promise.resolve([]),
            ])
            const serverProcesses = processes.filter(p => p.side === 'server')
            let dedicatedServer: unknown = undefined
            if (deps.dedicatedServiceId && controlDeps.port.getDedicatedRentalService) {
              dedicatedServer = await controlDeps.port.getDedicatedRentalService(deps.dedicatedServiceId).catch(() => undefined)
            }
            return {
              running: serverProcesses.length > 0,
              processes: serverProcesses,
              installedVersionsCount: versions.length,
              ...(serverProcesses.length > 0 ? { consoleCommandTool: 'server_console_command' } : {}),
              ...(deps.serverTarget ? { serverTarget: deps.serverTarget } : {}),
              ...(deps.dedicatedServiceId ? { dedicatedServiceId: deps.dedicatedServiceId } : {}),
              ...(dedicatedServer !== undefined ? { dedicatedServer } : {}),
            }
          }
          if (vPath === 'remote') {
            if (!controlDeps.port.testRemoteServer) {
              return { configured: false, note: 'Remote server management is not configured.' }
            }
            return controlDeps.port.testRemoteServer({ instanceId })
          }
          if (vPath === 'processes') {
            return { processes: await controlDeps.port.listProcesses(instanceId) }
          }
          return { ok: false, error: `Unknown virtual resource: ${rawPath}` }
        }

        // 2. Artifacts
        const normalized = normalizeVirtualPath(rawPath)
        if (normalized === 'artifacts') {
          return { artifacts: await artifacts.list(key) }
        }
        if (normalized.startsWith('artifacts/')) {
          return artifacts.read(key, normalized, args.offset, args.limit)
        }

        // 3. Special instance projections
        if (normalized === 'instance.json') {
          const instances = await controlDeps.port.listInstances()
          const current = instances.find(i => i.id === instanceId)
          const rawJson = JSON.stringify(current ?? { id: instanceId }, null, 2)
          return {
            path: 'instance.json',
            revision: hashRevision(rawJson),
            instance: current ?? null,
            content: rawJson,
          }
        }
        if (normalized === 'resourcepacks') {
          if (!controlDeps.port.listResourcePacks) return { ok: false, error: 'Resource packs are unavailable.' }
          return { path: 'resourcepacks', resourcepacks: await controlDeps.port.listResourcePacks(instanceId) }
        }
        if (normalized === 'shaderpacks') {
          if (!controlDeps.port.listShaderPacks) return { ok: false, error: 'Shader packs are unavailable.' }
          return { path: 'shaderpacks', shaderpacks: await controlDeps.port.listShaderPacks(instanceId) }
        }
        if (normalized === 'saves') {
          if (!controlDeps.port.listSaves) return { ok: false, error: 'Saves are unavailable.' }
          return { path: 'saves', saves: await controlDeps.port.listSaves(instanceId) }
        }
        if (normalized === 'launches') {
          if (!controlDeps.port.listLaunches) return { ok: false, error: 'Launch history is unavailable.' }
          return { path: 'launches', launches: await controlDeps.port.listLaunches(instanceId) }
        }
        if (normalized.startsWith('launches/')) {
          const rest = normalized.slice('launches/'.length).split('/').filter(Boolean)
          const launchId = rest[0]!
          const evidenceName = rest[1]
          if (!evidenceName || evidenceName === 'summary.json') {
            if (!controlDeps.port.listLaunches) return { ok: false, error: 'Launch history is unavailable.' }
            const launches = await controlDeps.port.listLaunches(instanceId)
            const target = launchId === 'latest'
              ? launches[0]
              : launches.find(l => l.launchId === launchId)
            if (!target) {
              return { ok: false, error: `Launch not found: ${launchId}` }
            }
            return {
              path: evidenceName ? `launches/${target.launchId}/summary.json` : `launches/${target.launchId}`,
              launch: target,
            }
          }
          if (!controlDeps.port.readLaunchEvidence) return { ok: false, error: 'Launch evidence is unavailable.' }
          if (
            evidenceName !== 'game.log'
            && evidenceName !== 'debug.log'
            && evidenceName !== 'crash-report.txt'
            && evidenceName !== 'launcher-output.log'
          ) {
            return { ok: false, error: `Unknown launch evidence: ${evidenceName}` }
          }
          return controlDeps.port.readLaunchEvidence({
            instanceId,
            launchId,
            evidence: evidenceName,
            tailLines: args.tailLines,
          })
        }
        if (normalized.startsWith('remote/server/')) {
          return { ok: false, error: 'Remote server file access is not configured on this instance.' }
        }

        // 4. Instance VFS files & directories
        const instanceRoot = resolveInstanceRoot()
        if (normalized === '' || normalized === '.') {
          const result = await listVirtualDirectory({
            instanceRoot,
            instanceId,
            changesRoot: controlDeps.changesRoot,
            forbiddenRoots,
            signal,
          })
          return result.ok ? result.data : { ok: false, error: result.error }
        }

        const parsedPath = VirtualPathSchema.safeParse(normalized)
        if (!parsedPath.success) {
          return { ok: false, error: `Invalid virtual path: ${normalized}` }
        }

        // Try listing as directory first (handles `mods`, `config`, `logs`, `crash-reports`, etc.),
        // and fall back to reading as a regular file when the target is not a directory.
        const dirResult = await listVirtualDirectory({
          instanceRoot,
          instanceId,
          virtualPath: parsedPath.data,
          changesRoot: controlDeps.changesRoot,
          forbiddenRoots,
          signal,
        })
        if (dirResult.ok) {
          return dirResult.data
        }
        if (dirResult.error.code === 'denied' && dirResult.error.message === 'Not a directory') {
          if (args.tailLines !== undefined && args.offset === undefined && args.limit === undefined) {
            const tailResult = await readVirtualFileTail(
              {
                instanceRoot,
                instanceId,
                virtualPath: parsedPath.data,
                changesRoot: controlDeps.changesRoot,
                forbiddenRoots,
                signal,
              },
              args.tailLines,
            )
            if (tailResult.ok) {
              return {
                path: tailResult.data.path,
                revision: tailResult.data.hash,
                bytes: tailResult.data.bytes,
                content: tailResult.data.content,
                truncated: tailResult.data.truncated,
              }
            }
            return { ok: false, error: tailResult.error }
          }
          const fileResult = await readVirtualFile({
            instanceRoot,
            instanceId,
            virtualPath: parsedPath.data,
            changesRoot: controlDeps.changesRoot,
            forbiddenRoots,
            signal,
          })
          if (fileResult.ok) {
            const ranged = formatLineRange(fileResult.data.content, args.offset, args.limit, args.tailLines)
            return {
              path: fileResult.data.path,
              revision: fileResult.data.hash,
              bytes: fileResult.data.bytes,
              ...ranged,
            }
          }
          return { ok: false, error: fileResult.error }
        }
        return { ok: false, error: dirResult.error }
      },
    },
    {
      name: 'write',
      description: 'Edit an allowlisted instance file (`config/*`, `kubejs/*`, `defaultconfigs/*`, `scripts/*`, `datapacks/*`, `optionsshaders.txt`, `server/*`) or allowlisted non-runtime fields in `instance.json`. Returns a `changeId` for `vfs_rollback`.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', minLength: 1 },
          baseRevision: { type: 'string', description: 'Revision returned by read().' },
          create: { type: 'boolean', description: 'Set true when creating a new file.' },
          content: { type: 'string', description: 'Full file content for rewrite or creation.' },
          replacements: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                oldText: { type: 'string' },
                newText: { type: 'string' },
                all: { type: 'boolean' },
              },
              required: ['oldText', 'newText'],
            },
          },
        },
        required: ['path'],
      },
      async execute(
        args: {
          path: string
          baseRevision?: string
          create?: boolean
          content?: string
          replacements?: Array<{ oldText: string; newText: string; all?: boolean }>
        },
        signal?: AbortSignal,
      ) {
        if (isReadonly) {
          return { ok: false, error: 'Cannot write files in read-only mode.' }
        }
        const normalized = normalizeVirtualPath(String(args.path ?? ''))
        if (!normalized) return { ok: false, error: 'Path is required.' }

        if (normalized.startsWith('remote/server/')) {
          return { ok: false, error: 'Remote server file writes are not supported on this instance.' }
        }

        // Handle instance.json edits
        if (normalized === 'instance.json') {
          if (typeof args.content !== 'string') {
            return { ok: false, error: 'Editing instance.json requires JSON `content` with allowlisted fields.' }
          }
          let parsed: unknown
          try {
            parsed = JSON.parse(args.content)
          } catch {
            return { ok: false, error: 'instance.json content must be valid JSON.' }
          }
          if (!isRecord(parsed)) {
            return { ok: false, error: 'instance.json content must be a JSON object.' }
          }
          const disallowed = Object.keys(parsed).filter(k => !ALLOWLISTED_INSTANCE_JSON_FIELDS.has(k))
          if (disallowed.length > 0) {
            return {
              ok: false,
              error: `Disallowed instance.json fields: ${disallowed.join(', ')}. Use instances_edit for runtime changes.`,
            }
          }
          const isHighRisk = Object.keys(parsed).some(k => HIGH_RISK_INSTANCE_JSON_FIELDS.has(k))
          const decision = await confirm({
            title: 'Update instance.json',
            description: 'Apply settings changes to instance.json.',
            details: Object.keys(parsed).map(k => `${k}: ${JSON.stringify(parsed[k])}`),
            confirmLabel: 'Save',
            risk: isHighRisk ? 'high' : 'medium',
            actionId: 'write:instance.json',
          })
          if (decision === 'decline') {
            return { ok: false, error: 'User declined instance.json edit.' }
          }
          if (!controlDeps.port.editInstance) {
            return { ok: false, error: 'Editing instance.json is not supported in this runtime.' }
          }
          const updated = await controlDeps.port.editInstance({
            instanceId,
            ...(typeof parsed.name === 'string' ? { name: parsed.name } : {}),
            ...(typeof parsed.minMemory === 'number' ? { minMemory: parsed.minMemory } : {}),
            ...(typeof parsed.maxMemory === 'number' ? { maxMemory: parsed.maxMemory } : {}),
            ...(Array.isArray(parsed.vmOptions) && parsed.vmOptions.every((x) => typeof x === 'string')
              ? { vmOptions: parsed.vmOptions as string[] }
              : {}),
          })
          return { ok: true, path: 'instance.json', instance: updated }
        }

        if (!isWritableVirtualFile(normalized)) {
          return {
            ok: false,
            error: `Path "${normalized}" is not in the write allowlist (config/*, kubejs/*, defaultconfigs/*, scripts/*, datapacks/*, optionsshaders.txt, server/*, instance.json).`,
          }
        }

        const parsedPath = VirtualPathSchema.safeParse(normalized)
        if (!parsedPath.success) {
          return { ok: false, error: `Invalid virtual path: ${normalized}` }
        }

        const instanceRoot = resolveInstanceRoot()
        let nextContent: string
        let expectedHash: string | undefined = args.baseRevision

        if (args.replacements && args.replacements.length > 0) {
          const existing = await readVirtualFile({
            instanceRoot,
            instanceId,
            virtualPath: parsedPath.data,
            changesRoot: controlDeps.changesRoot,
            forbiddenRoots,
            signal,
          })
          if (!existing.ok) {
            return { ok: false, error: existing.error }
          }
          if (args.baseRevision && existing.data.hash !== args.baseRevision) {
            return {
              ok: false,
              error: `Revision mismatch for ${normalized}. Re-read the file and retry with revision ${existing.data.hash}.`,
            }
          }
          expectedHash = existing.data.hash
          let updated = existing.data.content
          for (const rep of args.replacements) {
            if (!rep.oldText) {
              return { ok: false, error: 'Replacement oldText must be non-empty.' }
            }
            if (!updated.includes(rep.oldText)) {
              return { ok: false, error: `Replacement text not found in ${normalized}: ${rep.oldText.slice(0, 80)}` }
            }
            updated = rep.all
              ? updated.split(rep.oldText).join(rep.newText)
              : updated.replace(rep.oldText, rep.newText)
          }
          nextContent = updated
        } else if (typeof args.content === 'string') {
          nextContent = args.content
        } else {
          return { ok: false, error: 'Either `content` or `replacements` must be provided.' }
        }

        const details = [`Path: ${normalized}`]
        if (args.replacements?.length) {
          details.push(`Replacements: ${args.replacements.length}`)
        } else {
          details.push(`Bytes: ${Buffer.byteLength(nextContent, 'utf8')}`)
        }
        const decision = await confirm({
          title: args.create ? `Create ${normalized}` : `Write ${normalized}`,
          description: `Modify instance file ${normalized}.`,
          details,
          confirmLabel: 'Write',
          risk: 'medium',
          actionId: 'write',
        })
        if (decision === 'decline') {
          return { ok: false, error: 'User declined file write.' }
        }

        const writeResult = await writeVirtualFile(
          {
            instanceRoot,
            instanceId,
            virtualPath: parsedPath.data,
            changesRoot: controlDeps.changesRoot,
            forbiddenRoots,
            signal,
          },
          {
            kind: 'content',
            content: nextContent,
            expectedHash: args.create ? null : (expectedHash ? asContentHash(expectedHash) : null),
          },
        )
        if (!writeResult.ok) {
          return { ok: false, error: writeResult.error }
        }
        return {
          ok: true,
          path: writeResult.data.path,
          revision: writeResult.data.hash,
          changeId: writeResult.data.changeId,
          created: writeResult.data.created,
        }
      },
    },
    {
      name: 'search',
      description: 'Search built-in skills (`path: "v:skills"`), dynamic tools (`path: "v:tools"`), artifacts (`path: "artifacts/..."`), or grep instance VFS files (`config/*`, `logs`, `crash-reports`, etc.).',
      readonly: true,
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', minLength: 1 },
          path: { type: 'string', description: 'Optional scope: "v:skills", "v:tools", "artifacts/...", or relative VFS directory/file.' },
          prefix: { type: 'string', description: 'Optional tool name prefix when path is "v:tools".' },
          ignoreCase: { type: 'boolean' },
          offset: { type: 'number' },
          limit: { type: 'number' },
        },
        required: ['query'],
      },
      async execute(
        args: { query: string; path?: string; prefix?: string; ignoreCase?: boolean; offset?: number; limit?: number },
        signal?: AbortSignal,
      ) {
        const query = String(args.query ?? '').trim()
        if (!query) return { ok: false, error: 'Query is required.' }
        const scopePath = args.path?.trim()

        if (scopePath === 'v:skills' || scopePath === 'v:skills/') {
          const limit = Math.min(Math.max(1, args.limit ?? 10), 20)
          return { skills: await skills.search(query, limit) }
        }

        if (scopePath === 'v:tools' || scopePath === 'v:tools/') {
          const allTools = listUnifiedDynamicTools(false)
          const scored = allTools
            .map((tool, index) => ({
              tool,
              index,
              score: scoreToolMatch(tool, args.prefix, query),
            }))
            .filter(entry => entry.score > 0)
            .sort((a, b) => b.score - a.score || a.index - b.index)
          const limit = Math.min(Math.max(1, args.limit ?? 20), 100)
          const offset = Math.max(0, args.offset ?? 0)
          return {
            tools: scored.slice(offset, offset + limit).map(entry => entry.tool),
            total: scored.length,
          }
        }

        if (scopePath && normalizeVirtualPath(scopePath).startsWith('artifacts/')) {
          return artifacts.grep(
            key,
            normalizeVirtualPath(scopePath),
            query,
            args.ignoreCase ?? true,
            args.offset,
            args.limit,
          )
        }

        const instanceRoot = resolveInstanceRoot()
        const normalizedScope = scopePath ? normalizeVirtualPath(scopePath) : undefined
        const parsedScope = normalizedScope ? VirtualPathSchema.safeParse(normalizedScope) : undefined
        if (parsedScope && !parsedScope.success) {
          return { ok: false, error: `Invalid virtual path: ${normalizedScope}` }
        }

        const grepResult = await grepVirtualFiles({
          instanceRoot,
          path: parsedScope?.data,
          pattern: query,
          ignoreCase: args.ignoreCase !== false,
          offset: args.offset,
          limit: args.limit ?? 50,
          forbiddenRoots,
        })
        return grepResult.ok ? grepResult.data : { ok: false, error: grepResult.error }
      },
    },
    {
      name: 'invoke_tool',
      description: 'Execute a dynamic XMCL launcher tool with strict JSON arguments. Discover tools via `search({ path: "v:tools", query })` and inspect schemas via `read({ path: "v:tools/<name>" })`.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1 },
          args: { type: 'object', additionalProperties: true },
        },
        required: ['name'],
      },
      async execute(args: { name: string; args?: Record<string, unknown> }): Promise<unknown> {
        const toolName = String(args.name ?? '').trim()
        const toolArgs = isRecord(args.args) ? args.args : {}

        if (LAUNCHER_EXCLUDED_MAIN_TOOLS.has(toolName)) {
          return {
            ok: false,
            error: {
              code: 'not_found',
              message: `Unknown tool: ${toolName}`,
              retryable: false,
            },
          }
        }

        if (toolName === 'ui_navigate') {
          const path = typeof toolArgs.path === 'string' ? toolArgs.path.trim() : ''
          if (!path) {
            return {
              ok: false,
              error: { code: 'validation', message: 'ui_navigate requires a non-empty `path` string.', retryable: true },
              schema: UI_BRIDGED_TOOLS[0]!.inputSchema,
            }
          }
          const data = await rendererBridge.navigate(path)
          return { ok: true, data }
        }

        if (toolName === 'user_select') {
          const ref = String(toolArgs.id ?? toolArgs.name ?? toolArgs.ref ?? '').trim()
          if (!ref) {
            return {
              ok: false,
              error: { code: 'validation', message: 'user_select requires `id`, `name`, or `ref`.', retryable: true },
              schema: UI_BRIDGED_TOOLS[1]!.inputSchema,
            }
          }
          const accounts = await controlDeps.port.listAccounts()
          const needle = ref.toLowerCase()
          const matched = accounts.find(
            a => a.id.toLowerCase() === needle
              || a.username.toLowerCase() === needle
              || a.profileName.toLowerCase() === needle,
          )
          if (!matched) {
            return {
              ok: false,
              error: { code: 'not_found', message: `Account not found: ${ref}`, retryable: false },
            }
          }
          const data = await rendererBridge.selectAccount(matched.id)
          return { ok: true, data: { ...data, account: matched } }
        }

        let invokeArgs = toolArgs
        if (invokeArgs.instanceId === undefined) {
          const descriptor = getDynamicToolDescriptor(toolName)
          if (schemaAcceptsInstanceId(descriptor?.inputSchema)) {
            invokeArgs = { ...invokeArgs, instanceId }
          }
        }
        // Auto-inject active serverTarget / dedicatedServiceId for unified server diagnosis/wait tools
        if (
          toolName === 'server_diagnose' ||
          toolName === 'server_logs_search' ||
          toolName === 'server_wait_ready'
        ) {
          if (invokeArgs.target === undefined && deps.serverTarget) {
            invokeArgs = { ...invokeArgs, target: deps.serverTarget }
          }
          if (invokeArgs.serviceId === undefined && deps.dedicatedServiceId) {
            invokeArgs = { ...invokeArgs, serviceId: deps.dedicatedServiceId }
          }
        }

        const result = await invokeTool(toolName, invokeArgs, {
          deps: {
            ...controlDeps,
            renderModelPreview: controlDeps.renderModelPreview
              ?? ((payload, signal) => rendererBridge.renderPreview(payload, { signal })),
          },
          confirm: isReadonly
            ? async () => 'decline'
            : confirm,
          skipConfirm: false,
        })

        if (result.ok && isRecord(result.data) && Array.isArray((result.data as StudioVisualToolData).__images)) {
          const rawData = result.data as StudioVisualToolData
          const attachments = rawData.__images as StudioToolImageAttachment[]
          const imageParts: LlmImagePart[] = []
          const savedPaths: string[] = []
          for (const attachment of attachments) {
            if (!attachment?.data || !attachment.mimeType) continue
            imageParts.push({
              type: 'image',
              mimeType: attachment.mimeType,
              data: attachment.data,
            })
            try {
              const info = await artifacts.writeBinary(key, Buffer.from(attachment.data, 'base64'), toolName, 'png')
              savedPaths.push(info.path)
            } catch {
              // Ignore artifact persistence failure; still deliver inline image to LLM
            }
          }
          const sanitizedData: Record<string, unknown> = { ...rawData }
          delete sanitizedData.__images
          // Keep the rich UI presentation (base64 image preview + 3D model/blueprint payload) out of
          // the LLM's text tool result so it neither bloats context nor triggers the 32KB spill
          // wrapper, while attaching it directly to `AgentToolResult.presentation` for chat display!
          const presentation = sanitizedData.presentation
          delete sanitizedData.presentation
          if (savedPaths.length > 0) {
            sanitizedData.artifactImages = savedPaths
          }
          if (imageParts.length > 0) {
            return multimodalResult({ ...result, data: sanitizedData }, imageParts, presentation)
          }
          return presentation !== undefined
            ? {
                __agentToolResult: true as const,
                content: [{ type: 'text' as const, text: JSON.stringify({ ...result, data: sanitizedData }) }],
                details: { ...result, data: sanitizedData },
                presentation,
              }
            : { ...result, data: sanitizedData }
        }

        return result
      },
    },
  ]

  if (deps.emitBubble) {
    const emitBubble = deps.emitBubble
    definitions.push({
      name: 'notify_bubble',
      description:
        'Pop a brief in-game-style companion speech bubble at the bottom-right corner of the launcher (1–2 short sentences max, <= 140 chars). Only use for final outcomes or key milestones — do not emit intermediate thinking/progress bubbles; the final assistant reply automatically appears as a bubble when chat is closed.',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', minLength: 1, maxLength: 160, description: 'Short, conversational 1–2 sentence bubble text.' },
          tone: { type: 'string', enum: ['chat', 'info', 'success', 'warning'], description: 'Visual accent tone (default "chat").' },
          actionLabel: { type: 'string', maxLength: 32, description: 'Optional short button label on the bubble (e.g. "Open Skins", "View Chat").' },
          route: { type: 'string', description: 'Optional launcher route to navigate to when clicked (e.g. "/me", "/blueprints", "/resourcepacks", "/save").' },
          durationMs: { type: 'number', minimum: 2500, maximum: 15000, description: 'Auto-dismiss time in ms (default 7000).' },
        },
        required: ['text'],
      },
      async execute(args: { text: string; tone?: AgentBubbleTone; actionLabel?: string; route?: string; durationMs?: number }) {
        const clean = String(args.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 160)
        if (!clean) return { ok: false, error: 'text is required.' }
        const bubble: AgentBubblePayload = {
          id: randomUUID(),
          text: clean,
          tone: args.tone ?? 'chat',
          ...(args.actionLabel?.trim() ? { actionLabel: args.actionLabel.trim().slice(0, 32) } : {}),
          ...(args.route?.trim() ? { route: args.route.trim() } : {}),
          durationMs: typeof args.durationMs === 'number' ? Math.max(2500, Math.min(15000, Math.round(args.durationMs))) : 7000,
          timestamp: Date.now(),
        }
        emitBubble(bubble)
        return { ok: true, id: bubble.id, shown: true }
      },
    })
  }

  if (deps.runSubagent && !deps.isSubagent) {
    const runSubagent = deps.runSubagent
    definitions.push({
      name: 'spawn_subagent',
      description:
        'Delegate a heavy or noisy multi-step task (e.g. designing a 3D model/voxel blueprint/data pack/player skin, deep crash log investigation, or multi-mod installation planning) to an isolated child subagent with its own clean context window. Returns only the concise result + any 3D/image preview presentation so the unified Personal Agent conversation stays clean and fast.',
      parameters: {
        type: 'object',
        properties: {
          task: { type: 'string', minLength: 1, description: 'Clear, self-contained assignment including desired outcome, target project/instance, constraints, and expected result.' },
          role: { type: 'string', enum: ['creative', 'modpack', 'troubleshoot', 'general'], description: 'Specialist focus for the subagent (default "general").' },
          instancePath: { type: 'string', description: 'Optional target Minecraft instance path (defaults to the currently selected instance).' },
          maxTurns: { type: 'number', minimum: 2, maximum: 24, description: 'Maximum tool-calling turns for the subagent (default 14).' },
        },
        required: ['task'],
      },
      async execute(args: SubagentRunInput, signal?: AbortSignal) {
        const task = String(args.task ?? '').trim()
        if (!task) return { ok: false, error: 'task is required.' }
        const out = await runSubagent(
          {
            task,
            role: args.role ?? 'general',
            instancePath: args.instancePath?.trim() || undefined,
            maxTurns: args.maxTurns,
          },
          signal,
        )
        const payload = {
          ok: true,
          role: args.role ?? 'general',
          turns: out.turns,
          toolCalls: out.toolCalls,
          ...(out.truncated ? { truncated: true } : {}),
          summary: out.summary,
        }
        if (out.presentation) {
          return {
            __agentToolResult: true as const,
            content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
            details: payload,
            presentation: out.presentation,
          }
        }
        return payload
      },
    })
  }

  return definitions
}
