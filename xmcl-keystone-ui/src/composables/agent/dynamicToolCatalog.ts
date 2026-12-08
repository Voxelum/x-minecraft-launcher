import { Schema, type TSchema } from './schema'

export type AgentLoader = 'forge' | 'neoforge' | 'fabric' | 'quilt'
export type AgentProjectType = 'mod' | 'resourcepack' | 'shader' | 'modpack' | 'datapack'
export type AgentMinecraftVersionType = 'release' | 'snapshot' | 'old_beta' | 'old_alpha'

export type AgentModrinthQuery =
  | { kind: 'tags'; tag: 'loaders' | 'game-versions' | 'licenses' }
  | { kind: 'projects'; ids: string[] }
  | { kind: 'versions'; ids: string[] }
  | {
      kind: 'versions-by-hash'
      hashes: string[]
      algorithm: string
      latest: boolean
      loaders: string[]
      gameVersions: string[]
      multiple: boolean
    }
  | { kind: 'user'; id: string; related?: 'projects' | 'followed' | 'collections' }
  | { kind: 'authenticated-user' }
  | { kind: 'team'; project: string }

export type AgentCurseforgeQuery =
  | { kind: 'projects'; ids: number[] }
  | { kind: 'file'; project: number; file: number }
  | { kind: 'files'; ids: number[] }
  | { kind: 'description'; project: number }
  | { kind: 'changelog'; project: number; file: number }
  | { kind: 'fingerprints'; fingerprints: number[]; fuzzy: boolean }

export type AgentModrinthMutation =
  | { kind: 'follow' | 'unfollow'; project: string }
  | { kind: 'collection-create'; name: string; description: string; projects: string[] }
  | { kind: 'collection-add' | 'collection-remove'; collection: string; project: string }
  | { kind: 'collection-delete'; collection: string }

export interface AgentCommandOperations {
  listDocuments(signal?: AbortSignal): Promise<unknown>
  searchDocuments(input: { query: string; limit: number }, signal?: AbortSignal): Promise<unknown>
  readDocument(id: string, signal?: AbortSignal): Promise<unknown>
  getSystemInfo(signal?: AbortSignal): Promise<unknown>
  queryModrinth(input: AgentModrinthQuery, signal?: AbortSignal): Promise<unknown>
  mutateModrinth(input: AgentModrinthMutation, signal?: AbortSignal): Promise<unknown>
  getModrinthCategories(input: { type?: AgentProjectType }, signal?: AbortSignal): Promise<unknown>
  queryCurseforge(input: AgentCurseforgeQuery, signal?: AbortSignal): Promise<unknown>
  getCurseforgeCategories(input: { classId?: number }, signal?: AbortSignal): Promise<unknown>
  listLocalVersions(
    input: { server: boolean; refresh: boolean },
    signal?: AbortSignal,
  ): Promise<unknown>
  getLocalVersion(input: { id: string; server: boolean }, signal?: AbortSignal): Promise<unknown>
  refreshLocalVersions(
    input: { id?: string; server: boolean },
    signal?: AbortSignal,
  ): Promise<unknown>
  deleteLocalVersion(input: { id: string }, signal?: AbortSignal): Promise<unknown>
  openLocalVersion(input: { id?: string }, signal?: AbortSignal): Promise<unknown>
  getServerStatus(signal?: AbortSignal): Promise<unknown>
  installServer(signal?: AbortSignal): Promise<unknown>
  deployServerMods(
    input: { compatible: boolean; paths: string[] },
    signal?: AbortSignal,
  ): Promise<unknown>
  startServer(input: { nogui: boolean }, signal?: AbortSignal): Promise<unknown>
  stopServer(input: { force: boolean }, signal?: AbortSignal): Promise<unknown>
  getRemoteServerStatus(signal?: AbortSignal): Promise<unknown>
  testRemoteServerConnection(signal?: AbortSignal): Promise<unknown>
  installRemoteServerService(signal?: AbortSignal): Promise<unknown>
  uninstallRemoteServerService(signal?: AbortSignal): Promise<unknown>
  startRemoteServer(signal?: AbortSignal): Promise<unknown>
  stopRemoteServer(signal?: AbortSignal): Promise<unknown>
  restartRemoteServer(signal?: AbortSignal): Promise<unknown>
  selectAccount(input: { ref: string }, signal?: AbortSignal): Promise<unknown>
  diagnoseJava(signal?: AbortSignal): Promise<unknown>
  listJava(input: { refresh: boolean }, signal?: AbortSignal): Promise<unknown>
  installJava(signal?: AbortSignal): Promise<unknown>
  checkModDependencies(signal?: AbortSignal): Promise<unknown>
  installModDependencies(signal?: AbortSignal): Promise<unknown>
  scanUnusedMods(signal?: AbortSignal): Promise<unknown>
  checkModUpdates(
    input: { policy?: string; skipVersion?: boolean },
    signal?: AbortSignal,
  ): Promise<unknown>
  stageModUpdates(signal?: AbortSignal): Promise<unknown>
  linkWorldAsServer(input: { world: string }, signal?: AbortSignal): Promise<unknown>
  diagnoseInstance(signal?: AbortSignal): Promise<unknown>
  repairInstance(signal?: AbortSignal): Promise<unknown>
  listVfs(path: string, signal?: AbortSignal): Promise<unknown>
  readVfs(
    input: { path: string; tailLines?: number; offset?: number; limit?: number },
    signal?: AbortSignal,
  ): Promise<unknown>
  removeVfs(paths: string[], signal?: AbortSignal): Promise<unknown>
  grepConfig(
    input: { pattern: string; path?: string; ignoreCase: boolean; offset?: number; limit?: number },
    signal?: AbortSignal,
  ): Promise<unknown>
  wait(
    input: { timeoutSeconds?: number; gameProcess?: number },
    signal?: AbortSignal,
  ): Promise<unknown>
  navigateUi(input: { path: string }, signal?: AbortSignal): Promise<unknown>
}

export interface AgentStagedInstallHandlers {
  installMod(input: { ref: string }, signal?: AbortSignal): Promise<unknown>
  installResourcePack(input: { ref: string }, signal?: AbortSignal): Promise<unknown>
  installShaderPack(input: { ref: string }, signal?: AbortSignal): Promise<unknown>
  installSave(input: { ref: string }, signal?: AbortSignal): Promise<unknown>
}

export interface DynamicToolDescriptor {
  name: string
  description: string
  category?: string
  readonly?: boolean
  inputSchema?: Record<string, unknown>
}

export interface LocalDynamicTool {
  name: string
  description: string
  category: string
  readonly?: boolean
  schema: TSchema
  execute(args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown>
}

export interface MainDynamicToolBridge {
  listDynamicTools(options?: { includeSchema?: boolean }): Promise<DynamicToolDescriptor[]>
  invokeDynamicTool(name: string, args: Record<string, unknown>): Promise<unknown>
}

export function withModrinthSearchInstallRef<
  T extends { project_id: string; latest_version?: string },
>(project: T): T & { installRef?: string } {
  return typeof project.latest_version === 'string' && project.latest_version
    ? { ...project, installRef: `modrinth:${project.project_id}@${project.latest_version}` }
    : { ...project }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function validateSchemaValue(
  schema: Record<string, unknown>,
  value: unknown,
  path: string,
): string[] {
  if (Array.isArray(schema.anyOf)) {
    const branches = schema.anyOf.filter(isRecord)
    const matched = branches.some((branch) => validateSchemaValue(branch, value, path).length === 0)
    if (!matched) {
      const literals = branches
        .map((branch) => ('const' in branch ? JSON.stringify(branch.const) : undefined))
        .filter((item): item is string => item !== undefined)
      if (literals.length === branches.length && literals.length > 0) {
        return [`${path} must be one of: ${literals.join(', ')}`]
      }
      return [`${path} does not match any allowed schema`]
    }
    return []
  }

  if ('const' in schema) {
    if (value !== schema.const) {
      return [`${path} must equal ${JSON.stringify(schema.const)}`]
    }
    return []
  }

  if (Array.isArray(schema.enum)) {
    if (!schema.enum.includes(value)) {
      return [`${path} must be one of: ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}`]
    }
    return []
  }

  const expectedType = schema.type
  if (expectedType === 'string') {
    if (typeof value !== 'string') return [`${path} must be a string`]
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      return [`${path} must have at least ${schema.minLength} character(s)`]
    }
    return []
  }

  if (expectedType === 'number' || expectedType === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return [`${path} must be a ${expectedType}`]
    }
    if (expectedType === 'integer' && !Number.isInteger(value)) {
      return [`${path} must be an integer`]
    }
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      return [`${path} must be >= ${schema.minimum}`]
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      return [`${path} must be <= ${schema.maximum}`]
    }
    return []
  }

  if (expectedType === 'boolean') {
    if (typeof value !== 'boolean') return [`${path} must be a boolean`]
    return []
  }

  if (expectedType === 'array') {
    if (!Array.isArray(value)) return [`${path} must be an array`]
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      return [`${path} must have at least ${schema.minItems} item(s)`]
    }
    const itemSchema = isRecord(schema.items) ? schema.items : undefined
    if (!itemSchema) return []
    const errors: string[] = []
    for (let i = 0; i < value.length; i++) {
      errors.push(...validateSchemaValue(itemSchema, value[i], `${path}[${i}]`))
    }
    return errors
  }

  if (expectedType === 'object') {
    if (!isRecord(value)) return [`${path} must be an object`]
    const errors: string[] = []
    const required = Array.isArray(schema.required)
      ? schema.required.filter((item): item is string => typeof item === 'string')
      : []
    for (const key of required) {
      if (!(key in value) || value[key] === undefined) {
        errors.push(`Missing required field "${key}"`)
      }
    }
    const properties = isRecord(schema.properties) ? schema.properties : undefined
    if (properties) {
      for (const [key, propValue] of Object.entries(value)) {
        if (propValue === undefined) continue
        const propSchema = properties[key]
        if (isRecord(propSchema)) {
          errors.push(...validateSchemaValue(propSchema, propValue, key))
        }
      }
    }
    if (isRecord(schema.additionalProperties)) {
      for (const [key, propValue] of Object.entries(value)) {
        if (propValue === undefined) continue
        if (properties && key in properties) continue
        errors.push(...validateSchemaValue(schema.additionalProperties, propValue, `${path}.${key}`))
      }
    }
    return errors
  }

  return []
}

export function validateDynamicToolArgs(schema: TSchema, args: unknown): string[] {
  return validateSchemaValue(schema as unknown as Record<string, unknown>, args, 'args')
}

const ProjectTypeSchema = Schema.Union([
  Schema.Literal('mod'),
  Schema.Literal('resourcepack'),
  Schema.Literal('shader'),
  Schema.Literal('modpack'),
  Schema.Literal('datapack'),
])

const EmptyObjectSchema = Schema.Object({})

const MarketInstallRefSchema = Schema.Object({
  ref: Schema.String({
    minLength: 1,
    description:
      'Market reference to stage, e.g. "modrinth:<projectId>@<versionId>" or "curseforge:<modId>@<fileId>".',
  }),
})

export function createLauncherDynamicTools(
  ops: AgentCommandOperations,
  stagedInstall: AgentStagedInstallHandlers,
): LocalDynamicTool[] {
  return [
    // --- VFS Mutations ---
    {
      name: 'vfs_rm',
      category: 'vfs',
      description:
        'Stage removals under mods, resourcepacks, and shaderpacks in the pending instance manifest, or delete saves/logs/crash-reports/config files after explicit user confirmation.',
      schema: Schema.Object({
        paths: Schema.Array(Schema.String({ minLength: 1 }), {
          minItems: 1,
          description: 'Relative instance VFS paths to stage for removal or delete.',
        }),
      }),
      execute: (args, signal) =>
        ops.removeVfs(Array.isArray(args.paths) ? args.paths.map(String) : [], signal),
    },

    // --- Modrinth ---
    {
      name: 'modrinth_tags',
      category: 'modrinth',
      readonly: true,
      description: 'List Modrinth tags (loaders, game-versions, or licenses).',
      schema: Schema.Object({
        tag: Schema.Union([
          Schema.Literal('loaders'),
          Schema.Literal('game-versions'),
          Schema.Literal('licenses'),
        ]),
      }),
      execute: (args, signal) =>
        ops.queryModrinth(
          { kind: 'tags', tag: args.tag as 'loaders' | 'game-versions' | 'licenses' },
          signal,
        ),
    },
    {
      name: 'modrinth_categories',
      category: 'modrinth',
      readonly: true,
      description: 'List Modrinth categories, optionally filtered by project type.',
      schema: Schema.Object({
        type: Schema.Optional(ProjectTypeSchema),
      }),
      execute: (args, signal) =>
        ops.getModrinthCategories({ type: args.type as AgentProjectType | undefined }, signal),
    },
    {
      name: 'modrinth_project',
      category: 'modrinth',
      readonly: true,
      description: 'Fetch one or more Modrinth projects by ID or slug.',
      schema: Schema.Object({
        ids: Schema.Array(Schema.String({ minLength: 1 }), { minItems: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryModrinth({ kind: 'projects', ids: (args.ids as string[]).map(String) }, signal),
    },
    {
      name: 'modrinth_version',
      category: 'modrinth',
      readonly: true,
      description: 'Fetch one or more Modrinth versions by version ID.',
      schema: Schema.Object({
        ids: Schema.Array(Schema.String({ minLength: 1 }), { minItems: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryModrinth({ kind: 'versions', ids: (args.ids as string[]).map(String) }, signal),
    },
    {
      name: 'modrinth_hash',
      category: 'modrinth',
      readonly: true,
      description: 'Resolve Modrinth versions from file hashes (sha1 or sha512).',
      schema: Schema.Object({
        hashes: Schema.Array(Schema.String({ minLength: 1 }), { minItems: 1 }),
        algorithm: Schema.Optional(Schema.Union([Schema.Literal('sha1'), Schema.Literal('sha512')])),
        latest: Schema.Optional(Schema.Boolean()),
        loaders: Schema.Optional(Schema.Array(Schema.String())),
        gameVersions: Schema.Optional(Schema.Array(Schema.String())),
        multiple: Schema.Optional(Schema.Boolean()),
      }),
      execute: (args, signal) =>
        ops.queryModrinth(
          {
            kind: 'versions-by-hash',
            hashes: (args.hashes as string[]).map(String),
            algorithm: typeof args.algorithm === 'string' ? args.algorithm : 'sha1',
            latest: Boolean(args.latest),
            loaders: Array.isArray(args.loaders) ? args.loaders.map(String) : [],
            gameVersions: Array.isArray(args.gameVersions) ? args.gameVersions.map(String) : [],
            multiple: Boolean(args.multiple),
          },
          signal,
        ),
    },
    {
      name: 'modrinth_user',
      category: 'modrinth',
      readonly: true,
      description: 'Fetch a Modrinth user profile or their projects/followed/collections.',
      schema: Schema.Object({
        id: Schema.String({ minLength: 1 }),
        related: Schema.Optional(
          Schema.Union([
            Schema.Literal('projects'),
            Schema.Literal('followed'),
            Schema.Literal('collections'),
          ]),
        ),
      }),
      execute: (args, signal) =>
        ops.queryModrinth(
          {
            kind: 'user',
            id: String(args.id),
            related: args.related as 'projects' | 'followed' | 'collections' | undefined,
          },
          signal,
        ),
    },
    {
      name: 'modrinth_team',
      category: 'modrinth',
      readonly: true,
      description: 'Fetch team members for a Modrinth project.',
      schema: Schema.Object({
        project: Schema.String({ minLength: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryModrinth({ kind: 'team', project: String(args.project) }, signal),
    },
    {
      name: 'modrinth_me',
      category: 'modrinth',
      readonly: true,
      description: 'Fetch the currently authenticated Modrinth user.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.queryModrinth({ kind: 'authenticated-user' }, signal),
    },
    {
      name: 'modrinth_follow',
      category: 'modrinth',
      description: 'Follow a Modrinth project.',
      schema: Schema.Object({ project: Schema.String({ minLength: 1 }) }),
      execute: (args, signal) =>
        ops.mutateModrinth({ kind: 'follow', project: String(args.project) }, signal),
    },
    {
      name: 'modrinth_unfollow',
      category: 'modrinth',
      description: 'Unfollow a Modrinth project.',
      schema: Schema.Object({ project: Schema.String({ minLength: 1 }) }),
      execute: (args, signal) =>
        ops.mutateModrinth({ kind: 'unfollow', project: String(args.project) }, signal),
    },
    {
      name: 'modrinth_collection_create',
      category: 'modrinth',
      description: 'Create a new Modrinth collection.',
      schema: Schema.Object({
        name: Schema.String({ minLength: 1 }),
        description: Schema.Optional(Schema.String()),
        projects: Schema.Optional(Schema.Array(Schema.String())),
      }),
      execute: (args, signal) =>
        ops.mutateModrinth(
          {
            kind: 'collection-create',
            name: String(args.name),
            description: typeof args.description === 'string' ? args.description : '',
            projects: Array.isArray(args.projects) ? args.projects.map(String) : [],
          },
          signal,
        ),
    },
    {
      name: 'modrinth_collection_add',
      category: 'modrinth',
      description: 'Add a project to a Modrinth collection.',
      schema: Schema.Object({
        collection: Schema.String({ minLength: 1 }),
        project: Schema.String({ minLength: 1 }),
      }),
      execute: (args, signal) =>
        ops.mutateModrinth(
          {
            kind: 'collection-add',
            collection: String(args.collection),
            project: String(args.project),
          },
          signal,
        ),
    },
    {
      name: 'modrinth_collection_remove',
      category: 'modrinth',
      description: 'Remove a project from a Modrinth collection.',
      schema: Schema.Object({
        collection: Schema.String({ minLength: 1 }),
        project: Schema.String({ minLength: 1 }),
      }),
      execute: (args, signal) =>
        ops.mutateModrinth(
          {
            kind: 'collection-remove',
            collection: String(args.collection),
            project: String(args.project),
          },
          signal,
        ),
    },
    {
      name: 'modrinth_collection_delete',
      category: 'modrinth',
      description: 'Delete a Modrinth collection.',
      schema: Schema.Object({
        collection: Schema.String({ minLength: 1 }),
      }),
      execute: (args, signal) =>
        ops.mutateModrinth({ kind: 'collection-delete', collection: String(args.collection) }, signal),
    },

    // --- CurseForge ---
    {
      name: 'curseforge_categories',
      category: 'curseforge',
      readonly: true,
      description: 'List CurseForge categories, optionally filtered by classId.',
      schema: Schema.Object({
        classId: Schema.Optional(Schema.Integer({ minimum: 1 })),
      }),
      execute: (args, signal) =>
        ops.getCurseforgeCategories(
          { classId: typeof args.classId === 'number' ? args.classId : undefined },
          signal,
        ),
    },
    {
      name: 'curseforge_project',
      category: 'curseforge',
      readonly: true,
      description: 'Fetch one or more CurseForge projects by numeric ID.',
      schema: Schema.Object({
        ids: Schema.Array(Schema.Integer({ minimum: 1 }), { minItems: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryCurseforge({ kind: 'projects', ids: args.ids as number[] }, signal),
    },
    {
      name: 'curseforge_file',
      category: 'curseforge',
      readonly: true,
      description: 'Fetch a specific CurseForge file by project ID and file ID.',
      schema: Schema.Object({
        project: Schema.Integer({ minimum: 1 }),
        file: Schema.Integer({ minimum: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryCurseforge(
          { kind: 'file', project: Number(args.project), file: Number(args.file) },
          signal,
        ),
    },
    {
      name: 'curseforge_files_by_id',
      category: 'curseforge',
      readonly: true,
      description: 'Fetch multiple CurseForge files by their file IDs.',
      schema: Schema.Object({
        ids: Schema.Array(Schema.Integer({ minimum: 1 }), { minItems: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryCurseforge({ kind: 'files', ids: args.ids as number[] }, signal),
    },
    {
      name: 'curseforge_description',
      category: 'curseforge',
      readonly: true,
      description: 'Fetch the HTML/text description of a CurseForge project.',
      schema: Schema.Object({
        project: Schema.Integer({ minimum: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryCurseforge({ kind: 'description', project: Number(args.project) }, signal),
    },
    {
      name: 'curseforge_changelog',
      category: 'curseforge',
      readonly: true,
      description: 'Fetch the changelog of a CurseForge project file.',
      schema: Schema.Object({
        project: Schema.Integer({ minimum: 1 }),
        file: Schema.Integer({ minimum: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryCurseforge(
          { kind: 'changelog', project: Number(args.project), file: Number(args.file) },
          signal,
        ),
    },
    {
      name: 'curseforge_fingerprints',
      category: 'curseforge',
      readonly: true,
      description: 'Match CurseForge files by Murmur2 fingerprints.',
      schema: Schema.Object({
        fingerprints: Schema.Array(Schema.Integer({ minimum: 0 }), { minItems: 1 }),
        fuzzy: Schema.Optional(Schema.Boolean()),
      }),
      execute: (args, signal) =>
        ops.queryCurseforge(
          {
            kind: 'fingerprints',
            fingerprints: args.fingerprints as number[],
            fuzzy: Boolean(args.fuzzy),
          },
          signal,
        ),
    },

    // --- Versions & Metadata ---
    {
      name: 'version_refresh',
      category: 'version',
      description: 'Refresh locally installed versions metadata.',
      schema: Schema.Object({
        id: Schema.Optional(Schema.String()),
        server: Schema.Optional(Schema.Boolean()),
      }),
      execute: (args, signal) =>
        ops.refreshLocalVersions(
          {
            id: typeof args.id === 'string' ? args.id : undefined,
            server: Boolean(args.server),
          },
          signal,
        ),
    },
    {
      name: 'version_delete',
      category: 'version',
      description: 'Delete a locally installed Minecraft version (requires confirmation).',
      schema: Schema.Object({
        id: Schema.String({ minLength: 1 }),
      }),
      execute: (args, signal) => ops.deleteLocalVersion({ id: String(args.id) }, signal),
    },
    {
      name: 'version_open',
      category: 'version',
      description: 'Open the directory of a locally installed Minecraft version.',
      schema: Schema.Object({
        id: Schema.Optional(Schema.String()),
      }),
      execute: (args, signal) =>
        ops.openLocalVersion({ id: typeof args.id === 'string' ? args.id : undefined }, signal),
    },

    // --- Instance ---
    {
      name: 'instance_diagnose',
      category: 'instance',
      readonly: true,
      description: 'Diagnose issues with the selected instance (files, libraries, assets, Java).',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.diagnoseInstance(signal),
    },
    {
      name: 'instance_repair',
      category: 'instance',
      description: 'Repair missing or corrupted files in the selected instance (requires confirmation).',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.repairInstance(signal),
    },

    // --- Java ---
    {
      name: 'java_diagnose',
      category: 'java',
      readonly: true,
      description: 'Diagnose Java compatibility for the selected instance.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.diagnoseJava(signal),
    },
    {
      name: 'java_install',
      category: 'java',
      description: 'Install a compatible Java runtime for the selected instance (requires confirmation).',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.installJava(signal),
    },

    // --- Mods & Resources ---
    {
      name: 'mod_install',
      category: 'mod',
      description:
        'Stage a mod (and its required dependencies) for installation in the selected instance.',
      schema: MarketInstallRefSchema,
      execute: (args, signal) => stagedInstall.installMod({ ref: String(args.ref) }, signal),
    },
    {
      name: 'resourcepack_install',
      category: 'resourcepack',
      description: 'Stage a resource pack for installation in the selected instance.',
      schema: MarketInstallRefSchema,
      execute: (args, signal) =>
        stagedInstall.installResourcePack({ ref: String(args.ref) }, signal),
    },
    {
      name: 'shaderpack_install',
      category: 'shaderpack',
      description: 'Stage a shader pack for installation in the selected instance.',
      schema: MarketInstallRefSchema,
      execute: (args, signal) =>
        stagedInstall.installShaderPack({ ref: String(args.ref) }, signal),
    },
    {
      name: 'save_install',
      category: 'save',
      description: 'Stage a world save for installation in the selected instance.',
      schema: MarketInstallRefSchema,
      execute: (args, signal) => stagedInstall.installSave({ ref: String(args.ref) }, signal),
    },
    {
      name: 'mod_dependencies_check',
      category: 'mod',
      readonly: true,
      description: 'Check missing mod dependencies in the selected instance.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.checkModDependencies(signal),
    },
    {
      name: 'mod_dependencies_install',
      category: 'mod',
      description: 'Install missing mod dependencies in the selected instance.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.installModDependencies(signal),
    },
    {
      name: 'mod_unused_scan',
      category: 'mod',
      readonly: true,
      description: 'Scan for unused library mods in the selected instance.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.scanUnusedMods(signal),
    },
    {
      name: 'mod_update_check',
      category: 'mod',
      readonly: true,
      description: 'Check for available mod updates in the selected instance.',
      schema: Schema.Object({
        policy: Schema.Optional(Schema.String()),
        skipVersion: Schema.Optional(Schema.Boolean()),
      }),
      execute: (args, signal) =>
        ops.checkModUpdates(
          {
            policy: typeof args.policy === 'string' ? args.policy : undefined,
            skipVersion: typeof args.skipVersion === 'boolean' ? args.skipVersion : undefined,
          },
          signal,
        ),
    },
    {
      name: 'mod_update_stage',
      category: 'mod',
      description: 'Stage available mod updates in the instance manifest.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.stageModUpdates(signal),
    },

    // --- Worlds ---
    {
      name: 'world_link_server',
      category: 'world',
      description: 'Link a singleplayer world as the local dedicated server world.',
      schema: Schema.Object({
        world: Schema.String({ minLength: 1 }),
      }),
      execute: (args, signal) => ops.linkWorldAsServer({ world: String(args.world) }, signal),
    },

    // --- Local & Remote Server ---
    {
      name: 'server_install',
      category: 'server',
      description: 'Install the local dedicated server for the selected instance (requires confirmation).',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.installServer(signal),
    },
    {
      name: 'server_start',
      category: 'server',
      description: 'Start the local dedicated server for the selected instance.',
      schema: Schema.Object({
        nogui: Schema.Optional(Schema.Boolean()),
      }),
      execute: (args, signal) =>
        ops.startServer({ nogui: args.nogui !== false }, signal),
    },
    {
      name: 'server_stop',
      category: 'server',
      description: 'Stop the local dedicated server for the selected instance.',
      schema: Schema.Object({
        force: Schema.Optional(Schema.Boolean()),
      }),
      execute: (args, signal) => ops.stopServer({ force: Boolean(args.force) }, signal),
    },
    {
      name: 'server_mods_deploy',
      category: 'server',
      description: 'Deploy mods from the selected instance to the local dedicated server.',
      schema: Schema.Object({
        compatible: Schema.Optional(Schema.Boolean()),
        paths: Schema.Optional(Schema.Array(Schema.String())),
      }),
      execute: (args, signal) =>
        ops.deployServerMods(
          {
            compatible: Boolean(args.compatible),
            paths: Array.isArray(args.paths) ? args.paths.map(String) : [],
          },
          signal,
        ),
    },
    {
      name: 'remote_test',
      category: 'remote',
      readonly: true,
      description: 'Test the connection to the configured remote dedicated server.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.testRemoteServerConnection(signal),
    },
    {
      name: 'remote_service',
      category: 'remote',
      description: 'Manage the remote dedicated server service (install, uninstall, start, stop, restart).',
      schema: Schema.Object({
        action: Schema.Union([
          Schema.Literal('install'),
          Schema.Literal('uninstall'),
          Schema.Literal('start'),
          Schema.Literal('stop'),
          Schema.Literal('restart'),
        ]),
      }),
      execute: (args, signal) => {
        switch (args.action) {
          case 'install':
            return ops.installRemoteServerService(signal)
          case 'uninstall':
            return ops.uninstallRemoteServerService(signal)
          case 'start':
            return ops.startRemoteServer(signal)
          case 'stop':
            return ops.stopRemoteServer(signal)
          case 'restart':
            return ops.restartRemoteServer(signal)
          default:
            throw new Error(`Unsupported remote_service action: ${String(args.action)}`)
        }
      },
    },

    // --- Game, User & UI ---
    {
      name: 'game_wait',
      category: 'game',
      readonly: true,
      description: 'Wait for a running Minecraft process or a timeout in seconds.',
      schema: Schema.Object({
        timeoutSeconds: Schema.Optional(Schema.Number({ minimum: 0 })),
        gameProcess: Schema.Optional(Schema.Integer({ minimum: 1 })),
      }),
      execute: (args, signal) =>
        ops.wait(
          {
            timeoutSeconds:
              typeof args.timeoutSeconds === 'number' ? args.timeoutSeconds : undefined,
            gameProcess: typeof args.gameProcess === 'number' ? args.gameProcess : undefined,
          },
          signal,
        ),
    },
    {
      name: 'user_select',
      category: 'user',
      description: 'Select a Minecraft user account by ID or username.',
      schema: Schema.Object({
        ref: Schema.String({ minLength: 1 }),
      }),
      execute: (args, signal) => ops.selectAccount({ ref: String(args.ref) }, signal),
    },
    {
      name: 'ui_navigate',
      category: 'ui',
      description: 'Navigate the XMCL launcher UI to a route path.',
      schema: Schema.Object({
        path: Schema.String({ minLength: 1 }),
      }),
      execute: (args, signal) => ops.navigateUi({ path: String(args.path) }, signal),
    },
  ]
}

export interface UnifiedDynamicToolCatalog {
  list(options?: {
    prefix?: string
    query?: string
    includeSchema?: boolean
  }): Promise<DynamicToolDescriptor[]>
  schema(name: string): Promise<DynamicToolDescriptor | undefined>
  invoke(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown>
}

export interface UnifiedDynamicToolCatalogOptions {
  /** Main-process tool names to hide from list/schema/invoke (e.g. top-level VFS tools or out-of-scope agent tools). */
  excludeMainTools?: ReadonlySet<string>
  /** Default instanceId (full instance path) to inject when invoking a main-process tool whose schema accepts `instanceId` and none was supplied. */
  defaultInstanceId?: string
}

export const LAUNCHER_EXCLUDED_MAIN_TOOLS: ReadonlySet<string> = new Set([
  // Top-level VFS tools already exposed directly via read/write/search/vfs_rm
  'vfs_list',
  'vfs_read',
  'vfs_write',
  'vfs_delete',
  'vfs_grep',
  // Built-in write() does not produce changeIds for vfs_rollback
  'vfs_rollback',
  // Staged install duplicate still handled by local mod/resourcepack/shaderpack/save_install until Wave 2
  'install_stage',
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

export function createUnifiedDynamicToolCatalog(
  localTools: readonly LocalDynamicTool[],
  mainBridge?: MainDynamicToolBridge,
  options?: UnifiedDynamicToolCatalogOptions,
): UnifiedDynamicToolCatalog {
  const excludeMainTools = options?.excludeMainTools
  const defaultInstanceId = options?.defaultInstanceId
  const localByName = new Map<string, LocalDynamicTool>()
  for (const tool of localTools) {
    if (localByName.has(tool.name)) {
      throw new Error(`Duplicate local dynamic tool name: ${tool.name}`)
    }
    localByName.set(tool.name, tool)
  }

  let mainSchemasCache: Map<string, DynamicToolDescriptor> | undefined

  async function listMainTools(includeSchema: boolean): Promise<DynamicToolDescriptor[]> {
    if (!mainBridge) return []
    try {
      const tools = await mainBridge.listDynamicTools({ includeSchema })
      if (!Array.isArray(tools)) return []
      const filtered = excludeMainTools
        ? tools.filter((tool) => !excludeMainTools.has(tool.name))
        : tools
      if (includeSchema) {
        mainSchemasCache = new Map(filtered.map((tool) => [tool.name, tool]))
      }
      return filtered
    } catch {
      return []
    }
  }

  async function getMainToolSchema(name: string): Promise<DynamicToolDescriptor | undefined> {
    if (excludeMainTools?.has(name)) return undefined
    if (mainSchemasCache?.has(name)) return mainSchemasCache.get(name)
    const tools = await listMainTools(true)
    return tools.find((tool) => tool.name === name)
  }

  function schemaAcceptsInstanceId(schema?: Record<string, unknown>): boolean {
    if (!schema || !isRecord(schema.properties)) return false
    return 'instanceId' in schema.properties
  }

  function toDescriptor(tool: LocalDynamicTool, includeSchema: boolean): DynamicToolDescriptor {
    return {
      name: tool.name,
      description: tool.description,
      category: tool.category,
      readonly: tool.readonly,
      ...(includeSchema ? { inputSchema: tool.schema as unknown as Record<string, unknown> } : {}),
    }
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

  function scoreToolMatch(tool: DynamicToolDescriptor, prefix?: string, query?: string): number {
    if (prefix && !tool.name.startsWith(prefix)) return 0
    if (!query) return 1
    const normalizedQuery = normalizeSearchText(query)
    if (!normalizedQuery) return 1

    const nameNorm = normalizeSearchText(tool.name)
    const categoryNorm = normalizeSearchText(tool.category ?? '')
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
      if (variants.some((v) => nameNorm.includes(v))) termScore += 8
      if (categoryNorm && variants.some((v) => categoryNorm.includes(v))) termScore += 5
      if (variants.some((v) => descNorm.includes(v))) termScore += 2
      if (termScore > 0) {
        matchedTerms += 1
        score += termScore
      }
    }

    if (matchedTerms === 0) return 0
    // Reward tools matching all terms in a multi-word query.
    if (terms.length > 1 && matchedTerms === terms.length) {
      score += 10
    }
    return score
  }

  return {
    async list(options = {}) {
      const includeSchema = Boolean(options.includeSchema)
      const merged = new Map<string, DynamicToolDescriptor>()
      for (const tool of localTools) {
        merged.set(tool.name, toDescriptor(tool, includeSchema))
      }
      const mainTools = await listMainTools(includeSchema)
      for (const tool of mainTools) {
        if (!merged.has(tool.name)) {
          merged.set(tool.name, tool)
        }
      }
      const scored = [...merged.values()]
        .map((tool, index) => ({
          tool,
          index,
          score: scoreToolMatch(tool, options.prefix, options.query),
        }))
        .filter((entry) => entry.score > 0)
      if (options.query && normalizeSearchText(options.query)) {
        scored.sort((a, b) => b.score - a.score || a.index - b.index)
      }
      return scored.map((entry) => entry.tool)
    },

    async schema(name: string) {
      const local = localByName.get(name)
      if (local) return toDescriptor(local, true)
      return getMainToolSchema(name)
    },

    async invoke(name: string, args: Record<string, unknown>, signal?: AbortSignal) {
      const local = localByName.get(name)
      if (local) {
        const errors = validateDynamicToolArgs(local.schema, args)
        if (errors.length > 0) {
          return {
            ok: false,
            error: {
              code: 'validation',
              message: `Invalid arguments for "${name}": ${errors.join('; ')}`,
            },
            schema: local.schema,
          }
        }
        return local.execute(args, signal)
      }
      if (mainBridge) {
        if (excludeMainTools?.has(name)) {
          return {
            ok: false,
            error: {
              code: 'not_found',
              message: `Unknown tool: ${name}`,
            },
          }
        }
        let invokeArgs = args
        if (defaultInstanceId && args.instanceId === undefined) {
          const descriptor = await getMainToolSchema(name)
          if (schemaAcceptsInstanceId(descriptor?.inputSchema)) {
            invokeArgs = { ...args, instanceId: defaultInstanceId }
          }
        }
        return mainBridge.invokeDynamicTool(name, invokeArgs)
      }
      return {
        ok: false,
        error: {
          code: 'not_found',
          message: `Unknown tool: ${name}`,
        },
      }
    },
  }
}
