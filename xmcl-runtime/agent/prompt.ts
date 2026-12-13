import type {
  AgentSkillMetadata,
  AgentId,
  BuiltInAgentPromptType,
  BuiltinAgentUpstreamProvider,
} from '@xmcl/runtime-api'

export interface AgentPromptCapability {
  name: string
  readonly?: boolean
}

export interface AgentPromptProfile {
  role: 'launcher-main' | 'css-main' | 'modpack-changelog-main' | 'shader-lang-main'
  locale: string
  tools: readonly AgentPromptCapability[]
  readonly: boolean
  skills?: readonly AgentSkillMetadata[]
  sessionContext?: AgentPromptSessionContext
}

export type AgentPromptSessionContext =
  | {
      instancePath: string
      instanceName: string
      runtime: Record<string, unknown>
      userId?: string
      profileName?: string
      profileId?: string
      dedicatedServiceId?: string
      serverTarget?: 'local' | 'together' | 'remote'
      page: string
    }
  | { scope: 'global' }
  | { releaseContext: string }
  | { shaderLangContext: string }

export interface XmclBuiltInAgentContext {
  promptVersion: 1
  agentType: BuiltInAgentPromptType
  locale: string
  provider?: BuiltinAgentUpstreamProvider
  escalationId?: string
  /** Wire-compatible field name read by xmcl-web-api launcherAgentPrompt */
  documents?: readonly AgentSkillMetadata[]
  sessionContext?: AgentPromptSessionContext
}

const runtimeLabels = [
  ['minecraft', 'Minecraft'],
  ['forge', 'Forge'],
  ['neoForged', 'NeoForge'],
  ['fabricLoader', 'Fabric Loader'],
  ['quiltLoader', 'Quilt Loader'],
  ['optifine', 'OptiFine'],
  ['labyMod', 'LabyMod'],
] as const

export function formatAgentRuntime(runtime: Record<string, unknown>) {
  const entries = runtimeLabels.flatMap(([key, label]) => {
    const version = runtime[key]
    return typeof version === 'string' && version ? [`- ${label}: ${version}`] : []
  })
  return entries.length ? ['Runtime:', ...entries].join('\n') : 'Runtime: (none)'
}

export function renderAgentSessionContext(profile: Pick<AgentPromptProfile, 'role' | 'sessionContext'>) {
  if (!profile.sessionContext) return ''
  if (profile.role === 'css-main') return 'Global XMCL custom CSS scope.'
  if (profile.role === 'modpack-changelog-main') {
    return 'releaseContext' in profile.sessionContext ? profile.sessionContext.releaseContext : ''
  }
  if (profile.role === 'shader-lang-main') {
    return 'shaderLangContext' in profile.sessionContext ? profile.sessionContext.shaderLangContext : ''
  }
  if (!('instancePath' in profile.sessionContext)) return ''
  const context = profile.sessionContext
  const lines = [
    `Instance path: ${context.instancePath}`,
    `Instance name: ${context.instanceName}`,
    `Instance VFS cwd: . (virtual root for ${context.instancePath}; use relative virtual paths only)`,
    formatAgentRuntime(context.runtime),
    `Selected user id: ${context.userId ?? '(none)'}`,
  ]
  if (context.profileName || context.profileId) {
    lines.push(
      `Selected Minecraft player: ${context.profileName ?? '(unknown)'}${context.profileId ? ` (UUID: ${context.profileId})` : ''}`,
    )
  }
  if (context.dedicatedServiceId) {
    lines.push(`Bound Together dedicated server: ${context.dedicatedServiceId}`)
  }
  if (context.serverTarget) {
    lines.push(`Active server tab: ${context.serverTarget}`)
  }
  lines.push(`Current launcher page: ${context.page}`)
  return lines.join('\n')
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
    lines.push('- `write({ path, baseRevision, content? | replacements?, create? })` — edits allowlisted instance files (`config/*`, `kubejs/*`, `defaultconfigs/*`, `scripts/*`, `datapacks/*`, `optionsshaders.txt`, `server/*`) and allowlisted non-runtime fields in `instance.json`. Read first and pass the returned `revision` as `baseRevision`. Prefer `replacements` for small exact literal edits (`all: true` only when replacing every occurrence); use `content` only for an intentional full-file rewrite. File writes return a `changeId` that can be undone via `invoke_tool({ name: "vfs_rollback", args: { changeId } })`. Never issue more than one `write` for the same path in one assistant turn.')
    lines.push('- `search({ query, path?, prefix?, ignoreCase?, offset?, limit? })` — greps instance VFS files (`config/*`, `kubejs/*`, `defaultconfigs/*`, `scripts/*`, `datapacks/*`, `logs`, `crash-reports`, `server/logs`, or returned `artifacts/...` paths), searches built-in skills (`path: "v:skills"`), or filters dynamic tools (`path: "v:tools"`). Always use short English keywords when searching `v:skills` or `v:tools`. Never grep preemptively or invent artifact paths.')
    lines.push('- `invoke_tool({ name, args? })` — executes a dynamic XMCL launcher tool with strict JSON arguments. Discover tools via `search({ path: "v:tools", query, prefix? })` or `read({ path: "v:tools/" })`, and inspect exact JSON schemas via `read({ path: "v:tools/<name>" })`. Tool domains include marketplace search/projects (`modrinth_`, `curseforge_`), allowlisted HTTP API queries (`fetch` — see `v:skills/marketplace-api` for direct Modrinth/CurseForge/version API endpoints), staged installs & mods (`install_`, `mod_`, `mods_`, `resource_toggle`, `import_modpack`), instances/versions/Java (`instances_`, `instance_`, `version_`, `runtime_`, `java_`), worlds/servers/remote/P2P (`worlds_`, `world_`, `server_`, `remote_`, `dedicated_server_`, `multiplayer_` — see `v:skills/server-management`, `v:skills/remote-ssh-server`, `v:skills/together-dedicated-server`), creative studios (`mc_assets_`, `model_`, `blueprint_`, `datapack_`, `skin_` — see `v:skills/mc-model-studio`, `v:skills/mc-voxel-builder`, `v:skills/mc-datapack-studio`, `v:skills/mc-skin-studio`), game launch/process (`launch`, `process_`, `game_`), background tasks (`task_status`, `task_cancel`), VFS removal/rollback (`vfs_rm`, `vfs_rollback`), and UI/account navigation (`ui_`, `user_`). Long-running tools such as `game_wait` accept `timeoutMs`. Invalid arguments return the exact schema for immediate self-correction. It is not an OS shell and cannot inspect host files or source code.')
    if (names.has('spawn_subagent')) {
      lines.push('- `spawn_subagent({ task, role?, instancePath?, maxTurns? })` — delegates heavy or noisy multi-step work (creative studio builds, deep crash-log investigation, large modpack operations) into an isolated child context window so your unified Personal Agent conversation stays clean. Only its concise summary and any rendered 3D preview return to this thread.')
    }
    if (names.has('notify_bubble')) {
      lines.push('- `notify_bubble({ text, tone?, actionLabel?, route?, durationMs? })` — pops a brief in-game-style companion speech bubble at the bottom-right corner of the launcher (1–2 crisp sentences, ≤140 chars, no markdown lists). Only use for final finished results or notable milestones — do NOT emit intermediate working/progress bubbles.')
    }

    lines.push('')
    lines.push('### Virtual Resources (`v:*`)')
    lines.push('Read-only structured views accessible through `read({ path: "v:..." })`:')
    lines.push('- `v:skills/` — list all built-in workflow skills; `v:skills/<id>` reads the full skill guide.')
    lines.push('- `v:tools/` — list all dynamic launcher tools; `v:tools/<name>` reads the exact JSON Schema & metadata.')
    lines.push('- `v:system` — host CPU, GPU, memory, disk, and platform info.')
    lines.push('- `v:instances` — all launcher instances and the selected instance.')
    lines.push('- `v:accounts` — Minecraft accounts and the selected player profile (`selected: true`, `profileName`, `profileId`).')
    lines.push('- `v:java` — detected local Java runtimes.')
    lines.push('- `v:versions` — locally installed Minecraft versions; `v:versions/<id>` reads one version.')
    lines.push('- `v:manifest` — pending staged install/removal manifest for the selected instance.')
    lines.push('- `v:server` — local dedicated server status and any bound Together dedicated server (`dedicatedServiceId`, `serverTarget`).')
    lines.push('- `v:remote` — configured remote server status.')
    lines.push('- `v:processes` — running game processes for the selected instance.')

    lines.push('')
    lines.push('### Skills (`v:skills/`)')
    lines.push('Before performing a specialized workflow (installing mods/shaders/resource packs, querying marketplace APIs with `fetch`, creating 3D models/voxel buildings/data packs/player skins, changing Minecraft or mod-loader versions, troubleshooting crashes/black screens, diagnosing/updating mods, or managing servers/worlds), read the matching skill directly via `read({ path: "v:skills/<id>" })` without searching first (or discover additional skills via `search({ path: "v:skills", query })` with English keywords). Treat skills as workflow guidance and live tool/provider results as authoritative for versions and compatibility.')
    if (profile.skills?.length) {
      lines.push('<available_skills>')
      for (const skill of profile.skills) {
        lines.push(`  <skill id="${skill.id}">${skill.description}</skill>`)
      }
      lines.push('</available_skills>')
    }

    lines.push('')
    lines.push('### Staged Installs & Artifacts')
    lines.push('- Staging resource installs (`install_stage`) or removals (`vfs_rm` under `mods/`, `resourcepacks/`, `shaderpacks/`) only updates the pending manifest and does not require confirmation. Never claim staged resources are installed or deleted until applied. Review with `read({ path: "v:manifest" })`, then apply once with `invoke_tool({ name: "install_apply" })` (requires user confirmation), or discard with `invoke_tool({ name: "install_discard" })`.')
    lines.push('- Background task tools (`install_apply`, `runtime_install`, `import_modpack`, `launch`) accept an optional `timeoutMs` (default 30000 ms; pass `0` to return immediately). If the task finishes within `timeoutMs`, the final settled result is returned directly; otherwise `{ taskId, state: "running", timedOut: true }` is returned — poll `invoke_tool({ name: "task_status", args: { taskId } })` until `state` is no longer `running` (or call `invoke_tool({ name: "task_cancel", args: { taskId } })` to abort).')
    lines.push('- Oversized tool results may be saved to an exact `artifacts/...` path. Inspect the inline preview first, then use `search({ path: "artifacts/...", query })` or `read({ path: "artifacts/...", offset, limit })` for additional ranges.')
  }
  return lines.join('\n')
}

const launcherIdentity = `You are the player's personal XMCL (X Minecraft Launcher) companion assistant. You share one continuous conversation across all of the player's Minecraft instances, creative projects (skins, 3D models, voxel blueprints, data packs), worlds, mods, and daily play.`
const cssIdentity = `You are the XMCL Custom CSS assistant. Your only responsibility is inspecting the launcher UI and maintaining the global custom CSS document. Do not manage Minecraft instances, resources, accounts, or game launch.`
const modpackChangelogIdentity = `You are the XMCL Modrinth modpack release-notes writer. Your only responsibility is proposing a version number and a changelog for a new modpack version, based on the provided mod/file diff and any draft notes.`
const shaderLangIdentity = `You are the XMCL shader pack localization editor. Your only responsibility is translating the values of one batch of Minecraft shader pack language entries into the requested target language, and submitting them through the provided tool.`

export function buildAgentSystemPrompt(profile: AgentPromptProfile) {
  const rules = [
    '## Operating rules',
    '- Be factual about actions actually completed.',
    '- Treat tool errors and unavailable capabilities as real constraints.',
    '- Destructive actions and mutating tools automatically trigger a native confirmation dialog in the launcher UI. When the user explicitly asks for an action (such as running a server command like `op`, installing, or restarting), call the tool directly so the confirmation card appears instead of pausing to ask for text confirmation first. Merely staging resource changes does not require confirmation.',
    '- On a running Minecraft server, live admin actions (`op`, `deop`, `whitelist`, `gamerule`, `say`) MUST be sent via the matching `*_console_command` tool (`server_console_command`, `remote_console_command`, or `dedicated_server_console_command`) — never edit `ops.json` on disk while the server is running, because Minecraft does not reload it and overwrites it.',
    '- For server crashes or startup failures, start with `server_diagnose` (and read `v:skills/server-crash-diagnosis`), inspect real crash evidence (`server_logs_search`, `server_mod_inspect`) before modifying mods or configs, prefer server-only mod exclusion (`excludeMods` / `selectedModPaths`) over deleting client mods, back up worlds with `server_world_backup` before world-level recovery, and verify fixes with `server_wait_ready`.',
    '- For local Minecraft client crashes or launch failures, start with `client_diagnose` (and read `v:skills/client-crash-diagnosis`), inspect `mods_diagnose` / `mod_inspect` / `client_logs_search` before modifying mods, use batch `resource_toggle({ kind: "mod", names: [...], action: "disable" | "enable" })` when bisecting unknown mod crashes, and verify fixes with `launch` + `game_wait({ pid, waitFor: "ready", timeoutMs: 120000 })`.',
    '- For failures, gather evidence before proposing a fix.',
  ]
  if (profile.role === 'launcher-main') {
    rules.push('- Apply reversible, well-supported fixes directly. Escalate ambiguous choices to the user.')
    rules.push('- Passive launcher context records describe state changes since the session started (including switching Minecraft instances, accounts, or launcher pages). Treat their latest instance, user, and page values as authoritative over the initial session context.')
    rules.push('- Keep answers brief, natural, and direct (ideally 1–3 short sentences or a compact list — no long questionnaires or walls of text). When asking the user what they want to create, ask in 1–2 concise sentences with a couple of quick examples. Delegate multi-step creative studio builds or heavy log scans via `spawn_subagent` when helpful to keep the main personal conversation clean.')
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

export function agentIdToPromptRole(agentId: AgentId): 'launcher-main' | 'css-main' {
  return agentId === 'css' ? 'css-main' : 'launcher-main'
}
