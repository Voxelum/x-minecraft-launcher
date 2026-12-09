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
})

export const importModpackSchema = toolObject('import_modpack', {
  path: z.string().min(1).describe('Absolute filesystem path of a modpack archive on this computer.'),
})

export const runtimeInstallSchema = toolObject('runtime_install', {
    instanceId: instanceIdSchema,
    side: z
      .enum(['client', 'server'])
      .optional()
      .describe(
        'client installs the client runtime. server installs the dedicated-server files. This tool does not accept a Minecraft version; set minecraft and fabricLoader with instances_create.',
      ),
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
      .describe('File name, resource name, or path of the mod, resource pack, or shader pack.'),
    action: z
      .enum(['enable', 'disable', 'remove'])
      .describe(
        'enable or disable toggles the resource; remove stages removal into the install manifest (apply with install_apply). For shaderpack, disable deselects the active shader pack.',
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

export const modrinthTagsSchema = toolObject('modrinth_tags', {
    kind: z
      .enum(['loaders', 'game_versions', 'licenses', 'all'])
      .optional()
      .describe('Tag kind to fetch: "loaders", "game_versions", "licenses", or "all" (default "all").'),
    tag: z
      .enum(['loaders', 'game-versions', 'game_versions', 'licenses', 'all'])
      .optional()
      .describe('Alias for kind (accepts "game-versions" as well as "game_versions").'),
})

export const modrinthCategoriesSchema = toolObject('modrinth_categories', {
    projectType: z
      .enum(['mod', 'resourcepack', 'shader', 'modpack', 'datapack'])
      .optional()
      .describe('Optional Modrinth project type filter.'),
    type: z
      .enum(['mod', 'resourcepack', 'shader', 'modpack', 'datapack'])
      .optional()
      .describe('Alias for projectType.'),
    header: z.string().min(1).optional().describe('Optional category header/group filter.'),
})

export const modrinthProjectSchema = toolObject('modrinth_project', {
    id: z.string().min(1).optional().describe('Single Modrinth project id or slug.'),
    ids: z
      .array(z.string().min(1))
      .min(1)
      .optional()
      .describe('List of Modrinth project ids or slugs.'),
})

export const modrinthVersionSchema = toolObject('modrinth_version', {
    id: z.string().min(1).optional().describe('Single Modrinth version id.'),
    ids: z.array(z.string().min(1)).min(1).optional().describe('List of Modrinth version ids.'),
})

export const modrinthHashSchema = toolObject('modrinth_hash', {
    hash: z.string().min(1).optional().describe('Single file hash to look up on Modrinth.'),
    hashes: z.array(z.string().min(1)).min(1).optional().describe('List of file hashes to look up on Modrinth.'),
    algorithm: z.enum(['sha1', 'sha512']).optional().describe('Hash algorithm. Defaults to "sha1".'),
    latest: z
      .boolean()
      .optional()
      .describe('When true, resolve the latest compatible version for the hash(es). Defaults to false.'),
    loaders: z.array(z.string().min(1)).optional().describe('Loader filters used when latest is true.'),
    gameVersions: z.array(z.string().min(1)).optional().describe('Minecraft version filters used when latest is true.'),
    multiple: z
      .boolean()
      .optional()
      .describe('When true and looking up a single hash without latest, return all matching versions.'),
})

export const modrinthUserSchema = toolObject('modrinth_user', {
    id: z.string().min(1).describe('Modrinth user id or username.'),
    include: z
      .enum(['projects', 'follows', 'followed', 'collections'])
      .optional()
      .describe('Optional related resource to fetch: "projects", "follows" (or "followed"), or "collections".'),
    related: z
      .enum(['projects', 'follows', 'followed', 'collections'])
      .optional()
      .describe('Alias for include.'),
})

export const modrinthTeamSchema = toolObject('modrinth_team', {
    projectId: z.string().min(1).optional().describe('Modrinth project id or slug.'),
    project: z.string().min(1).optional().describe('Alias for projectId.'),
    teamId: z.string().min(1).optional().describe('Modrinth team id.'),
})

export const curseforgeCategoriesSchema = toolObject('curseforge_categories', {
    classId: z.number().int().positive().optional().describe('Optional CurseForge classId filter.'),
    classesOnly: z.boolean().optional().describe('When true, return only top-level class categories.'),
})

export const curseforgeProjectSchema = toolObject('curseforge_project', {
    id: z.number().int().positive().optional().describe('Single CurseForge project id.'),
    ids: z.array(z.number().int().positive()).min(1).optional().describe('List of CurseForge project ids.'),
})

export const curseforgeFileSchema = toolObject('curseforge_file', {
    modId: z.number().int().positive().optional().describe('CurseForge project/mod id.'),
    project: z.number().int().positive().optional().describe('Alias for modId.'),
    fileId: z.number().int().positive().optional().describe('CurseForge file id.'),
    file: z.number().int().positive().optional().describe('Alias for fileId.'),
})

export const curseforgeFilesByIdSchema = toolObject('curseforge_files_by_id', {
    fileIds: z.array(z.number().int().positive()).min(1).optional().describe('CurseForge file ids to fetch.'),
    ids: z.array(z.number().int().positive()).min(1).optional().describe('Alias for fileIds.'),
})

export const curseforgeDescriptionSchema = toolObject('curseforge_description', {
    modId: z.number().int().positive().optional().describe('CurseForge project/mod id.'),
    project: z.number().int().positive().optional().describe('Alias for modId.'),
})

export const curseforgeChangelogSchema = toolObject('curseforge_changelog', {
    modId: z.number().int().positive().optional().describe('CurseForge project/mod id.'),
    project: z.number().int().positive().optional().describe('Alias for modId.'),
    fileId: z.number().int().positive().optional().describe('CurseForge file id.'),
    file: z.number().int().positive().optional().describe('Alias for fileId.'),
})

export const curseforgeFingerprintsSchema = toolObject('curseforge_fingerprints', {
    fingerprints: z.array(z.number().int().nonnegative()).min(1).describe('CurseForge murmur2 file fingerprints.'),
    fuzzy: z.boolean().optional().describe('When true, use fuzzy fingerprint matching. Defaults to false.'),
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
    timeoutMs: z.number().nonnegative().optional().describe('Maximum wait time in milliseconds.'),
    timeoutSeconds: z.number().nonnegative().optional().describe('Alias for timeoutMs in seconds.'),
})

export const serverModsDeploySchema = toolObject('server_mods_deploy', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    files: z.array(z.string().min(1)).optional().describe('Specific mod paths, file names, or mod ids to deploy to the local server.'),
    paths: z.array(z.string().min(1)).optional().describe('Alias for files.'),
    compatible: z
      .boolean()
      .optional()
      .describe('When true (default when files is omitted), deploy all enabled server-compatible mods.'),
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

export const remoteTestSchema = toolObject('remote_test', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
})

export const remoteServiceSchema = toolObject('remote_service', {
    instanceId: instanceIdSchema.optional().describe('Instance id. Omit to use the active instance.'),
    action: z
      .enum(['install', 'uninstall', 'start', 'stop', 'restart'])
      .describe('Remote server systemd service action to execute.'),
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
