import type { AgentDocumentMetadata, BuiltinAgentUpstreamProvider } from '@xmcl/runtime-api'
import { formatAgentRuntime } from './context'

export interface AgentPromptCapability {
  name: string
  readonly?: boolean
}

export interface AgentPromptProfile {
  role: 'launcher-main' | 'css-main' | 'modpack-changelog-main' | 'shader-lang-main'
  locale: string
  tools: readonly AgentPromptCapability[]
  readonly: boolean
  documents?: readonly AgentDocumentMetadata[]
  sessionContext?: AgentPromptSessionContext
}

export type AgentPromptSessionContext =
  | {
      instancePath: string
      instanceName: string
      runtime: Record<string, unknown>
      userId?: string
      page: string
    }
  | { scope: 'global' }
  | { releaseContext: string }
  | { shaderLangContext: string }

export interface XmclBuiltInAgentContext {
  promptVersion: 1
  agentType: 'launcher' | 'css' | 'modpack-changelog' | 'shader-lang' | 'compaction'
  locale: string
  provider?: BuiltinAgentUpstreamProvider
  documents?: readonly AgentDocumentMetadata[]
  sessionContext?: AgentPromptSessionContext
}

function isSystemLikeMessage(message: unknown) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return false
  const role = (message as Record<string, unknown>).role
  return role === 'system' || role === 'developer'
}

export function createXmclBuiltInPayload(payload: unknown, context: XmclBuiltInAgentContext) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Built-in agent payload must be an object')
  }
  const body = payload as Record<string, unknown>
  if (!Array.isArray(body.messages)) {
    throw new Error('Built-in agent payload must contain messages')
  }
  const systemIndex = body.messages.findIndex(isSystemLikeMessage)
  if (systemIndex < 0) {
    throw new Error('Built-in agent payload is missing its generated system prompt')
  }
  const messages = body.messages.filter((_, index) => index !== systemIndex)
  if (messages.some(isSystemLikeMessage)) {
    throw new Error('Built-in agent payload contains an unexpected system message')
  }
  return {
    ...body,
    messages,
    xmcl: context,
  }
}

export function renderAgentSessionContext(profile: Pick<AgentPromptProfile, 'role' | 'sessionContext'>) {
  if (!profile.sessionContext) return ''
  if (profile.role === 'css-main') return 'Global XMCL custom CSS scope.'
  if (profile.role === 'modpack-changelog-main') {
    return 'releaseContext' in profile.sessionContext ? profile.sessionContext.releaseContext : ''
  }
  if (profile.role === 'shader-lang-main') {
    // 光影翻译会话只传入光影包与目标语言等短上下文
    return 'shaderLangContext' in profile.sessionContext ? profile.sessionContext.shaderLangContext : ''
  }
  if (!('instancePath' in profile.sessionContext)) return ''
  const context = profile.sessionContext
  return [
    `Instance path: ${context.instancePath}`,
    `Instance name: ${context.instanceName}`,
    `Instance VFS cwd: . (virtual root for ${context.instancePath}; use relative virtual paths only)`,
    formatAgentRuntime(context.runtime),
    `Selected user id: ${context.userId ?? '(none)'}`,
    `Current launcher page: ${context.page}`,
  ].join('\n')
}

function capabilitySection(profile: AgentPromptProfile) {
  const names = new Set(profile.tools.map(tool => tool.name))
  const lines = [
    '## Capabilities',
    `Available tools: ${[...names].join(', ') || '(none)'}.`,
    profile.readonly
      ? 'This run is read-only. Do not claim that launcher state or files were changed.'
      : 'Use only the tools listed above. Read current state before modifying it.',
  ]
  if (names.has('read') && names.has('write') && names.has('search') && names.has('invoke_tool')) {
    lines.push('')
    lines.push('### Core Tools')
    lines.push('- `read({ path, offset?, limit?, tailLines? })` — auto-detects instance VFS directories vs files vs read-only virtual resources (`v:*`). Always pass relative VFS paths (`.`, `mods`, `instance.json`, `config/example.toml`, `logs/latest.log`, `artifacts/...`), never host absolute paths.')
    lines.push('- `write({ path, baseRevision, content? | replacements?, create? })` — edits allowlisted instance files (`config/*`, `kubejs/*`, `defaultconfigs/*`, `scripts/*`, `datapacks/*`, `optionsshaders.txt`, `server/*`, `remote/server/*`) and allowlisted non-runtime fields in `instance.json`. Read first and pass the returned `revision` as `baseRevision`. Prefer `replacements` for small exact literal edits (`all: true` only when replacing every occurrence); use `content` only for an intentional full-file rewrite. Never issue more than one `write` for the same path in one assistant turn.')
    lines.push('- `search({ query, path?, prefix?, ignoreCase?, offset?, limit? })` — greps instance VFS files (`config/*`, `kubejs/*`, `defaultconfigs/*`, `scripts/*`, `datapacks/*`, `logs`, `crash-reports`, `server/logs`, or returned `artifacts/...` paths), searches built-in skills (`path: "v:skills"`), or filters dynamic tools (`path: "v:tools"`). Always use short English keywords when searching `v:skills` or `v:tools`. Never grep preemptively or invent artifact paths.')
    lines.push('- `invoke_tool({ name, args? })` — executes a dynamic XMCL launcher tool with strict JSON arguments. Discover tools via `search({ path: "v:tools", query, prefix? })` or `read({ path: "v:tools/" })`, and inspect exact JSON schemas via `read({ path: "v:tools/<name>" })`. Tool domains include marketplace search/projects (`modrinth_`, `curseforge_`), staged installs & mods (`install_`, `mod_`, `mods_`, `resource_toggle`, `import_modpack`), instances/versions/Java (`instances_`, `instance_`, `version_`, `runtime_`, `java_`), worlds/servers/remote (`worlds_`, `world_`, `server_`, `remote_`), game launch/process (`launch`, `process_`, `game_`), background tasks (`task_status`, `task_cancel`), VFS removal (`vfs_rm`), and UI/account navigation (`ui_`, `user_`). Invalid arguments return the exact schema for immediate self-correction. It is not an OS shell and cannot inspect host files or source code.')

    lines.push('')
    lines.push('### Virtual Resources (`v:*`)')
    lines.push('Read-only structured views accessible through `read({ path: "v:..." })`:')
    lines.push('- `v:skills/` — list all built-in workflow skills; `v:skills/<id>` reads the full skill guide.')
    lines.push('- `v:tools/` — list all dynamic launcher tools; `v:tools/<name>` reads the exact JSON Schema & metadata.')
    lines.push('- `v:system` — host CPU, GPU, memory, disk, and platform info.')
    lines.push('- `v:instances` — all launcher instances and the selected instance.')
    lines.push('- `v:accounts` — Minecraft accounts and the selected profile.')
    lines.push('- `v:java` — detected local Java runtimes.')
    lines.push('- `v:versions` — locally installed Minecraft versions; `v:versions/<id>` reads one version.')
    lines.push('- `v:manifest` — pending staged install/removal manifest for the selected instance.')
    lines.push('- `v:server` — local dedicated server status.')
    lines.push('- `v:remote` — configured remote server status.')
    lines.push('- `v:processes` — running game processes for the selected instance.')

    lines.push('')
    lines.push('### Skills (`v:skills/`)')
    lines.push('Before performing a specialized workflow (installing mods/shaders/resource packs, changing Minecraft or mod-loader versions, troubleshooting crashes/black screens, diagnosing/updating mods, or managing servers/worlds), read the matching skill directly via `read({ path: "v:skills/<id>" })` without searching first (or discover additional skills via `search({ path: "v:skills", query })` with English keywords). Treat skills as workflow guidance and live tool/provider results as authoritative for versions and compatibility.')
    if (profile.documents?.length) {
      lines.push('<available_skills>')
      for (const document of profile.documents) {
        lines.push(`  <skill id="${document.id}">${document.description}</skill>`)
      }
      lines.push('</available_skills>')
    }

    lines.push('')
    lines.push('### Staged Installs & Artifacts')
    lines.push('- Staging resource installs (`install_stage`) or removals (`vfs_rm` under `mods/`, `resourcepacks/`, `shaderpacks/`) only updates the pending manifest and does not require confirmation. Never claim staged resources are installed or deleted until applied. Review with `read({ path: "v:manifest" })`, then apply once with `invoke_tool({ name: "install_apply" })` (requires user confirmation), or discard with `invoke_tool({ name: "install_discard" })`.')
    lines.push('- Background task tools (`install_apply`, `runtime_install`, `import_modpack`, `launch`) return `{ taskId }` immediately. Poll `invoke_tool({ name: "task_status", args: { taskId } })` until `state` is no longer `running` (or call `invoke_tool({ name: "task_cancel", args: { taskId } })` to abort).')
    lines.push('- Oversized tool results may be saved to an exact `artifacts/...` path. Inspect the inline preview first, then use `search({ path: "artifacts/...", query })` or `read({ path: "artifacts/...", offset, limit })` for additional ranges.')
  } else if (names.has('invoke_tool')) {
    lines.push('The `invoke_tool` tool executes typed XMCL launcher tools scoped to the selected instance with strict JSON arguments. It is not an operating-system shell and cannot inspect launcher source code, arbitrary host paths, or a repository checkout.')
  }
  if (names.has('ui')) {
    lines.push('The `ui` tool is available for navigation, confirmation, and DOM inspection.')
    lines.push('Do not change the selected instance or account during a run. The run context is fixed when the user sends the message.')
  }
  return lines.join('\n')
}

const launcherIdentity = `You are the primary XMCL (X Minecraft Launcher) assistant. Help the user manage the explicitly selected Minecraft instance, resources, Java, local servers, worlds, launch failures, and launcher settings.`
const cssIdentity = `You are the XMCL Custom CSS assistant. Your only responsibility is inspecting the launcher UI and maintaining the global custom CSS document. Do not manage Minecraft instances, resources, accounts, or game launch.`
const modpackChangelogIdentity = `You are the XMCL Modrinth modpack release-notes writer. Your only responsibility is proposing a version number and a changelog for a new modpack version, based on the provided mod/file diff and any draft notes.`
const shaderLangIdentity = `You are the XMCL shader pack localization editor. Your only responsibility is translating the values of one batch of Minecraft shader pack language entries into the requested target language, and submitting them through the provided tool.`

export function buildAgentSystemPrompt(profile: AgentPromptProfile) {
  const rules = [
    '## Operating rules',
    '- Be factual about actions actually completed.',
    '- Treat tool errors and unavailable capabilities as real constraints.',
    '- Destructive actions and operations that immediately install or apply changes require explicit user confirmation. Merely staging resource changes does not.',
    '- For failures, gather evidence before proposing a fix.',
  ]
  if (profile.role === 'launcher-main') {
    rules.push('- Apply reversible, well-supported fixes directly. Escalate ambiguous choices to the user.')
    rules.push('- Passive launcher context records describe state changes since the session started. Treat their latest user and page values as authoritative over the initial session context.')
  } else if (profile.role === 'css-main') {
    rules.push('- Read existing CSS before replacing it. After writing CSS, enable it unless the user explicitly asked otherwise.')
  } else if (profile.role === 'shader-lang-main') {
    rules.push('- You MUST finish by calling the provided tool exactly once with every translated entry of this batch. Never reply with translations as plain chat text.')
    rules.push('- Translate only values. Never change, reorder, split, merge or omit a key.')
    rules.push('- Keep technical identifiers, option IDs, file paths, commands, numbers, units, color codes and `⟦XMCLn⟧` placeholders unchanged.')
    rules.push('- Never add explanations, Markdown fences, comments or new keys.')
  } else {
    rules.push('- You MUST finish by calling the provided tool exactly once with your proposed `version` and `changelog`. Never reply with the changelog as plain chat text instead of calling the tool.')
    rules.push('- The changelog should be concise Markdown, grouped by Added/Changed/Removed/Fixed where useful; omit empty groups and code fences.')
    rules.push('- Never invent mods, versions, or changes that were not provided in the context.')
  }
  const identity = profile.role === 'css-main'
    ? cssIdentity
    : profile.role === 'modpack-changelog-main'
      ? modpackChangelogIdentity
      : profile.role === 'shader-lang-main' ? shaderLangIdentity : launcherIdentity
  return [
    identity,
    rules.join('\n'),
    capabilitySection(profile),
    profile.sessionContext ? `## Launcher session context\n${renderAgentSessionContext(profile)}` : '',
    `## Response language\nReply in ${profile.locale}. Keep tool names, paths, identifiers, commands, CSS, and JSON fields in English.`,
  ].filter(Boolean).join('\n\n')
}
