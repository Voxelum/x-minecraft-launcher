import { toJSONSchema, z } from 'zod'
import { agentError, failure, type CommandResult } from '@xmcl/runtime-api'

const versionText = (description: string) =>
  z.string().min(1, 'must be a non-empty string').describe(description)

function pathOf(path: PropertyKey[]) {
  if (path.length === 0) return '(root)'
  return path.map(String).join('.')
}

function toolObject<Shape extends z.ZodRawShape>(tool: string, shape: Shape) {
  const names = Object.keys(shape)
  return z
    .object(shape, {
      error: (issue) => {
        if (issue.code !== 'unrecognized_keys') return undefined
        const path = issue.path ?? []
        const fields = names.length > 0 ? names.join(', ') : 'none'
        return `${issue.keys
          .map((key) => `unrecognized field "${key}" at ${pathOf(path)}. ${aliasHint(tool, key, path)}`)
          .join(' ')} Expected fields: ${fields}.`
      },
    })
    .strict()
}

export const noInputSchema = toolObject('request', {})

export const instanceIdSchema = z
  .string()
  .min(1)
  .describe('Instance id returned by instances_create or instances_list.')

export const instancesCreateSchema = toolObject('instances_create', {
    name: z.string().min(1, 'name is required').describe('Display name of the new instance.'),
    minecraft: versionText(
      'Minecraft version to install, for example "1.20.1". This is the version field. Do not send "version", "mc", or "runtime"; those names are rejected.',
    ).optional(),
    fabricLoader: versionText(
      'Fabric loader version, for example "0.16.14". "latest" means the newest loader in the launcher catalog, the same value the version picker calls latest, and that concrete version is stored. Do not send "loader" or "fabric".',
    ).optional(),
    forge: versionText(
      'Forge version. "latest" requires minecraft and is stored as the launcher\'s latest Forge build for that version, not the first catalog entry.',
    ).optional(),
    quiltLoader: versionText(
      'Quilt loader version. "latest" is stored as the newest catalog entry, the same value the version picker uses. Leave unset for Fabric.',
    ).optional(),
    neoForged: versionText(
      'NeoForge version. "latest" requires minecraft and is stored as the newest NeoForge build for that version. The catalog is oldest-first, so the first entry is not latest.',
    ).optional(),
})

export const instancesEditSchema = toolObject('instances_edit', {
    instanceId: instanceIdSchema,
    name: z.string().min(1).optional().describe('New display name for the instance.'),
    minecraft: versionText('New Minecraft version, for example "1.21.1".').optional(),
    fabricLoader: z
      .string()
      .optional()
      .describe('Fabric loader version (or "latest"). Pass empty string "" to clear Fabric.'),
    forge: z
      .string()
      .optional()
      .describe('Forge version (or "latest"). Pass empty string "" to clear Forge.'),
    quiltLoader: z
      .string()
      .optional()
      .describe('Quilt loader version (or "latest"). Pass empty string "" to clear Quilt.'),
    neoForged: z
      .string()
      .optional()
      .describe('NeoForge version (or "latest"). Pass empty string "" to clear NeoForge.'),
    clearOtherLoaders: z
      .boolean()
      .optional()
      .describe('When true, clears any mod loader not explicitly provided in this call (including optifine/labyMod) for atomic loader switching.'),
    noLoader: z
      .boolean()
      .optional()
      .describe('When true, clears all mod loaders so the instance runs vanilla Minecraft.'),
    java: z
      .string()
      .optional()
      .describe('Absolute path to a Java executable. Pass empty string "" to reset to auto.'),
    minMemory: z.number().int().nonnegative().optional().describe('Minimum JVM memory in MiB.'),
    maxMemory: z.number().int().nonnegative().optional().describe('Maximum JVM memory in MiB.'),
    vmOptions: z
      .array(z.string().min(1))
      .max(64)
      .optional()
      .describe('Optional JVM flags (e.g. ["-XX:+UseG1GC", "-Dfml.readTimeout=120"]).'),
})

export const modsDiagnoseSchema = toolObject('mods_diagnose', {
    instanceId: instanceIdSchema,
})

export const customCssSetSchema = toolObject('custom_css_set', {
    css: z
      .string()
      .optional()
      .describe('Custom CSS text to save for the current theme. Omit to keep the existing CSS.'),
    enabled: z
      .boolean()
      .optional()
      .describe('Whether custom CSS is enabled in the current theme settings.'),
})

export const instancesDeleteSchema = toolObject('instances_delete', {
    instanceId: instanceIdSchema,
    deleteFiles: z
      .boolean()
      .optional()
      .describe(
        'When true (the default), delete the instance directory. When false, remove it from the launcher list only.',
      ),
})

const virtualPath = z
  .string()
  .min(1)
  .describe(
    'Path inside the instance, relative, with no leading "/" or "./" and no ".." segments. Example: kubejs/startup_scripts/marker.js. Parent directories are created when kind is content and expectedHash is null.',
  )

const contentHash = z
  .string()
  .regex(/^sha256:[a-f0-9]{64}$/i, 'must be sha256:<64 hex characters> from vfs_read')

const replacement = toolObject('vfs_write', {
    match: z
      .string()
      .min(1)
      .describe('Exact text to find in the current file. Not a regular expression.'),
    replace: z.string().describe('Exact text to write in place of match.'),
    all: z.boolean().optional().describe('When true, replace every occurrence. Otherwise only the first.'),
})

export const vfsListSchema = toolObject('vfs_list', {
    instanceId: instanceIdSchema,
    path: virtualPath.optional().describe(
      'Directory to list. Omit to list the instance directory. libraries, versions, assets, and jre are omitted.',
    ),
    offset: z.number().int().nonnegative().optional().describe('Number of entries to skip.'),
    limit: z.number().int().positive().max(200).optional().describe('Maximum entries to return, at most 200.'),
})

export const vfsReadSchema = toolObject('vfs_read', {
    instanceId: instanceIdSchema,
    path: virtualPath,
    offset: z.number().int().nonnegative().optional().describe('Character offset.'),
    limit: z.number().int().positive().optional().describe('Maximum characters to return.'),
})

export const vfsGrepSchema = toolObject('vfs_grep', {
    instanceId: instanceIdSchema,
    pattern: z.string().min(1).describe('Regular expression searched inside instance text files.'),
    path: virtualPath.optional().describe('Directory or file to search. Omit to search the instance.'),
    ignoreCase: z.boolean().optional().describe('Case-insensitive search when true.'),
    offset: z.number().int().nonnegative().optional(),
    limit: z.number().int().positive().max(200).optional(),
})

export const vfsWriteSchema = toolObject('vfs_write', {
    kind: z
      .enum(['content', 'replacements'])
      .describe(
        '"content" writes the whole file from the content field. "replacements" edits an existing file with exact match/replace pairs. Do not send type, mode, or variant.',
      ),
    instanceId: instanceIdSchema,
    path: virtualPath,
    expectedHash: z
      .union([contentHash, z.null()])
      .describe(
        'JSON null creates a new file and any missing parent directories, including kubejs/ before the game has launched. A sha256:<64 hex> value from vfs_read is required when the file already exists.',
      ),
    content: z
      .string()
      .optional()
      .describe(
        'Full new file text. Required when kind is "content". Do not send text, body, fullContent, or contents.',
      ),
    replacements: z
      .array(replacement)
      .min(1)
      .optional()
      .describe(
        'Required when kind is "replacements". Each item is { match, replace, all? }. match is exact current text, not a regular expression. Do not send from/to or old_string/new_string.',
      ),
    validate: z
      .enum(['json', 'toml', 'none'])
      .optional()
      .describe('Parser to run before the write. json and toml files are checked by extension when this is omitted.'),
}).superRefine((value, ctx) => {
    if (value.kind === 'content' && typeof value.content !== 'string') {
      ctx.addIssue({
        code: 'custom',
        path: ['content'],
        message:
          'kind "content" requires content, the full file text. expectedHash null creates the file and missing parent directories.',
      })
    }
    if (value.kind === 'replacements') {
      if (!value.replacements?.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['replacements'],
          message:
            'kind "replacements" requires replacements: an array of { match, replace, all? }. match is exact text, not a regular expression.',
        })
      }
      if (value.expectedHash === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['expectedHash'],
          message:
            'kind "replacements" edits an existing file, so expectedHash must be the sha256 value returned by vfs_read.',
        })
      }
    }
  })

export const vfsRollbackSchema = toolObject('vfs_rollback', {
    instanceId: instanceIdSchema,
    changeId: z.string().uuid().describe('changeId returned by the vfs_write that should be undone.'),
})

export const vfsDeleteSchema = toolObject('vfs_delete', {
    instanceId: instanceIdSchema,
    path: virtualPath,
    expectedHash: contentHash.describe('Current file hash from vfs_read. The delete is refused when it no longer matches.'),
})

export const vfsRmSchema = toolObject('vfs_rm', {
    instanceId: instanceIdSchema.optional().describe('Target instance id. Omit to use the currently selected instance when supported.'),
    path: virtualPath.describe(
      'Instance-relative path to remove: mods/<file>, resourcepacks/<file>, shaderpacks/<file> (staged into install manifest), saves/<name>, logs/<name>, crash-reports/<name>, or config|kubejs|defaultconfigs|scripts|datapacks|server/<rel>.',
    ),
})

export const fetchSchema = toolObject('fetch', {
    url: z.string().url().describe('Allowlisted HTTPS URL (api.modrinth.com, api.curseforge.com, launchermeta.mojang.com, piston-meta.mojang.com, piston-data.mojang.com, meta.fabricmc.net, meta.quiltmc.org, maven.neoforged.net, files.minecraftforge.net).'),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional().describe('HTTP method. Defaults to "GET".'),
    headers: z.record(z.string(), z.string()).optional().describe('Optional request headers. Auth/cookie/host headers are stripped; host credentials are injected automatically.'),
    body: z.unknown().optional().describe('Optional request body for POST/PUT/PATCH/DELETE. Plain objects/arrays are JSON-serialized.'),
    timeoutMs: z.number().int().min(1_000).max(60_000).optional().describe('Request timeout in milliseconds (default 15000, clamped 1000-60000).'),
})

const marketRef = z
  .string()
  .min(1)
  .describe(
    'Market version ref. For Modrinth use the ref field from modrinth_search or modrinth_versions, shaped modrinth:<projectId>@<versionId>. Do not invent a version id.',
  )

export const installPlanSchema = toolObject('install_plan', {
    instanceId: instanceIdSchema,
    ref: marketRef,
    includeOptional: z
      .array(z.string().min(1))
      .optional()
      .describe('Project ids of optional dependencies to include in the plan. Omit to leave them optional.'),
})

export const installStageSchema = toolObject('install_stage', {
    instanceId: instanceIdSchema,
    ref: marketRef,
    kind: z
      .enum(['mod', 'resourcepack', 'shaderpack', 'save'])
      .optional()
      .describe(
        'Resource kind to stage. Defaults to "mod". Use "resourcepack", "shaderpack", or "save" for non-mod market assets.',
      ),
    dependencies: z
      .enum(['required', 'none'])
      .optional()
      .describe('required (default) stages the ref plus required dependencies. none stages only the ref. Optional dependencies stay out unless includeOptional names them.'),
    includeOptional: z
      .array(z.string().min(1))
      .optional()
      .describe('Project ids of optional dependencies to stage with the required set.'),
})

export const instanceOnlySchema = toolObject('instance', {
  instanceId: instanceIdSchema,
})

export const installApplySchema = toolObject('install_apply', {
    instanceId: instanceIdSchema,
    side: z
      .enum(['client', 'server', 'both'])
      .optional()
      .describe('client copies the manifest into the instance. server or both also copies server-eligible jars into server/mods.'),
    timeoutMs: z.number().int().min(0).max(300_000).optional().describe('Milliseconds to wait for completion before returning a running taskId (default 30000; pass 0 to return immediately).'),
})

export const importModpackSchema = toolObject('import_modpack', {
  path: z.string().min(1).describe('Absolute filesystem path of a modpack archive on this computer.'),
  timeoutMs: z.number().int().min(0).max(300_000).optional().describe('Milliseconds to wait for completion before returning a running taskId (default 30000; pass 0 to return immediately).'),
})

export const runtimeInstallSchema = toolObject('runtime_install', {
    instanceId: instanceIdSchema,
    side: z
      .enum(['client', 'server'])
      .optional()
      .describe(
        'client installs the client runtime. server installs the dedicated-server files. This tool does not accept a Minecraft version; set minecraft and fabricLoader with instances_create.',
      ),
    timeoutMs: z.number().int().min(0).max(300_000).optional().describe('Milliseconds to wait for completion before returning a running taskId (default 30000; pass 0 to return immediately).'),
})

export const launchSchema = toolObject('launch', {
    instanceId: instanceIdSchema,
    side: z.enum(['client', 'server']).optional().describe('client launches the game. server launches the dedicated server.'),
    user: z
      .string()
      .min(1)
      .optional()
      .describe(
        'Account id from accounts_list, for example OFFLINE. Omit to use the account with launchWillUse true. "offline" is an authority alias, not an account id.',
      ),
    timeoutMs: z.number().int().min(0).max(300_000).optional().describe('Milliseconds to wait for completion before returning a running taskId (default 30000; pass 0 to return immediately).'),
})

export const processStopSchema = toolObject('process_stop', {
    instanceId: instanceIdSchema,
    pid: z.number().int().positive().describe('Process id from processes_list or launch.'),
    force: z.boolean().optional().describe('When true, force-kill. A ready server is stopped with /stop when this is omitted or false.'),
})

export const logsReadSchema = toolObject('logs_read', {
    instanceId: instanceIdSchema,
    name: z
      .string()
      .min(1)
      .describe('Log file name, not a path. Use "latest.log". Do not send path.'),
    tailLines: z.number().int().positive().max(2000).optional().describe('How many trailing lines to return. Default 200.'),
    side: z.enum(['client', 'server']).optional().describe('client reads instance/logs. server reads instance/server/logs.'),
})

export const taskIdSchema = toolObject('task', {
  taskId: z.string().uuid().describe('taskId returned by a tool that works in the background.'),
})

export const modrinthSearchSchema = toolObject('modrinth_search', {
    query: z.string().min(1).describe('Modrinth search text, for example "kubejs".'),
    instanceId: instanceIdSchema
      .optional()
      .describe(
        'When set, hits are limited to this instance Minecraft version and (for mods/modpacks) loader, and each hit includes best.ref for install_plan.',
      ),
    projectType: z
      .enum(['mod', 'resourcepack', 'shader', 'modpack', 'datapack'])
      .optional()
      .describe(
        'Modrinth project type to search for. Defaults to "mod". Shaders, resource packs, and datapacks are not filtered by mod loader.',
      ),
    gameVersion: z.string().min(1).optional().describe('Explicit Minecraft version filter override.'),
    loader: z
      .enum(['forge', 'neoforge', 'fabric', 'quilt'])
      .optional()
      .describe('Explicit mod loader filter override.'),
    all: z
      .boolean()
      .optional()
      .describe('When true, disables automatic instance Minecraft version and loader filtering.'),
    categories: z
      .array(z.string().min(1))
      .optional()
      .describe('Optional Modrinth category slugs to filter by.'),
    license: z.string().min(1).optional().describe('Optional Modrinth license filter.'),
    environment: z
      .enum(['client', 'server'])
      .optional()
      .describe('Optional environment filter ("client" or "server").'),
    index: z
      .enum(['relevance', 'downloads', 'follows', 'newest', 'updated'])
      .optional()
      .describe('Sort order for results.'),
    page: z.number().int().min(1).optional().describe('1-based page number. Defaults to 1.'),
    limit: z.number().int().min(1).max(50).optional().describe('How many projects to return. Default 5, maximum 50.'),
})

export const modrinthVersionsSchema = toolObject('modrinth_versions', {
    project: z.string().min(1).describe('Modrinth project id or slug from modrinth_search.'),
    instanceId: instanceIdSchema
      .optional()
      .describe('When set, only versions for this instance Minecraft version and loader are returned.'),
    gameVersion: z.string().min(1).optional().describe('Explicit Minecraft version filter override.'),
    loader: z
      .enum(['forge', 'neoforge', 'fabric', 'quilt'])
      .optional()
      .describe('Explicit mod loader filter override.'),
    all: z
      .boolean()
      .optional()
      .describe('When true, disables automatic instance Minecraft version and loader filtering.'),
    featured: z.boolean().optional().describe('When set, filters by featured versions.'),
    page: z.number().int().min(1).optional().describe('1-based page number. Defaults to 1.'),
    limit: z.number().int().min(1).max(50).optional().describe('How many versions to return. Default 5, maximum 50.'),
})

export const curseforgeSearchSchema = toolObject('curseforge_search', {
    query: z.string().min(1).describe('CurseForge search text, for example "jei".'),
    instanceId: instanceIdSchema
      .optional()
      .describe('When set, filters by this instance Minecraft version and (for mods) loader.'),
    classId: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('CurseForge classId. Defaults to 6 (Mods). Examples: 12 Resource Packs, 17 Worlds, 4471 Modpacks, 6552 Shaders.'),
    category: z.number().int().positive().optional().describe('Optional CurseForge category id.'),
    slug: z.string().min(1).optional().describe('Optional exact CurseForge project slug filter.'),
    gameVersion: z.string().min(1).optional().describe('Explicit Minecraft version filter override.'),
    loader: z
      .enum(['forge', 'neoforge', 'fabric', 'quilt'])
      .optional()
      .describe('Explicit mod loader filter override.'),
    all: z
      .boolean()
      .optional()
      .describe('When true, disables automatic instance Minecraft version and loader filtering.'),
    sort: z.number().int().positive().optional().describe('Optional CurseForge sortField id.'),
    order: z.enum(['asc', 'desc']).optional().describe('Optional sort order ("asc" or "desc").'),
    page: z.number().int().min(1).optional().describe('1-based page number. Defaults to 1.'),
    limit: z.number().int().min(1).max(50).optional().describe('How many projects to return. Default 10, maximum 50.'),
})

export const curseforgeFilesSchema = toolObject('curseforge_files', {
    projectId: z.number().int().positive().describe('CurseForge project id from curseforge_search.'),
    instanceId: instanceIdSchema
      .optional()
      .describe('When set, filters files to this instance Minecraft version and (for mods) loader.'),
    gameVersion: z.string().min(1).optional().describe('Explicit Minecraft version filter override.'),
    loader: z
      .enum(['forge', 'neoforge', 'fabric', 'quilt'])
      .optional()
      .describe('Explicit mod loader filter override.'),
    all: z
      .boolean()
      .optional()
      .describe('When true, disables automatic instance Minecraft version and loader filtering.'),
    page: z.number().int().min(1).optional().describe('1-based page number. Defaults to 1.'),
    limit: z.number().int().min(1).max(50).optional().describe('How many files to return. Default 10, maximum 50.'),
})

export const resourceToggleSchema = toolObject('resource_toggle', {
    instanceId: instanceIdSchema,
    kind: z
      .enum(['mod', 'resourcepack', 'shaderpack'])
      .describe('Kind of resource to enable, disable, or stage for removal.'),
    name: z
      .string()
      .min(1)
      .optional()
      .describe('Single file name, resource name, or path of the mod, resource pack, or shader pack.'),
    names: z
      .array(z.string().min(1))
      .min(1)
      .max(250)
      .optional()
      .describe('Batch list of mod/resource names or file names to enable, disable, or stage-remove in one confirmation (ideal for binary-search mod bisecting).'),
    action: z
      .enum(['enable', 'disable', 'remove'])
      .describe(
        'enable or disable toggles the resource(s); remove stages removal into the install manifest (apply with install_apply). For shaderpack, disable deselects the active shader pack.',
      ),
})

export const versionMetadataSchema = toolObject('version_metadata', {
    kind: z
      .enum(['minecraft', 'fabric', 'forge', 'quilt', 'neoforge'])
      .describe('Version catalog to query: minecraft, fabric, forge, quilt, or neoforge.'),
    instanceId: instanceIdSchema
      .optional()
      .describe('Optional instance id to auto-default minecraft when kind is forge or neoforge.'),
    minecraft: z
      .string()
      .min(1)
      .optional()
      .describe('Minecraft version. Required for forge and neoforge unless instanceId is provided; optional filter for others.'),
    type: z
      .enum(['release', 'snapshot', 'old_beta', 'old_alpha'])
      .optional()
      .describe('Optional Minecraft version type filter when kind is minecraft.'),
    includeSnapshots: z
      .boolean()
      .optional()
      .describe('Include snapshot releases when kind is minecraft (ignored if type is set). Defaults to false.'),
    refresh: z
      .boolean()
      .optional()
      .describe('When true, forces a metadata refresh from the remote catalog.'),
    limit: z
      .number()
      .int()
      .min(1)
      .max(200)
      .optional()
      .describe('Maximum number of versions to return. Defaults to 20, maximum 200.'),
})

export const launchEvidenceReadSchema = toolObject('launch_evidence_read', {
    instanceId: instanceIdSchema,
    launchId: z
      .string()
      .min(1)
      .describe('Launch id from launches_list, or "latest" for the most recent launch.'),
    evidence: z
      .enum(['game.log', 'debug.log', 'crash-report.txt', 'launcher-output.log'])
      .describe('Evidence file to read from the launch record.'),
    tailLines: z
      .number()
      .int()
      .positive()
      .max(2000)
      .optional()
      .describe('Maximum trailing lines to return. Defaults to 200, maximum 2000.'),
})

export const worldsImportSchema = toolObject('worlds_import', {
    instanceId: instanceIdSchema,
    path: z
      .string()
      .min(1)
      .describe('Absolute filesystem path to a Minecraft world directory or zip archive.'),
    name: z
      .string()
      .min(1)
      .optional()
      .describe('Optional target world folder name inside the instance saves directory.'),
})

export const worldsExportSchema = toolObject('worlds_export', {
    instanceId: instanceIdSchema,
    world: z
      .string()
      .min(1)
      .describe('World folder name inside the instance saves directory (from saves_list).'),
    destination: z
      .string()
      .min(1)
      .describe('Absolute destination path for the exported zip file or directory.'),
    zip: z
      .boolean()
      .optional()
      .describe('When true (the default), export as a zip archive. When false, copy as a directory.'),
})

export const worldsCloneSchema = toolObject('worlds_clone', {
    instanceId: instanceIdSchema,
    world: z
      .string()
      .min(1)
      .describe('Source world folder name inside the instance saves directory (from saves_list).'),
    name: z
      .string()
      .min(1)
      .optional()
      .describe('Optional new world folder name for the cloned save.'),
    destinationInstanceId: instanceIdSchema
      .optional()
      .describe('Optional target instance id. Omit to clone into the same instance.'),
})

export const versionRefreshSchema = toolObject('version_refresh', {
    id: z.string().min(1).optional().describe('Optional local version id to refresh. Omit to refresh all versions.'),
    side: z.enum(['client', 'server']).optional().describe('Whether to refresh a client or server version. Defaults to "client".'),
    server: z.boolean().optional().describe('Alias for side: "server".'),
})

export const versionDeleteSchema = toolObject('version_delete', {
    id: z.string().min(1).describe('Local client version id to delete.'),
})

export const versionOpenSchema = toolObject('version_open', {
    id: z.string().min(1).optional().describe('Optional local version id whose directory should be opened.'),
})

export const worldLinkServerSchema = toolObject('world_link_server', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    saveName: z.string().min(1).optional().describe('World save folder name or path to link as the server world.'),
    world: z.string().min(1).optional().describe('Alias for saveName.'),
})

export const gameWaitSchema = toolObject('game_wait', {
    instanceId: instanceIdSchema.optional().describe('Optional instance id used to verify process ownership.'),
    pid: z.number().int().positive().optional().describe('Game process pid to wait for.'),
    gameProcess: z.number().int().positive().optional().describe('Alias for pid.'),
    waitFor: z
      .enum(['exit', 'ready'])
      .optional()
      .describe('Wait mode: "ready" resolves as soon as the Minecraft window reaches ready state OR exits/crashes (with crash analysis); "exit" (default for legacy callers) waits until process exit or timeout.'),
    timeoutMs: z.number().nonnegative().optional().describe('Maximum wait time in milliseconds.'),
    timeoutSeconds: z.number().nonnegative().optional().describe('Alias for timeoutMs in seconds.'),
})

export const clientDiagnoseSchema = toolObject('client_diagnose', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    lines: z
      .number()
      .int()
      .min(20)
      .max(500)
      .optional()
      .describe('Number of recent log lines to analyze (default 150, max 500).'),
    crashReportName: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Optional specific crash report filename under crash-reports/ to inspect.'),
    launchId: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Optional launchId from launches/ to prioritize when reading crash evidence.'),
})

export const clientLogsSearchSchema = toolObject('client_logs_search', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    source: z
      .enum(['all', 'latest', 'debug', 'crash_reports', 'hs_err', 'rotated'])
      .optional()
      .describe('Which client log source(s) to inspect (default "all"). "rotated" includes logs/*.log.gz archives.'),
    fileName: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Optional exact filename (e.g. a crash report or rotated .log.gz file) to read/search.'),
    query: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('Optional regex or text query to stream-search arbitrarily large client logs (including >8 MiB debug.log and .log.gz). Omit to read tail lines.'),
    ignoreCase: z.boolean().optional().describe('Case-insensitive matching (default true).'),
    contextLines: z.number().int().min(0).max(10).optional().describe('Lines of context before/after each match (default 2).'),
    tailLines: z.number().int().min(1).max(500).optional().describe('Tail lines to return when query is omitted (default 120).'),
    limit: z.number().int().min(1).max(100).optional().describe('Maximum search matches to return (default 30).'),
    offset: z.number().int().min(0).optional().describe('Match pagination offset (default 0).'),
})

export const modInspectSchema = toolObject('mod_inspect', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    scope: z
      .enum(['client', 'server', 'both'])
      .optional()
      .describe('Which mods folder to scan: "client" (mods/, default), "server" (server/mods/), or "both".'),
    query: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('Class name, package prefix, mixin config name, modId, or filename fragment to locate the owning JAR and view its depends/breaks/conflicts metadata.'),
    clientOnlyOnly: z
      .boolean()
      .optional()
      .describe('When true, return only mods suspected of being client-only.'),
    limit: z.number().int().min(1).max(200).optional().describe('Maximum mods to return (default 50).'),
})

export const serverModsDeploySchema = toolObject('server_mods_deploy', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    files: z.array(z.string().min(1)).optional().describe('Specific mod paths, file names, or mod ids to deploy to the local server.'),
    paths: z.array(z.string().min(1)).optional().describe('Alias for files.'),
    excludeMods: z
      .array(z.string().min(1))
      .optional()
      .describe('Mod file names, paths, or mod IDs to exclude from the server without deleting or disabling them on the client.'),
    compatible: z
      .boolean()
      .optional()
      .describe('When true (default when files is omitted), deploy all enabled server-compatible mods (excluding client-only mods and excludeMods).'),
})

export const serverDiagnoseSchema = toolObject('server_diagnose', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    target: z
      .enum(['auto', 'local', 'remote', 'together'])
      .optional()
      .describe('Server target to diagnose. Defaults to "auto" (uses active context/bound Together or remote server, falling back to local).'),
    serviceId: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Together dedicated server ID when target is "together" (optional if bound to the active instance).'),
    lines: z
      .number()
      .int()
      .min(20)
      .max(500)
      .optional()
      .describe('Number of recent log lines to analyze (default 150, max 500).'),
    crashReportName: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Optional specific crash report filename under crash-reports/ to inspect.'),
})

export const serverLogsSearchSchema = toolObject('server_logs_search', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    target: z
      .enum(['auto', 'local', 'remote', 'together'])
      .optional()
      .describe('Server target to search logs on (default "auto").'),
    serviceId: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Together dedicated server ID when target is "together".'),
    source: z
      .enum(['all', 'latest', 'debug', 'crash_reports', 'hs_err', 'journal', 'rotated'])
      .optional()
      .describe('Which log source(s) to inspect (default "all"). "rotated" includes .log.gz archives on local servers; "journal" reads systemd journal on remote SSH servers.'),
    fileName: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Optional exact filename (e.g. a crash report name or rotated .log.gz name) to read/search.'),
    query: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('Optional regex or text query to search across large logs without size limits. Omit to read the tail of the selected source.'),
    ignoreCase: z.boolean().optional().describe('Case-insensitive matching (default true).'),
    contextLines: z.number().int().min(0).max(10).optional().describe('Lines of context before/after each match (default 2).'),
    tailLines: z.number().int().min(1).max(500).optional().describe('Tail lines to return when query is omitted (default 120).'),
    limit: z.number().int().min(1).max(100).optional().describe('Maximum search matches to return (default 30).'),
    offset: z.number().int().min(0).optional().describe('Match pagination offset (default 0).'),
})

export const serverModInspectSchema = toolObject('server_mod_inspect', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    scope: z
      .enum(['server', 'client', 'both'])
      .optional()
      .describe('Which mods folder to scan: "server" (server/mods, default), "client" (mods), or "both".'),
    query: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('Class name, package prefix, mixin config name, modId, or filename fragment to locate the owning JAR (e.g. "net.irisshaders.iris" or "create.mixins.json").'),
    clientOnlyOnly: z
      .boolean()
      .optional()
      .describe('When true, return only mods suspected of being client-only.'),
    limit: z.number().int().min(1).max(200).optional().describe('Maximum mods to return (default 50).'),
})

export const serverWaitReadySchema = toolObject('server_wait_ready', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    target: z
      .enum(['auto', 'local', 'remote', 'together'])
      .optional()
      .describe('Server target to wait on (default "auto").'),
    serviceId: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Together dedicated server ID when target is "together".'),
    timeoutMs: z
      .number()
      .int()
      .min(2000)
      .max(300000)
      .optional()
      .describe('Maximum wait time in ms (default 90000, max 300000).'),
})

export const serverWorldBackupSchema = toolObject('server_world_backup', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    label: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .optional()
      .describe('Optional short backup label (e.g. "before-ticking-entity-fix").'),
})

export const serverStartSchema = toolObject('server_start', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    nogui: z.boolean().optional().describe('Run the server without GUI. Defaults to true.'),
    version: z.string().min(1).optional().describe('Optional server version id to launch.'),
})

export const serverStopSchema = toolObject('server_stop', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    force: z.boolean().optional().describe('When true, force-kill the server process. Defaults to false.'),
})

export const serverConsoleCommandSchema = toolObject('server_console_command', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    command: z.string().trim().min(1).max(500).describe('Single-line Minecraft server console command (e.g. "list", "say Hello", "op Steve").'),
    pid: z.number().int().positive().optional().describe('Optional local server process PID when multiple servers are running.'),
})

export const remoteTestSchema = toolObject('remote_test', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
})

export const remoteServiceSchema = toolObject('remote_service', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    action: z
      .enum(['install', 'uninstall', 'start', 'stop', 'restart'])
      .describe('Remote server systemd service action to execute.'),
})

const remoteServerFileSchema = z
  .enum([
    'server.properties',
    'eula.txt',
    'ops.json',
    'whitelist.json',
    'banned-ips.json',
    'banned-players.json',
    'usercache.json',
  ])
  .describe('Allowlisted top-level file under the remote server directory.')

const remoteDeploymentPolicySchema = z.enum(['mirror', 'overlay', 'initialize', 'preserve'])

export const remoteStatusSchema = toolObject('remote_status', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
})

export const remoteLogsReadSchema = toolObject('remote_logs_read', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    lines: z.number().int().min(1).max(500).optional().describe('Number of tail lines to read (default 100, max 500).'),
    source: z
      .enum(['latest', 'debug', 'journal', 'crash_report', 'hs_err'])
      .optional()
      .describe('Remote log source: "latest" (default logs/latest.log), "debug" (logs/debug.log), "journal" (systemd journalctl), "crash_report" (crash-reports/*.txt), or "hs_err" (hs_err_pid*.log).'),
    fileName: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Optional specific crash report or hs_err filename when source is "crash_report" or "hs_err".'),
})

export const remoteConsoleCommandSchema = toolObject('remote_console_command', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    command: z.string().trim().min(1).max(500).describe('Single-line Minecraft server console command to send via the remote systemd stdin socket.'),
})

export const remoteFileReadSchema = toolObject('remote_file_read', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    file: remoteServerFileSchema,
})

export const remoteFileWriteSchema = toolObject('remote_file_write', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    file: remoteServerFileSchema,
    content: z.string().describe('Full replacement UTF-8 text content for the remote server file.'),
})

export const remoteDeploySchema = toolObject('remote_deploy', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    previewOnly: z.boolean().optional().describe('When true, only compute and return the deployment diff preview without uploading files.'),
    policies: z
      .object({
        config: remoteDeploymentPolicySchema.optional(),
        mods: remoteDeploymentPolicySchema.optional(),
        world: remoteDeploymentPolicySchema.optional(),
        extra: remoteDeploymentPolicySchema.optional(),
      })
      .optional()
      .describe('Optional per-category deployment policy overrides (mirror, overlay, initialize, preserve).'),
})

const dedicatedServerIdSchema = z
  .string()
  .trim()
  .min(1)
  .describe('Dedicated rental server serviceId (e.g. dsvc_...).')

export const dedicatedServerCatalogSchema = toolObject('dedicated_server_catalog', {})

export const dedicatedServerListSchema = toolObject('dedicated_server_list', {})

export const dedicatedServerGetSchema = toolObject('dedicated_server_get', {
  serviceId: dedicatedServerIdSchema,
})

export const dedicatedServerConsoleReadSchema = toolObject('dedicated_server_console_read', {
  serviceId: dedicatedServerIdSchema,
})

export const dedicatedServerDiagnosticsReadSchema = toolObject('dedicated_server_diagnostics_read', {
  serviceId: dedicatedServerIdSchema,
})

export const dedicatedServerWorldDownloadSchema = toolObject('dedicated_server_world_download', {
  serviceId: dedicatedServerIdSchema,
})

export const dedicatedServerCreateSchema = toolObject('dedicated_server_create', {
  offerId: z.string().trim().min(1).describe('Offer ID from dedicated_server_catalog.'),
  offerVersion: z.number().int().positive().describe('Offer version from dedicated_server_catalog.'),
  name: z.string().trim().min(1).max(64).optional().describe('Optional friendly display name for the server.'),
  subdomain: z
    .string()
    .trim()
    .min(1)
    .max(63)
    .optional()
    .describe('Optional custom subdomain prefix (e.g. "my-smp" for my-smp.play.xmcl.app).'),
  idempotencyKey: z.string().trim().min(1).optional().describe('Optional idempotency key.'),
})

export const dedicatedServerUpdateSchema = toolObject('dedicated_server_update', {
  serviceId: dedicatedServerIdSchema,
  name: z.string().trim().min(1).max(64).optional().describe('Server display name.'),
  subdomain: z.string().trim().min(1).max(63).optional().describe('Custom subdomain prefix.'),
  idleAutoStopMinutes: z
    .number()
    .int()
    .min(0)
    .max(1440)
    .optional()
    .describe('Auto-stop server after N minutes with 0 players (0 disables auto-stop).'),
  onlineMode: z.boolean().optional().describe('Require Mojang/Microsoft online-mode authentication.'),
  motd: z.string().max(256).optional().describe('Server MOTD shown in the multiplayer list.'),
  maxPlayers: z
    .number()
    .int()
    .min(1)
    .max(40)
    .optional()
    .describe('Maximum concurrent players (tier ceilings: Camp 10, Lodge 20, Village 40).'),
  viewDistance: z
    .number()
    .int()
    .min(2)
    .max(16)
    .optional()
    .describe('Server chunk view distance (tier ceilings: Camp 10, Lodge 12, Village 16).'),
  difficulty: z
    .enum(['peaceful', 'easy', 'normal', 'hard'])
    .optional()
    .describe('World difficulty.'),
  gamemode: z
    .enum(['survival', 'creative', 'adventure', 'spectator'])
    .optional()
    .describe('Default player gamemode.'),
  pvp: z.boolean().optional().describe('Enable player-vs-player combat.'),
  whitelistEnabled: z.boolean().optional().describe('Enable server whitelist.'),
})

export const dedicatedServerDeployInstanceSchema = toolObject('dedicated_server_deploy_instance', {
  serviceId: dedicatedServerIdSchema,
  instanceId: instanceIdSchema
    .optional()
    .describe('Local launcher instance id to deploy. Omit to use the active instance.'),
  onlineMode: z.boolean().optional().describe('Optional online-mode override for server.properties.'),
  motd: z.string().max(256).optional().describe('Optional MOTD override for server.properties.'),
  maxPlayers: z.number().int().min(1).max(40).optional().describe('Optional max-players override.'),
  selectedModPaths: z
    .array(z.string().min(1))
    .optional()
    .describe('Explicit list of mod paths/filenames to deploy (overrides auto mod selection).'),
  excludeMods: z
    .array(z.string().min(1))
    .optional()
    .describe('Mod filenames, paths, or mod IDs to exclude from Together cloud deployment without modifying the client instance.'),
})

export const dedicatedServerStartSchema = toolObject('dedicated_server_start', {
  serviceId: dedicatedServerIdSchema,
  idempotencyKey: z.string().trim().min(1).optional().describe('Optional idempotency key.'),
})

export const dedicatedServerAdvanceSchema = toolObject('dedicated_server_advance', {
  serviceId: dedicatedServerIdSchema,
  action: z
    .enum(['reconcile', 'bootstrap', 'release'])
    .describe('Lifecycle step to advance: reconcile (check VM status), bootstrap (install & start MC), or release (free stopped VM).'),
  forceEmergency: z.literal(false).optional(),
})

export const dedicatedServerStopSchema = toolObject('dedicated_server_stop', {
  serviceId: dedicatedServerIdSchema,
  generation: z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
    .describe('The explicitly approved activeAllocation.generation. Never substitute a newer generation.'),
  idempotencyKey: z.string().trim().min(1).optional().describe('Deprecated; ignored. Stop keys are derived from service and generation.'),
})

export const dedicatedServerConsoleCommandSchema = toolObject('dedicated_server_console_command', {
  serviceId: dedicatedServerIdSchema,
  command: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .describe('Minecraft server console command (e.g. "op Steve", "whitelist add Alex", "gamerule keepInventory true").'),
})

export const dedicatedServerWorldResetSchema = toolObject('dedicated_server_world_reset', {
  serviceId: dedicatedServerIdSchema,
})

export const dedicatedServerCancelSchema = toolObject('dedicated_server_cancel', {
  serviceId: dedicatedServerIdSchema,
})

export const javaDiagnoseSchema = toolObject('java_diagnose', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
})

export const javaInstallSchema = toolObject('java_install', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    majorVersion: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('Optional Java major version override (e.g. 17 or 21). Omit to install the version required by the instance.'),
})

export const instanceDiagnoseSchema = toolObject('instance_diagnose', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
})

export const instanceRepairSchema = toolObject('instance_repair', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
})

export const modDependenciesCheckSchema = toolObject('mod_dependencies_check', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
})

export const modDependenciesInstallSchema = toolObject('mod_dependencies_install', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
})

export const modUnusedScanSchema = toolObject('mod_unused_scan', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
})

const modUpdatePolicySchema = z
  .enum(['modrinth', 'curseforge', 'curseforgeOnly', 'modrinthOnly'])
  .optional()
  .describe('Provider priority policy for mod update checks. Defaults to "modrinth".')

export const modUpdateCheckSchema = toolObject('mod_update_check', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    policy: modUpdatePolicySchema,
    skipVersion: z
      .boolean()
      .optional()
      .describe('When true, skip mods whose current file already targets a different Minecraft version.'),
    releaseOnly: z
      .boolean()
      .optional()
      .describe('When true (default), prefer stable release builds over beta/alpha builds.'),
})

export const modUpdateStageSchema = toolObject('mod_update_stage', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    policy: modUpdatePolicySchema,
    skipVersion: z
      .boolean()
      .optional()
      .describe('When true, skip mods whose current file already targets a different Minecraft version.'),
    releaseOnly: z
      .boolean()
      .optional()
      .describe('When true (default), prefer stable release builds over beta/alpha builds.'),
    mods: z
      .array(z.string().min(1))
      .optional()
      .describe('Optional subset of mod names, file names, or mod IDs to stage updates for instead of staging all available updates.'),
})

const vec3Schema = z.tuple([z.number(), z.number(), z.number()])
const faceDirSchema = z.enum(['down', 'up', 'north', 'south', 'east', 'west'])
const modelFaceSchema = z.object({
  uv: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  texture: z.string().min(1),
  cullface: faceDirSchema.optional(),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
  tintindex: z.number().int().optional(),
})
const modelRotationSchema = z.object({
  origin: vec3Schema,
  axis: z.enum(['x', 'y', 'z']),
  angle: z.number().min(-45).max(45),
  rescale: z.boolean().optional(),
})
const displaySlotSchema = z.enum([
  'thirdperson_righthand',
  'thirdperson_lefthand',
  'firstperson_righthand',
  'firstperson_lefthand',
  'gui',
  'head',
  'ground',
  'fixed',
])
const displayTransformSchema = z.object({
  rotation: vec3Schema.optional(),
  translation: vec3Schema.optional(),
  scale: vec3Schema.optional(),
})

export const mcAssetsSearchSchema = toolObject('mc_assets_search', {
  instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
  query: z.string().optional().describe('Substring filter matching resource id or asset path (e.g. "diamond_sword", "oak", "lantern").'),
  namespace: z.string().optional().describe('Filter by namespace (e.g. "minecraft" or a mod id like "create").'),
  category: z.enum(['all', 'texture', 'model', 'blockstate', 'item', 'lang', 'data']).optional().describe('Asset category filter. Defaults to "all".'),
  limit: z.number().int().min(1).max(200).optional().describe('Maximum entries to return (default 50, max 200).'),
})

export const mcAssetsReadSchema = toolObject('mc_assets_read', {
  instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
  assetPath: z.string().optional().describe('Archive-relative path starting with "assets/" or "data/", e.g. "assets/minecraft/models/block/lantern.json".'),
  id: z.string().optional().describe('Namespaced resource id, e.g. "minecraft:block/lantern" or "minecraft:item/diamond_sword".'),
  category: z.enum(['texture', 'model', 'blockstate', 'item', 'lang', 'data']).optional().describe('Category when using `id`. Defaults to "model".'),
  includePixelGrid: z.boolean().optional().describe('When reading a PNG texture, also return an ASCII symbol grid + color palette for exact pixel inspection.'),
})

export const modelProjectSchema = toolObject('model_project', {
  action: z.enum(['create', 'list', 'inspect', 'import_asset', 'delete', 'undo', 'redo']).describe('Project lifecycle action.'),
  id: z.string().min(1).optional().describe('Project identifier (required for all actions except list).'),
  instanceId: instanceIdSchema.optional().describe('Instance id (used by import_asset to locate vanilla/mod/resourcepack models and textures).'),
  namespace: z.string().optional().describe('Minecraft asset namespace, e.g. "custom". Defaults to "custom".'),
  modelPath: z.string().optional().describe('Resource path under models/, e.g. "item/cyber_sword" or "block/lantern".'),
  description: z.string().optional().describe('Short description of the model.'),
  displayPreset: z.enum(['block', 'item_generated', 'item_handheld', 'item_sword', 'head_hat']).optional().describe('Optional standard Minecraft display transform preset.'),
  textureSize: z.number().int().min(0).max(512).optional().describe('Initial blank texture resolution (default 16; pass 0 for no blank texture).'),
  assetId: z.string().optional().describe('For import_asset: namespaced model id (e.g. "minecraft:block/lantern") or explicit assetPath.'),
  overwrite: z.boolean().optional().describe('Allow overwriting an existing project with the same id.'),
})

const modelEditOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add_elements'),
    elements: z.array(z.object({
      name: z.string().optional(),
      group: z.string().optional(),
      from: vec3Schema,
      to: vec3Schema,
      rotation: modelRotationSchema.optional(),
      shade: z.boolean().optional(),
      light_emission: z.number().int().min(0).max(15).optional(),
      texture: z.string().optional(),
      faces: z.record(faceDirSchema, modelFaceSchema).optional(),
    })).min(1),
  }),
  z.object({
    op: z.literal('update_element'),
    target: z.union([z.string(), z.number().int().nonnegative()]),
    patch: z.object({
      name: z.string().optional(),
      group: z.string().optional(),
      from: vec3Schema.optional(),
      to: vec3Schema.optional(),
      rotation: modelRotationSchema.nullable().optional(),
      shade: z.boolean().optional(),
      light_emission: z.number().int().min(0).max(15).optional(),
      faces: z.record(faceDirSchema, modelFaceSchema.nullable()).optional(),
    }),
  }),
  z.object({
    op: z.literal('remove_elements'),
    targets: z.array(z.union([z.string(), z.number().int().nonnegative()])).min(1),
  }),
  z.object({
    op: z.literal('translate'),
    target: z.string().optional(),
    delta: vec3Schema,
  }),
  z.object({
    op: z.literal('scale'),
    target: z.string().optional(),
    factor: z.union([z.number(), vec3Schema]),
    origin: vec3Schema.optional(),
  }),
  z.object({
    op: z.literal('mirror'),
    target: z.string().optional(),
    axis: z.enum(['x', 'y', 'z']),
    plane: z.number().optional(),
    duplicate: z.boolean().optional(),
    newGroup: z.string().optional(),
    nameSuffix: z.string().optional(),
  }),
  z.object({
    op: z.literal('set_textures'),
    textures: z.record(z.string(), z.string().nullable()),
  }),
  z.object({
    op: z.literal('set_display'),
    preset: z.enum(['block', 'item_generated', 'item_handheld', 'item_sword', 'head_hat']).optional(),
    slots: z.record(displaySlotSchema, displayTransformSchema.nullable()).optional(),
  }),
  z.object({
    op: z.literal('set_meta'),
    parent: z.string().nullable().optional(),
    ambientocclusion: z.boolean().optional(),
    gui_light: z.enum(['front', 'side']).nullable().optional(),
  }),
])

export const modelEditSchema = toolObject('model_edit', {
  id: z.string().min(1).describe('Model project id.'),
  ops: z.array(modelEditOpSchema).min(1).describe('Ordered list of atomic edit operations on the native Minecraft Java model.'),
  autoPackUv: z.object({
    textureKey: z.string().optional(),
    pixelsPerBlock: z.number().int().min(4).max(64).optional(),
    padding: z.number().int().min(0).max(4).optional(),
    resizeTexture: z.boolean().optional(),
    fillBackground: z.string().optional(),
  }).optional().describe('Optionally auto-pack all faces into a clean pixel-aligned UV atlas after applying ops.'),
})

const pixelOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('fill'), color: z.string(), x: z.number().int().optional(), y: z.number().int().optional(), width: z.number().int().optional(), height: z.number().int().optional(), blend: z.boolean().optional() }),
  z.object({ op: z.literal('rect_outline'), color: z.string(), x: z.number().int(), y: z.number().int(), width: z.number().int().positive(), height: z.number().int().positive(), thickness: z.number().int().positive().optional(), blend: z.boolean().optional() }),
  z.object({ op: z.literal('line'), color: z.string(), x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number(), blend: z.boolean().optional() }),
  z.object({ op: z.literal('gradient'), from: z.string(), to: z.string(), direction: z.enum(['horizontal', 'vertical', 'diagonal']), x: z.number().int().optional(), y: z.number().int().optional(), width: z.number().int().optional(), height: z.number().int().optional(), blend: z.boolean().optional() }),
  z.object({ op: z.literal('noise'), amount: z.number(), seed: z.number().int().optional(), x: z.number().int().optional(), y: z.number().int().optional(), width: z.number().int().optional(), height: z.number().int().optional(), monochrome: z.boolean().optional() }),
  z.object({ op: z.literal('hsv_shift'), hue: z.number().optional(), saturation: z.number().optional(), value: z.number().optional(), x: z.number().int().optional(), y: z.number().int().optional(), width: z.number().int().optional(), height: z.number().int().optional() }),
  z.object({ op: z.literal('replace_color'), from: z.string(), to: z.string(), tolerance: z.number().optional(), x: z.number().int().optional(), y: z.number().int().optional(), width: z.number().int().optional(), height: z.number().int().optional() }),
  z.object({ op: z.literal('mirror'), axis: z.enum(['x', 'y']), x: z.number().int().optional(), y: z.number().int().optional(), width: z.number().int().optional(), height: z.number().int().optional() }),
  z.object({
    op: z.literal('grid'),
    palette: z.record(z.string(), z.string()),
    rows: z.array(z.string()),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
    blend: z.boolean().optional(),
    fitToClip: z.boolean().optional(),
  }),
])

export const modelTextureSchema = toolObject('model_texture', {
  id: z.string().min(1).describe('Model project id.'),
  instanceId: instanceIdSchema.optional().describe('Instance id (only needed when importing a base texture via importAsset).'),
  texture: z.string().optional().describe('Target texture variable (e.g. "#0") or resource id (e.g. "custom:item/sword"). Defaults to "#0".'),
  create: z.object({
    width: z.number().int().min(1).max(512),
    height: z.number().int().min(1).max(512),
    fill: z.string().optional(),
  }).optional().describe('Initialize or replace the texture with a blank/filled canvas.'),
  importAsset: z.string().optional().describe('Import a vanilla/mod/resourcepack texture as the starting canvas (e.g. "minecraft:item/diamond_sword").'),
  faceTarget: z.object({
    element: z.union([z.string(), z.number().int().nonnegative()]),
    face: faceDirSchema,
  }).optional().describe('Bind drawing coordinates directly to a single element face UV pixel rect.'),
  paintFaces: z.array(z.object({
    target: z.union([z.string().min(1), z.number().int().nonnegative()]).describe('Element name, 0-based index, "group:<name>" (paints every element in that group), or "*" for all elements.'),
    faces: z.array(z.union([faceDirSchema, z.literal('sides'), z.literal('all')])).min(1).optional().describe('Face directions to paint (default all 6 faces; "sides" = north/south/east/west).'),
    grid: z.object({
      palette: z.record(z.string(), z.string()),
      rows: z.array(z.string()).min(1),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      blend: z.boolean().optional(),
      fitToClip: z.boolean().optional(),
    }).optional(),
    ops: z.array(pixelOpSchema).optional(),
  })).min(1).optional().describe('RECOMMENDED: Batch-paint multiple elements, groups (e.g. "group:frame"), or faces in ONE call! Automatically resolves each face UV pixel rect so you never have to calculate atlas offsets manually.'),
  grid: z.object({
    palette: z.record(z.string(), z.string()).describe('Symbol-to-color map, e.g. {".": "transparent", " ": "keep", "#": "#2b2d42", "c": "#00e5ff"}.'),
    rows: z.array(z.string()).min(1).describe('Rows of ASCII/ANSI pixel symbols.'),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
    blend: z.boolean().optional(),
    fitToClip: z.boolean().optional(),
  }).optional().describe('Paint pixel art using an LLM-friendly symbol grid + color palette.'),
  ops: z.array(pixelOpSchema).optional().describe('Procedural pixel operations (fill, line, rect_outline, gradient, noise, hsv_shift, replace_color, mirror, grid).'),
  inspectGrid: z.boolean().optional().describe('Return the resulting pixel art as a symbol grid + color palette.'),
})

export const modelRenderSchema = toolObject('model_render', {
  id: z.string().min(1).describe('Model project id.'),
  mode: z.enum(['sheet', 'display', 'uv_map', 'single']).optional().describe('Render mode: "sheet" (2x2 multi-angle 3D inspection, default), "display" (GUI/handheld/ground), "uv_map" (upscaled texture + UV overlay), or "single".'),
  view: z.enum(['iso_ne', 'iso_sw', 'iso_nw', 'iso_se', 'front', 'back', 'left', 'right', 'top', 'bottom', 'gui']).optional().describe('Camera preset when mode is "single".'),
  size: z.number().int().min(128).max(1024).optional().describe('Output image width/height in pixels (default 512).'),
  showGrid: z.boolean().optional().describe('Draw Minecraft 16x16 block reference grid and axes (default true).'),
})

export const modelExportSchema = toolObject('model_export', {
  id: z.string().min(1).describe('Model project id.'),
  instanceId: instanceIdSchema.optional().describe('Target Minecraft instance id. Omit to use the active instance.'),
  packName: z.string().optional().describe('Folder name inside <instance>/resourcepacks/. Defaults to "xmcl-<id>".'),
  packDescription: z.string().optional().describe('pack.mcmeta description.'),
  itemDefinitionId: z.string().optional().describe('Optional MC 1.21.4+ item model definition target (e.g. "custom:cyber_sword" or "minecraft:diamond_sword").'),
  enablePack: z.boolean().optional().describe('When true, also enable the exported resource pack in the instance options.txt.'),
  keepElementNames: z.boolean().optional().describe('Preserve element name fields in exported JSON.'),
})

const blockChoiceSchema = z.union([
  z.string().min(1),
  z.array(z.object({ block: z.string().min(1), weight: z.number().positive() })).min(1),
])

const regionBoxSchema = z.object({
  x1: z.number().int(),
  y1: z.number().int(),
  z1: z.number().int(),
  x2: z.number().int(),
  y2: z.number().int(),
  z2: z.number().int(),
})

export const blueprintProjectSchema = toolObject('blueprint_project', {
  action: z.enum(['create', 'list', 'inspect', 'slice', 'import_file', 'delete', 'undo', 'redo']).describe('Blueprint project action.'),
  id: z.string().min(1).optional().describe('Blueprint project id (required for all actions except list).'),
  instanceId: instanceIdSchema.optional().describe('Instance id (used by import_file to resolve files under schematics/).'),
  size: z.object({
    x: z.number().int().min(1).max(256),
    y: z.number().int().min(1).max(256),
    z: z.number().int().min(1).max(256),
  }).optional().describe('For create: bounding box dimensions in blocks (voxels).'),
  name: z.string().optional().describe('Display name inside blueprint metadata.'),
  description: z.string().optional().describe('Short description.'),
  fileName: z.string().optional().describe('For import_file: filename inside <instance>/schematics/ or relative path inside the instance (e.g. "castle.litematic" or "saves/MyWorld/generated/minecraft/structures/house.nbt").'),
  y: z.number().int().nonnegative().optional().describe('For slice: horizontal Y layer index to inspect as ASCII grid.'),
  region: z.object({
    x1: z.number().int().optional(),
    z1: z.number().int().optional(),
    x2: z.number().int().optional(),
    z2: z.number().int().optional(),
  }).optional().describe('Optional XZ crop bounds for slice inspection.'),
  overwrite: z.boolean().optional().describe('Allow overwriting an existing project with the same id.'),
})

const blueprintEditOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('set'), x: z.number().int(), y: z.number().int(), z: z.number().int(), block: blockChoiceSchema }),
  z.object({
    op: z.literal('fill'),
    x1: z.number().int(), y1: z.number().int(), z1: z.number().int(),
    x2: z.number().int(), y2: z.number().int(), z2: z.number().int(),
    block: blockChoiceSchema,
    mode: z.enum(['solid', 'hollow', 'walls', 'outline', 'keep', 'replace']).optional(),
    replaceFilter: z.string().optional(),
  }),
  z.object({
    op: z.literal('line'),
    x1: z.number(), y1: z.number(), z1: z.number(),
    x2: z.number(), y2: z.number(), z2: z.number(),
    block: blockChoiceSchema,
    thickness: z.number().int().min(1).max(9).optional(),
  }),
  z.object({
    op: z.literal('cylinder'),
    cx: z.number(), y0: z.number().int(), cz: z.number(),
    radius: z.number().positive(),
    height: z.number().int().positive(),
    block: blockChoiceSchema,
    hollow: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('sphere'),
    cx: z.number(), cy: z.number(), cz: z.number(),
    radius: z.number().positive(),
    block: blockChoiceSchema,
    hollow: z.boolean().optional(),
    dome: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('gable_roof'),
    x1: z.number().int(), baseY: z.number().int(), z1: z.number().int(),
    x2: z.number().int(), z2: z.number().int(),
    stairs: z.string().min(1),
    ridgeBlock: blockChoiceSchema.optional(),
    gableWall: blockChoiceSchema.optional(),
    ridgeAxis: z.enum(['x', 'z']).optional(),
  }),
  z.object({
    op: z.literal('layer_grid'),
    y: z.number().int(),
    palette: z.record(z.string(), z.union([blockChoiceSchema, z.literal('keep')])),
    rows: z.array(z.string()).min(1),
    originX: z.number().int().optional(),
    originZ: z.number().int().optional(),
  }),
  z.object({
    op: z.literal('replace'),
    from: z.string().min(1),
    to: blockChoiceSchema,
    region: regionBoxSchema.optional(),
  }),
  z.object({
    op: z.literal('copy_region'),
    src: regionBoxSchema,
    dst: z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int() }),
    rotateY: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
    mirror: z.enum(['x', 'z']).optional(),
    skipAir: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('mirror_region'),
    src: regionBoxSchema,
    axis: z.enum(['x', 'z']),
    plane: z.number().optional(),
    skipAir: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('place_model'),
    x: z.number(),
    y: z.number(),
    z: z.number(),
    modelId: z.string().min(1).describe('Model Studio project id or Resource Pack item_model id (e.g. "cyber-lantern" or "custom:cyber_lantern").'),
    rotationY: z.number().optional().describe('Clockwise Y rotation in degrees (e.g. 0, 90, 180, 270).'),
    scale: z.union([z.number().positive(), z.tuple([z.number().positive(), z.number().positive(), z.number().positive()])]).optional().describe('Optional uniform or [x, y, z] scale multiplier (default 1 = 1 block).'),
    baseItem: z.string().optional().describe('Carrier vanilla item id for item_display (default "minecraft:paper").'),
    solid: z.boolean().optional().describe('When true, also places minecraft:barrier at this voxel for collision.'),
    lightLevel: z.number().int().min(1).max(15).optional().describe('When set (and solid is not true), places minecraft:light[level=N].'),
  }),
])

export const blueprintEditSchema = toolObject('blueprint_edit', {
  id: z.string().min(1).describe('Blueprint project id.'),
  ops: z.array(blueprintEditOpSchema).min(1).describe('Batch of declarative voxel building operations.'),
  seed: z.number().int().optional().describe('Deterministic RNG seed for weighted block mixes.'),
})

export const blueprintRunScriptSchema = toolObject('blueprint_run_script', {
  id: z.string().min(1).describe('Blueprint project id.'),
  script: z.string().min(1).describe(
    'JavaScript body executed inside an isolated Node vm sandbox (no fs/network/require). Pre-bound globals: `b` / `builder` (set, get, isAirAt, fill, line, cylinder, sphere, gableRoof, pagodaRoof, arch, layerGrid, replace, copyRegion, mirrorRegion, setBlockEntity, addEntity, placeModel, random, width, height, depth, size), `size`, `params`, `log`.',
  ),
  seed: z.number().int().optional().describe('Deterministic RNG seed (default 1337).'),
  timeoutMs: z.number().int().min(100).max(10000).optional().describe('Max execution time in ms (default 3000, max 10000).'),
  params: z.record(z.string(), z.unknown()).optional().describe('Optional read-only parameters exposed as `params` inside the script.'),
})

export const blueprintRenderSchema = toolObject('blueprint_render', {
  id: z.string().min(1).describe('Blueprint project id.'),
  instanceId: instanceIdSchema.optional().describe('Instance id used to resolve vanilla & mod block textures.'),
  mode: z.enum(['sheet', 'single']).optional().describe('"sheet" renders a 2x2 multi-angle overview (ISO SE, ISO NW, Front, Top); "single" renders one camera preset.'),
  view: z.enum(['iso_se', 'iso_nw', 'iso_ne', 'iso_sw', 'front', 'back', 'left', 'right', 'top']).optional().describe('Camera preset when mode is "single".'),
  minY: z.number().int().nonnegative().optional().describe('Optional lower Y bound for cutaway/floor inspection.'),
  maxY: z.number().int().nonnegative().optional().describe('Optional upper Y bound for cutaway/floor inspection (great for inspecting building interiors).'),
  size: z.number().int().min(128).max(1024).optional().describe('Output image width/height in pixels (default 512).'),
  customModels: z.record(z.string(), z.string()).optional().describe('Optional explicit map of block/model id -> Model Studio project id to override or bind custom 3D models in the render (referenced Model Studio projects placed via place_model / b.placeModel() or custom block names are also auto-resolved).'),
})

export const blueprintExportSchema = toolObject('blueprint_export', {
  id: z.string().min(1).describe('Blueprint project id.'),
  instanceId: instanceIdSchema.optional().describe('Target instance id. Omit to use the active instance.'),
  format: z.enum(['litematic', 'schem', 'structure', 'buildinggadget']).optional().describe('Export format: litematic (.litematic, default), schem (.schem WorldEdit), structure (.nbt vanilla structure), or buildinggadget (.json).'),
  fileName: z.string().optional().describe('Output base filename (without extension). Defaults to project id.'),
  saveName: z.string().optional().describe('When format="structure", optionally write directly into saves/<saveName>/generated/<namespace>/structures/<name>.nbt so it can be placed immediately with /place template.'),
  namespace: z.string().optional().describe('Namespace for structure export (default "custom").'),
})

const customItemRecipeSchema = z.object({
  type: z.enum(['shaped', 'shapeless']),
  pattern: z.array(z.string().min(1).max(3)).min(1).max(3).optional(),
  key: z.record(z.string().length(1), z.string().min(1)).optional(),
  ingredients: z.array(z.string().min(1)).min(1).max(9).optional(),
  count: z.number().int().min(1).max(64).optional(),
})

export const datapackProjectSchema = toolObject('datapack_project', {
  action: z.enum(['create', 'list', 'inspect', 'validate', 'delete']).describe('Data pack project lifecycle action.'),
  id: z.string().min(1).optional().describe('Data pack project id (required for all actions except list).'),
  instanceId: instanceIdSchema.optional().describe('Instance id (used on create to auto-detect Minecraft version & pack_format).'),
  namespace: z.string().optional().describe('Minecraft data pack namespace (default "custom").'),
  minecraftVersion: z.string().optional().describe('Target Minecraft version (e.g. "1.21.4"). Auto-detected from instance when omitted.'),
  description: z.string().optional().describe('Data pack description for pack.mcmeta.'),
  overwrite: z.boolean().optional().describe('Overwrite an existing datapack project with the same id.'),
})

export const datapackFileSchema = toolObject('datapack_file', {
  action: z.enum(['read', 'write']).describe('Read a single file or batch-write/delete files in a datapack project.'),
  id: z.string().min(1).describe('Data pack project id.'),
  path: z.string().min(1).optional().describe('For read: pack-relative file path (e.g. "data/custom/function/tick.mcfunction").'),
  files: z.record(z.string(), z.string().nullable()).optional().describe('For write: map of pack-relative file path -> UTF-8 content (or null to delete).'),
})

export const datapackScaffoldSchema = toolObject('datapack_scaffold', {
  id: z.string().min(1).describe('Data pack project id (must already exist; create with datapack_project first).'),
  kind: z.enum(['custom_item', 'custom_block', 'worldgen_structure']).describe('Scaffold kind.'),
  // custom_item & custom_block fields
  itemId: z.string().min(1).optional().describe('For custom_item: item identifier (e.g. "cyber_sword").'),
  blockId: z.string().min(1).optional().describe('For custom_block: block identifier (e.g. "neon_lamp").'),
  displayName: z.string().min(1).optional().describe('In-game display name for the custom item or block.'),
  nameColor: z.string().optional().describe('Optional Minecraft text color (e.g. "aqua", "gold", "#00e5ff").'),
  lore: z.array(z.string()).optional().describe('Optional tooltip lore lines.'),
  baseItem: z.string().optional().describe('For custom_item: carrier vanilla item (default "minecraft:stick", e.g. "minecraft:diamond_sword").'),
  modelProjectId: z.string().optional().describe('Optional Model Studio project id to link as the 3D item_model automatically.'),
  itemModel: z.string().optional().describe('Explicit Resource Pack item_model id (e.g. "cyber:cyber_sword"). Auto-inferred if modelProjectId is provided.'),
  toggleModelProjectId: z.string().optional().describe('For custom_block: optional second Model Studio project id for right-click ON/OFF toggle state.'),
  toggleItemModel: z.string().optional().describe('For custom_block: explicit alternate item_model id when right-click toggled.'),
  customModelData: z.number().int().optional().describe('Optional legacy custom_model_data integer (for MC < 1.21.2).'),
  components: z.record(z.string(), z.unknown()).optional().describe('Optional extra MC 1.20.5+ item components JSON.'),
  solid: z.boolean().optional().describe('For custom_block: place barrier for full solid collision (default true).'),
  lightLevel: z.number().int().min(0).max(15).optional().describe('For custom_block when solid=false: emit light via minecraft:light[level=N].'),
  recipe: customItemRecipeSchema.optional().describe('Optional crafting recipe (shaped or shapeless).'),
  // worldgen_structure fields
  blueprintId: z.string().min(1).optional().describe('For worldgen_structure: Blueprint Studio project id to package into the data pack.'),
  structureName: z.string().min(1).optional().describe('For worldgen_structure: structure resource name (defaults to blueprintId).'),
  biomes: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).optional().describe('Biome tag or biome id list (default "#minecraft:is_overworld").'),
  spacing: z.number().int().min(2).max(200).optional().describe('Chunk spacing between structures (default 24).'),
  separation: z.number().int().min(1).max(199).optional().describe('Minimum chunk separation (< spacing, default 8).'),
  terrainAdaptation: z.enum(['none', 'beard_thin', 'beard_box', 'bury', 'encapsulate']).optional().describe('Jigsaw terrain adaptation mode (default "beard_thin").'),
})

export const datapackExportSchema = toolObject('datapack_export', {
  id: z.string().min(1).describe('Data pack project id.'),
  instanceId: instanceIdSchema.optional().describe('Target Minecraft instance id. Omit to use the active instance.'),
  packName: z.string().optional().describe('Output folder name inside datapacks/. Defaults to "xmcl-<id>".'),
  saveName: z.string().optional().describe('World save folder name under <instance>/saves/. If provided, exports to saves/<saveName>/datapacks/<packName> and enables it in level.dat; if omitted, exports to global <instance>/datapacks/<packName>.'),
  enableInSave: z.boolean().optional().describe('When saveName is set, update level.dat DataPacks.Enabled so it activates immediately (default true).'),
  linkedModelProjectIds: z.array(z.string().min(1)).optional().describe('Optional Model Studio project ids to export together as a paired Resource Pack in the same step.'),
  resourcePackName: z.string().optional().describe('Resource pack folder name when exporting paired model projects.'),
  enableResourcePack: z.boolean().optional().describe('When exporting paired model projects, also enable the Resource Pack in options.txt (default true).'),
})

const skinBodyPartSchema = z.enum(['head', 'body', 'right_arm', 'left_arm', 'right_leg', 'left_leg'])
const skinPartLayerSchema = z.enum(['base', 'overlay'])
const skinFaceSchema = z.enum(['front', 'back', 'left', 'right', 'top', 'bottom'])

export const skinProjectSchema = toolObject('skin_project', {
  action: z.enum([
    'create',
    'list',
    'inspect',
    'inspect_part',
    'set_meta',
    'import_closet',
    'import_account',
    'import_player',
    'import_file',
    'list_closet',
    'undo',
    'redo',
    'delete',
  ]).describe('Player skin project lifecycle action.'),
  id: z.string().min(1).optional().describe('Skin project id (required for all actions except list and list_closet).'),
  name: z.string().optional().describe('Human-readable skin display name.'),
  variant: z.enum(['classic', 'slim']).optional().describe('Minecraft skin arm model: "classic" (Steve 4px arms, default) or "slim" (Alex 3px arms).'),
  description: z.string().optional().describe('Short description of the skin.'),
  layers: z.array(z.object({ id: z.string().min(1), name: z.string().optional() })).min(1).optional().describe('For create: optional initial bottom-to-top composite layer stack (defaults to ["base", "clothing", "accessories"]).'),
  closetSkinId: z.string().min(1).optional().describe('For import_closet: Local Closet skin id from action="list_closet".'),
  userId: z.string().optional().describe('For import_account: Minecraft account id or username to import current skin from (omit to use first/active account).'),
  playerName: z.string().min(1).optional().describe('For import_player: Minecraft player username to fetch skin from online (Mojang/Microsoft official, LittleSkin, Ely.by, or a configured Yggdrasil authority).'),
  authority: z.string().min(1).optional().describe('For import_player: skin lookup authority — "microsoft"/"mojang" (default), "littleskin", "ely.by", or an exact configured Yggdrasil server URL.'),
  filePath: z.string().optional().describe('For import_file: PNG path relative to the active instance (e.g. "skins/my.png") or absolute PNG path if provided by user.'),
  instanceId: instanceIdSchema.optional().describe('Instance id for resolving relative filePath in import_file.'),
  part: skinBodyPartSchema.optional().describe('For inspect_part: body part to inspect as ASCII pixel grid.'),
  partLayer: skinPartLayerSchema.optional().describe('For inspect_part: "base" (inner skin) or "overlay" (hat/jacket/sleeves/pants 2nd layer).'),
  face: skinFaceSchema.optional().describe('For inspect_part: face direction on the body part.'),
  layerId: z.string().optional().describe('For inspect_part: inspect a specific canvas layer (omit to inspect flattened composite).'),
  overwrite: z.boolean().optional().describe('Allow overwriting an existing skin project with the same id.'),
})

export const skinLayerSchema = toolObject('skin_layer', {
  id: z.string().min(1).describe('Skin project id.'),
  action: z.enum(['add', 'remove', 'update', 'reorder', 'duplicate', 'merge_down', 'flatten']).describe('Composite layer management operation.'),
  layerId: z.string().optional().describe('Target layer id (required for add/remove/update/duplicate/merge_down).'),
  newLayerId: z.string().optional().describe('For duplicate: new layer id.'),
  name: z.string().optional().describe('Layer display name (for add/update/duplicate/flatten).'),
  visible: z.boolean().optional().describe('For update: toggle layer visibility in composite output.'),
  opacity: z.number().min(0).max(1).optional().describe('For add/update: layer opacity from 0.0 to 1.0.'),
  index: z.number().int().nonnegative().optional().describe('For add: optional 0-based insertion stack index (0 = bottom).'),
  order: z.array(z.string().min(1)).min(1).optional().describe('For reorder: bottom-to-top ordered array of layer ids.'),
})

export const skinEditSchema = toolObject('skin_edit', {
  id: z.string().min(1).describe('Skin project id.'),
  layerId: z.string().optional().describe('Target composite canvas layer id (e.g. "base", "clothing", "accessories"). Defaults to the first visible layer.'),
  paintParts: z.array(z.object({
    part: skinBodyPartSchema.describe('Body part: head, body, right_arm, left_arm, right_leg, left_leg.'),
    partLayer: skinPartLayerSchema.optional().describe('"base" (inner skin, default) or "overlay" (2nd 3D outer layer: hat/jacket/sleeves/pants).'),
    faces: z.array(z.union([skinFaceSchema, z.literal('sides'), z.literal('all')])).min(1).optional().describe('Faces to paint (default ["all"]; "sides" = front/back/left/right).'),
    grid: z.object({
      palette: z.record(z.string(), z.string()),
      rows: z.array(z.string()).min(1),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      blend: z.boolean().optional(),
      fitToClip: z.boolean().optional(),
    }).optional(),
    ops: z.array(pixelOpSchema).optional(),
  })).min(1).optional().describe('RECOMMENDED: Paint body parts and faces directly by name (automatically resolves exact 64x64 UV rects for Classic 4px or Slim 3px arms, on both base and overlay 2nd layer!).'),
  mirrorLimbs: z.array(z.object({
    limb: z.enum(['arm', 'leg']),
    from: z.enum(['right', 'left']).optional().describe('Source side to mirror from (default "right" -> "left").'),
    partLayers: z.array(skinPartLayerSchema).min(1).optional().describe('Which skin layers to mirror (default both ["base", "overlay"]).'),
  })).min(1).optional().describe('Mirror an arm or leg onto the opposite side with automatic horizontal flipping and outer-face swapping.'),
  clear: z.array(z.object({
    part: skinBodyPartSchema.optional(),
    partLayer: skinPartLayerSchema.optional(),
    faces: z.array(z.union([skinFaceSchema, z.literal('sides'), z.literal('all')])).min(1).optional(),
    rect: z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().positive(), height: z.number().int().positive() }).optional(),
  })).min(1).optional().describe('Clear regions or body-part faces to transparent on the target layer.'),
  grid: z.object({
    palette: z.record(z.string(), z.string()),
    rows: z.array(z.string()).min(1),
    x: z.number().int().optional(),
    y: z.number().int().optional(),
    blend: z.boolean().optional(),
  }).optional().describe('Optional raw 64x64 canvas ASCII pixel grid.'),
  ops: z.array(pixelOpSchema).optional().describe('Optional raw 64x64 procedural pixel operations.'),
})

export const skinRenderSchema = toolObject('skin_render', {
  id: z.string().min(1).describe('Skin project id.'),
  mode: z.enum(['sheet', 'single', 'uv_map']).optional().describe('"sheet" renders a 2x2 3D character sheet (ISO Front-Right, ISO Back-Left, Front, Back, default); "single" renders one 3D angle; "uv_map" renders the upscaled 64x64 flat texture with UV guides.'),
  view: z.enum(['iso_front', 'iso_back', 'front', 'back', 'left', 'right']).optional().describe('Camera preset when mode="single".'),
  size: z.number().int().min(128).max(1024).optional().describe('Output image width/height in pixels (default 512).'),
  showOverlay: z.boolean().optional().describe('Whether to render the outer 2nd-layer skin overlays (hat/jacket/sleeves/pants). Default true.'),
})

export const skinSaveSchema = toolObject('skin_save', {
  id: z.string().min(1).describe('Skin project id.'),
  target: z.enum(['closet', 'file', 'upload', 'closet_and_upload']).describe(
    '"closet": save flattened 64x64 PNG into XMCL Local Closet (can also update/equip); "file": write PNG to a local path; "upload": upload directly to a signed-in Minecraft user account (Microsoft / Yggdrasil / Offline); "closet_and_upload": save to Local Closet AND upload to the account.',
  ),
  name: z.string().optional().describe('Display name in Local Closet (defaults to project name).'),
  replaceClosetSkinId: z.string().optional().describe('For closet/closet_and_upload: optionally replace an existing Local Closet skin entry.'),
  outputPath: z.string().optional().describe('For target="file": destination .png path (relative to active instance or absolute).'),
  instanceId: instanceIdSchema.optional().describe('Instance id for resolving relative outputPath.'),
  userId: z.string().optional().describe('For target="upload" / "closet_and_upload" (or equipping in closet): target Minecraft user account id, username, or profile name. Omit to use the active/first account.'),
  gameProfileId: z.string().optional().describe('Optional specific game profile id under the user account.'),
  equipInCloset: z.boolean().optional().describe('When saving to closet with a userId/account, mark it as equipped in Local Closet (default true when userId is known).'),
})

const aliases: Record<string, Record<string, string>> = {
  instances_create: {
    version: 'minecraft',
    minecraftVersion: 'minecraft',
    mc: 'minecraft',
    gameVersion: 'minecraft',
    loader: 'fabricLoader',
    fabric: 'fabricLoader',
    fabricVersion: 'fabricLoader',
    runtime: 'minecraft and fabricLoader',
  },
  runtime_install: {
    version: 'instances_create.minecraft',
    minecraft: 'instances_create.minecraft',
    loader: 'instances_create.fabricLoader',
    fabricLoader: 'instances_create.fabricLoader',
    runtime: 'instances_create.minecraft and instances_create.fabricLoader',
  },
  logs_read: {
    path: 'name',
    file: 'name',
    log: 'name',
  },
  launch: {
    account: 'user',
    username: 'user',
    player: 'user',
  },
  vfs_write: {
    text: 'content',
    body: 'content',
    fullContent: 'content',
    contents: 'content',
    data: 'content',
    new_text: 'content',
    type: 'kind',
    mode: 'kind',
    variant: 'kind',
    edit: 'kind',
    old_string: 'replacements[].match',
    new_string: 'replacements[].replace',
    from: 'replacements[].match',
    to: 'replacements[].replace',
    find: 'replacements[].match',
    old: 'replacements[].match',
    new: 'replacements[].replace',
    search: 'replacements[].match',
  },
}

const replacementAliases: Record<string, string> = {
  from: 'match',
  find: 'match',
  old: 'match',
  search: 'match',
  old_string: 'match',
  to: 'replace',
  new: 'replace',
  new_string: 'replace',
}

function aliasHint(tool: string, key: string, path: PropertyKey[]) {
  if (path.includes('replacements') && replacementAliases[key]) {
    return `Use "${replacementAliases[key]}" inside each replacements item.`
  }
  const alias = aliases[tool]?.[key]
  if (!alias) return `See the expected fields below.`
  if (alias.includes(' ')) return `Use ${alias}.`
  if (alias.includes('.')) return `That value belongs on ${alias}.`
  return `Use "${alias}" instead.`
}

export function expectedShape(schema: z.ZodType) {
  const json = toJSONSchema(schema) as {
    properties?: Record<string, { description?: string }>
    required?: string[]
  }
  const required = new Set(json.required ?? [])
  const properties = json.properties ?? {}
  const fields = Object.entries(properties).map(([key, value]) => {
    const presence = required.has(key) ? 'required' : 'optional'
    const description = value.description ? `: ${value.description}` : ''
    return `${key} (${presence}${description})`
  })
  return fields.length > 0 ? fields.join('; ') : 'no fields'
}

export function formatInputError(tool: string, schema: z.ZodType, error: z.ZodError) {
  const issues = error.issues.map((issue) => {
    const path = pathOf(issue.path)
    if (issue.code === 'unrecognized_keys') {
      return issue.keys
        .map(
          (key) =>
            `unrecognized field "${key}" at ${path}. ${aliasHint(tool, key, issue.path)}`,
        )
        .join(' ')
    }
    return `${path}: ${issue.message}`
  })
  return `${tool} input does not match its schema. ${issues.join(' ')} Expected: ${expectedShape(schema)}`
}

export const multiplayerStatusSchema = toolObject('multiplayer_status', {})

export const multiplayerNetworkDiagnosticsSchema = toolObject('multiplayer_network_diagnostics', {
  refreshNat: z
    .boolean()
    .optional()
    .describe('If true, triggers a fresh NAT type probe before returning diagnostics.'),
})

export const multiplayerLogsReadSchema = toolObject('multiplayer_logs_read', {
  tailLines: z
    .number()
    .int()
    .min(1)
    .max(300)
    .optional()
    .describe('Number of trailing lines to read from multiplayer.log (default 100, max 300).'),
  filter: z
    .string()
    .min(1)
    .max(120)
    .optional()
    .describe('Optional case-insensitive substring filter applied before taking the tail.'),
})

export function parseInput<T>(
  tool: string,
  schema: z.ZodType<T>,
  raw: unknown,
): { ok: true; data: T } | { ok: false; result: CommandResult<never> } {
  const parsed = schema.safeParse(raw ?? {})
  if (parsed.success) return { ok: true, data: parsed.data }
  return {
    ok: false,
    result: failure(
      agentError('validation', formatInputError(tool, schema, parsed.error), { retryable: true }),
    ),
  }
}
