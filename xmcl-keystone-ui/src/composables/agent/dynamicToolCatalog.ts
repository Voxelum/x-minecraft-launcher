import { Type, type TSchema } from '@earendil-works/pi-ai'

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
  searchModrinth(
    input: {
      query: string
      type: AgentProjectType
      gameVersion?: string
      loader?: string
      all: boolean
      categories: string[]
      license?: string
      environment?: 'client' | 'server'
      index?: string
      limit: number
      page: number
    },
    signal?: AbortSignal,
  ): Promise<unknown>
  getModrinthVersions(
    input: {
      project: string
      gameVersion?: string
      loader?: string
      all: boolean
      featured?: boolean
      limit: number
      page: number
    },
    signal?: AbortSignal,
  ): Promise<unknown>
  queryCurseforge(input: AgentCurseforgeQuery, signal?: AbortSignal): Promise<unknown>
  getCurseforgeCategories(input: { classId?: number }, signal?: AbortSignal): Promise<unknown>
  searchCurseforge(
    input: {
      query: string
      gameVersion?: string
      classId?: number
      category?: number
      slug?: string
      loaders: string[]
      all: boolean
      gameVersionType?: number
      sort?: number
      order?: 'asc' | 'desc'
      limit: number
      page: number
    },
    signal?: AbortSignal,
  ): Promise<unknown>
  getCurseforgeFiles(
    input: {
      project: number
      gameVersion?: string
      loader?: string
      all: boolean
      gameVersionType?: number
      limit: number
      page: number
    },
    signal?: AbortSignal,
  ): Promise<unknown>
  listLoaderMetadata(
    input: { loader: AgentLoader; minecraft?: string; limit: number; refresh: boolean },
    signal?: AbortSignal,
  ): Promise<unknown>
  listMinecraftMetadata(
    input: { type?: AgentMinecraftVersionType; limit: number; refresh: boolean },
    signal?: AbortSignal,
  ): Promise<unknown>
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
  getInstanceRuntime(signal?: AbortSignal): Promise<unknown>
  setInstanceRuntime(
    input: { minecraft?: string; loader?: AgentLoader; loaderVersion?: string; noLoader: boolean },
    signal?: AbortSignal,
  ): Promise<unknown>
  installInstance(signal?: AbortSignal): Promise<unknown>
  getInstanceManifest(signal?: AbortSignal): Promise<unknown>
  applyInstanceManifest(signal?: AbortSignal): Promise<unknown>
  discardInstanceManifest(signal?: AbortSignal): Promise<unknown>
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
  listAccounts(signal?: AbortSignal): Promise<unknown>
  selectAccount(input: { ref: string }, signal?: AbortSignal): Promise<unknown>
  diagnoseJava(signal?: AbortSignal): Promise<unknown>
  listJava(input: { refresh: boolean }, signal?: AbortSignal): Promise<unknown>
  selectJava(input: { path?: string }, signal?: AbortSignal): Promise<unknown>
  installJava(signal?: AbortSignal): Promise<unknown>
  checkModDependencies(signal?: AbortSignal): Promise<unknown>
  installModDependencies(signal?: AbortSignal): Promise<unknown>
  scanUnusedMods(signal?: AbortSignal): Promise<unknown>
  checkModUpdates(
    input: { policy?: string; skipVersion?: boolean },
    signal?: AbortSignal,
  ): Promise<unknown>
  stageModUpdates(signal?: AbortSignal): Promise<unknown>
  importWorld(input: { path: string; name?: string }, signal?: AbortSignal): Promise<unknown>
  exportWorld(
    input: { world: string; destination: string; zip: boolean },
    signal?: AbortSignal,
  ): Promise<unknown>
  cloneWorld(
    input: { world: string; name?: string; destination?: string },
    signal?: AbortSignal,
  ): Promise<unknown>
  linkWorldAsServer(input: { world: string }, signal?: AbortSignal): Promise<unknown>
  listInstances(signal?: AbortSignal): Promise<unknown>
  createInstance(
    input: { name: string; description?: string; runtime?: Record<string, string> },
    signal?: AbortSignal,
  ): Promise<unknown>
  diagnoseInstance(signal?: AbortSignal): Promise<unknown>
  repairInstance(signal?: AbortSignal): Promise<unknown>
  duplicateInstance(input: { source?: string }, signal?: AbortSignal): Promise<unknown>
  deleteInstance(
    input: { target?: string; deleteData: boolean },
    signal?: AbortSignal,
  ): Promise<unknown>
  importModpack(input: { path: string }, signal?: AbortSignal): Promise<unknown>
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
  moveResource(
    input: { source: string; destination: string },
    signal?: AbortSignal,
  ): Promise<unknown>
  launchGame(signal?: AbortSignal): Promise<unknown>
  wait(
    input: { timeoutSeconds?: number; gameProcess?: number },
    signal?: AbortSignal,
  ): Promise<unknown>
  stopGame(input: { force: boolean }, signal?: AbortSignal): Promise<unknown>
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

const LoaderSchema = Type.Union([
  Type.Literal('forge'),
  Type.Literal('neoforge'),
  Type.Literal('fabric'),
  Type.Literal('quilt'),
])

const ProjectTypeSchema = Type.Union([
  Type.Literal('mod'),
  Type.Literal('resourcepack'),
  Type.Literal('shader'),
  Type.Literal('modpack'),
  Type.Literal('datapack'),
])

const MinecraftVersionTypeSchema = Type.Union([
  Type.Literal('release'),
  Type.Literal('snapshot'),
  Type.Literal('old_beta'),
  Type.Literal('old_alpha'),
])

const EmptyObjectSchema = Type.Object({})

const MarketInstallRefSchema = Type.Object({
  ref: Type.String({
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
    // --- Documents ---
    {
      name: 'document_list',
      category: 'documents',
      readonly: true,
      description: 'List all available built-in XMCL workflow documents.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.listDocuments(signal),
    },
    {
      name: 'document_search',
      category: 'documents',
      readonly: true,
      description: 'Search built-in XMCL workflow documents by keywords.',
      schema: Type.Object({
        query: Type.String({ minLength: 1, description: 'Search keywords.' }),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, description: 'Max results (default 10).' })),
      }),
      execute: (args, signal) =>
        ops.searchDocuments(
          { query: String(args.query), limit: typeof args.limit === 'number' ? args.limit : 10 },
          signal,
        ),
    },
    {
      name: 'document_read',
      category: 'documents',
      readonly: true,
      description: 'Read a built-in XMCL workflow document by its ID.',
      schema: Type.Object({
        id: Type.String({ minLength: 1, description: 'Document ID.' }),
      }),
      execute: (args, signal) => ops.readDocument(String(args.id), signal),
    },

    // --- System / VFS extras ---
    {
      name: 'system_info',
      category: 'system',
      readonly: true,
      description: 'Inspect host system and launcher environment information.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.getSystemInfo(signal),
    },
    {
      name: 'vfs_grep',
      category: 'vfs',
      readonly: true,
      description:
        'Search text in virtual instance files (configs, logs, or returned artifacts/... paths).',
      schema: Type.Object({
        pattern: Type.String({ minLength: 1, description: 'Search pattern.' }),
        path: Type.Optional(Type.String({ description: 'Relative virtual path to search.' })),
        ignoreCase: Type.Optional(Type.Boolean({ description: 'Case-insensitive match (default false).' })),
        offset: Type.Optional(Type.Integer({ minimum: 0 })),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 500 })),
      }),
      execute: (args, signal) =>
        ops.grepConfig(
          {
            pattern: String(args.pattern),
            path: typeof args.path === 'string' ? args.path : undefined,
            ignoreCase: Boolean(args.ignoreCase),
            offset: typeof args.offset === 'number' ? args.offset : undefined,
            limit: typeof args.limit === 'number' ? args.limit : undefined,
          },
          signal,
        ),
    },

    // --- Modrinth ---
    {
      name: 'modrinth_search',
      category: 'modrinth',
      readonly: true,
      description: 'Search Modrinth projects (mods, resourcepacks, shaders, modpacks, datapacks).',
      schema: Type.Object({
        query: Type.Optional(Type.String({ description: 'Search query string.' })),
        type: Type.Optional(ProjectTypeSchema),
        gameVersion: Type.Optional(Type.String({ description: 'Filter by Minecraft version.' })),
        loader: Type.Optional(Type.String({ description: 'Filter by mod loader.' })),
        all: Type.Optional(
          Type.Boolean({ description: 'Disable automatic instance gameVersion/loader filtering.' }),
        ),
        categories: Type.Optional(Type.Array(Type.String())),
        license: Type.Optional(Type.String()),
        environment: Type.Optional(Type.Union([Type.Literal('client'), Type.Literal('server')])),
        index: Type.Optional(
          Type.Union([
            Type.Literal('relevance'),
            Type.Literal('downloads'),
            Type.Literal('follows'),
            Type.Literal('newest'),
            Type.Literal('updated'),
          ]),
        ),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
        page: Type.Optional(Type.Integer({ minimum: 1 })),
      }),
      execute: (args, signal) =>
        ops.searchModrinth(
          {
            query: typeof args.query === 'string' ? args.query : '',
            type: (args.type as AgentProjectType | undefined) ?? 'mod',
            gameVersion: typeof args.gameVersion === 'string' ? args.gameVersion : undefined,
            loader: typeof args.loader === 'string' ? args.loader : undefined,
            all: Boolean(args.all),
            categories: Array.isArray(args.categories) ? args.categories.map(String) : [],
            license: typeof args.license === 'string' ? args.license : undefined,
            environment: args.environment as 'client' | 'server' | undefined,
            index: typeof args.index === 'string' ? args.index : undefined,
            limit: typeof args.limit === 'number' ? args.limit : 10,
            page: typeof args.page === 'number' ? args.page : 1,
          },
          signal,
        ),
    },
    {
      name: 'modrinth_tags',
      category: 'modrinth',
      readonly: true,
      description: 'List Modrinth tags (loaders, game-versions, or licenses).',
      schema: Type.Object({
        tag: Type.Union([
          Type.Literal('loaders'),
          Type.Literal('game-versions'),
          Type.Literal('licenses'),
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
      schema: Type.Object({
        type: Type.Optional(ProjectTypeSchema),
      }),
      execute: (args, signal) =>
        ops.getModrinthCategories({ type: args.type as AgentProjectType | undefined }, signal),
    },
    {
      name: 'modrinth_project',
      category: 'modrinth',
      readonly: true,
      description: 'Fetch one or more Modrinth projects by ID or slug.',
      schema: Type.Object({
        ids: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryModrinth({ kind: 'projects', ids: (args.ids as string[]).map(String) }, signal),
    },
    {
      name: 'modrinth_versions',
      category: 'modrinth',
      readonly: true,
      description: 'List versions of a Modrinth project.',
      schema: Type.Object({
        project: Type.String({ minLength: 1, description: 'Modrinth project ID or slug.' }),
        gameVersion: Type.Optional(Type.String()),
        loader: Type.Optional(Type.String()),
        all: Type.Optional(Type.Boolean()),
        featured: Type.Optional(Type.Boolean()),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
        page: Type.Optional(Type.Integer({ minimum: 1 })),
      }),
      execute: (args, signal) =>
        ops.getModrinthVersions(
          {
            project: String(args.project),
            gameVersion: typeof args.gameVersion === 'string' ? args.gameVersion : undefined,
            loader: typeof args.loader === 'string' ? args.loader : undefined,
            all: Boolean(args.all),
            featured: typeof args.featured === 'boolean' ? args.featured : undefined,
            limit: typeof args.limit === 'number' ? args.limit : 10,
            page: typeof args.page === 'number' ? args.page : 1,
          },
          signal,
        ),
    },
    {
      name: 'modrinth_version',
      category: 'modrinth',
      readonly: true,
      description: 'Fetch one or more Modrinth versions by version ID.',
      schema: Type.Object({
        ids: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryModrinth({ kind: 'versions', ids: (args.ids as string[]).map(String) }, signal),
    },
    {
      name: 'modrinth_hash',
      category: 'modrinth',
      readonly: true,
      description: 'Resolve Modrinth versions from file hashes (sha1 or sha512).',
      schema: Type.Object({
        hashes: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
        algorithm: Type.Optional(Type.Union([Type.Literal('sha1'), Type.Literal('sha512')])),
        latest: Type.Optional(Type.Boolean()),
        loaders: Type.Optional(Type.Array(Type.String())),
        gameVersions: Type.Optional(Type.Array(Type.String())),
        multiple: Type.Optional(Type.Boolean()),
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
      schema: Type.Object({
        id: Type.String({ minLength: 1 }),
        related: Type.Optional(
          Type.Union([
            Type.Literal('projects'),
            Type.Literal('followed'),
            Type.Literal('collections'),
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
      schema: Type.Object({
        project: Type.String({ minLength: 1 }),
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
      schema: Type.Object({ project: Type.String({ minLength: 1 }) }),
      execute: (args, signal) =>
        ops.mutateModrinth({ kind: 'follow', project: String(args.project) }, signal),
    },
    {
      name: 'modrinth_unfollow',
      category: 'modrinth',
      description: 'Unfollow a Modrinth project.',
      schema: Type.Object({ project: Type.String({ minLength: 1 }) }),
      execute: (args, signal) =>
        ops.mutateModrinth({ kind: 'unfollow', project: String(args.project) }, signal),
    },
    {
      name: 'modrinth_collection_create',
      category: 'modrinth',
      description: 'Create a new Modrinth collection.',
      schema: Type.Object({
        name: Type.String({ minLength: 1 }),
        description: Type.Optional(Type.String()),
        projects: Type.Optional(Type.Array(Type.String())),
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
      schema: Type.Object({
        collection: Type.String({ minLength: 1 }),
        project: Type.String({ minLength: 1 }),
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
      schema: Type.Object({
        collection: Type.String({ minLength: 1 }),
        project: Type.String({ minLength: 1 }),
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
      schema: Type.Object({
        collection: Type.String({ minLength: 1 }),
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
      schema: Type.Object({
        classId: Type.Optional(Type.Integer({ minimum: 1 })),
      }),
      execute: (args, signal) =>
        ops.getCurseforgeCategories(
          { classId: typeof args.classId === 'number' ? args.classId : undefined },
          signal,
        ),
    },
    {
      name: 'curseforge_search',
      category: 'curseforge',
      readonly: true,
      description: 'Search CurseForge projects.',
      schema: Type.Object({
        query: Type.Optional(Type.String()),
        gameVersion: Type.Optional(Type.String()),
        classId: Type.Optional(Type.Integer({ minimum: 1 })),
        category: Type.Optional(Type.Integer({ minimum: 1 })),
        slug: Type.Optional(Type.String()),
        loaders: Type.Optional(Type.Array(Type.String())),
        all: Type.Optional(Type.Boolean()),
        gameVersionType: Type.Optional(Type.Integer({ minimum: 1 })),
        sort: Type.Optional(Type.Integer({ minimum: 1 })),
        order: Type.Optional(Type.Union([Type.Literal('asc'), Type.Literal('desc')])),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
        page: Type.Optional(Type.Integer({ minimum: 1 })),
      }),
      execute: (args, signal) =>
        ops.searchCurseforge(
          {
            query: typeof args.query === 'string' ? args.query : '',
            gameVersion: typeof args.gameVersion === 'string' ? args.gameVersion : undefined,
            classId: typeof args.classId === 'number' ? args.classId : undefined,
            category: typeof args.category === 'number' ? args.category : undefined,
            slug: typeof args.slug === 'string' ? args.slug : undefined,
            loaders: Array.isArray(args.loaders) ? args.loaders.map(String) : [],
            all: Boolean(args.all),
            gameVersionType:
              typeof args.gameVersionType === 'number' ? args.gameVersionType : undefined,
            sort: typeof args.sort === 'number' ? args.sort : undefined,
            order: args.order as 'asc' | 'desc' | undefined,
            limit: typeof args.limit === 'number' ? args.limit : 10,
            page: typeof args.page === 'number' ? args.page : 1,
          },
          signal,
        ),
    },
    {
      name: 'curseforge_project',
      category: 'curseforge',
      readonly: true,
      description: 'Fetch one or more CurseForge projects by numeric ID.',
      schema: Type.Object({
        ids: Type.Array(Type.Integer({ minimum: 1 }), { minItems: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryCurseforge({ kind: 'projects', ids: args.ids as number[] }, signal),
    },
    {
      name: 'curseforge_files',
      category: 'curseforge',
      readonly: true,
      description: 'List files for a CurseForge project.',
      schema: Type.Object({
        project: Type.Integer({ minimum: 1 }),
        gameVersion: Type.Optional(Type.String()),
        loader: Type.Optional(Type.String()),
        all: Type.Optional(Type.Boolean()),
        gameVersionType: Type.Optional(Type.Integer({ minimum: 1 })),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
        page: Type.Optional(Type.Integer({ minimum: 1 })),
      }),
      execute: (args, signal) =>
        ops.getCurseforgeFiles(
          {
            project: Number(args.project),
            gameVersion: typeof args.gameVersion === 'string' ? args.gameVersion : undefined,
            loader: typeof args.loader === 'string' ? args.loader : undefined,
            all: Boolean(args.all),
            gameVersionType:
              typeof args.gameVersionType === 'number' ? args.gameVersionType : undefined,
            limit: typeof args.limit === 'number' ? args.limit : 10,
            page: typeof args.page === 'number' ? args.page : 1,
          },
          signal,
        ),
    },
    {
      name: 'curseforge_file',
      category: 'curseforge',
      readonly: true,
      description: 'Fetch a specific CurseForge file by project ID and file ID.',
      schema: Type.Object({
        project: Type.Integer({ minimum: 1 }),
        file: Type.Integer({ minimum: 1 }),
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
      schema: Type.Object({
        ids: Type.Array(Type.Integer({ minimum: 1 }), { minItems: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryCurseforge({ kind: 'files', ids: args.ids as number[] }, signal),
    },
    {
      name: 'curseforge_description',
      category: 'curseforge',
      readonly: true,
      description: 'Fetch the HTML/text description of a CurseForge project.',
      schema: Type.Object({
        project: Type.Integer({ minimum: 1 }),
      }),
      execute: (args, signal) =>
        ops.queryCurseforge({ kind: 'description', project: Number(args.project) }, signal),
    },
    {
      name: 'curseforge_changelog',
      category: 'curseforge',
      readonly: true,
      description: 'Fetch the changelog of a CurseForge project file.',
      schema: Type.Object({
        project: Type.Integer({ minimum: 1 }),
        file: Type.Integer({ minimum: 1 }),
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
      schema: Type.Object({
        fingerprints: Type.Array(Type.Integer({ minimum: 0 }), { minItems: 1 }),
        fuzzy: Type.Optional(Type.Boolean()),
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
      name: 'version_metadata_minecraft',
      category: 'version',
      readonly: true,
      description: 'List available Minecraft version metadata.',
      schema: Type.Object({
        type: Type.Optional(MinecraftVersionTypeSchema),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
        refresh: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) =>
        ops.listMinecraftMetadata(
          {
            type: args.type as AgentMinecraftVersionType | undefined,
            limit: typeof args.limit === 'number' ? args.limit : 20,
            refresh: Boolean(args.refresh),
          },
          signal,
        ),
    },
    {
      name: 'version_metadata_loader',
      category: 'version',
      readonly: true,
      description: 'List available mod loader versions (forge, neoforge, fabric, quilt).',
      schema: Type.Object({
        loader: LoaderSchema,
        minecraft: Type.Optional(Type.String()),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
        refresh: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) =>
        ops.listLoaderMetadata(
          {
            loader: args.loader as AgentLoader,
            minecraft: typeof args.minecraft === 'string' ? args.minecraft : undefined,
            limit: typeof args.limit === 'number' ? args.limit : 20,
            refresh: Boolean(args.refresh),
          },
          signal,
        ),
    },
    {
      name: 'version_list',
      category: 'version',
      readonly: true,
      description: 'List locally installed Minecraft client or server versions.',
      schema: Type.Object({
        server: Type.Optional(Type.Boolean()),
        refresh: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) =>
        ops.listLocalVersions({ server: Boolean(args.server), refresh: Boolean(args.refresh) }, signal),
    },
    {
      name: 'version_info',
      category: 'version',
      readonly: true,
      description: 'Inspect details of a locally installed version by ID.',
      schema: Type.Object({
        id: Type.String({ minLength: 1 }),
        server: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) =>
        ops.getLocalVersion({ id: String(args.id), server: Boolean(args.server) }, signal),
    },
    {
      name: 'version_refresh',
      category: 'version',
      description: 'Refresh locally installed versions metadata.',
      schema: Type.Object({
        id: Type.Optional(Type.String()),
        server: Type.Optional(Type.Boolean()),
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
      schema: Type.Object({
        id: Type.String({ minLength: 1 }),
      }),
      execute: (args, signal) => ops.deleteLocalVersion({ id: String(args.id) }, signal),
    },
    {
      name: 'version_open',
      category: 'version',
      description: 'Open the directory of a locally installed Minecraft version.',
      schema: Type.Object({
        id: Type.Optional(Type.String()),
      }),
      execute: (args, signal) =>
        ops.openLocalVersion({ id: typeof args.id === 'string' ? args.id : undefined }, signal),
    },

    // --- Instance ---
    {
      name: 'instance_list',
      category: 'instance',
      readonly: true,
      description: 'List all Minecraft instances in XMCL.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.listInstances(signal),
    },
    {
      name: 'instance_create',
      category: 'instance',
      description: 'Create a new Minecraft instance.',
      schema: Type.Object({
        name: Type.String({ minLength: 1 }),
        description: Type.Optional(Type.String()),
        runtime: Type.Optional(Type.Record(Type.String(), Type.String())),
      }),
      execute: (args, signal) =>
        ops.createInstance(
          {
            name: String(args.name),
            description: typeof args.description === 'string' ? args.description : undefined,
            runtime: isRecord(args.runtime)
              ? Object.fromEntries(
                  Object.entries(args.runtime).map(([k, v]) => [k, String(v)]),
                )
              : undefined,
          },
          signal,
        ),
    },
    {
      name: 'instance_duplicate',
      category: 'instance',
      description: 'Duplicate the selected instance or a specified source instance.',
      schema: Type.Object({
        source: Type.Optional(Type.String()),
      }),
      execute: (args, signal) =>
        ops.duplicateInstance(
          { source: typeof args.source === 'string' ? args.source : undefined },
          signal,
        ),
    },
    {
      name: 'instance_delete',
      category: 'instance',
      description: 'Delete an instance (requires confirmation).',
      schema: Type.Object({
        target: Type.Optional(Type.String()),
        deleteData: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) =>
        ops.deleteInstance(
          {
            target: typeof args.target === 'string' ? args.target : undefined,
            deleteData: Boolean(args.deleteData),
          },
          signal,
        ),
    },
    {
      name: 'instance_import',
      category: 'instance',
      description: 'Import a modpack archive into XMCL.',
      schema: Type.Object({
        path: Type.String({ minLength: 1 }),
      }),
      execute: (args, signal) => ops.importModpack({ path: String(args.path) }, signal),
    },
    {
      name: 'instance_runtime_show',
      category: 'instance',
      readonly: true,
      description: 'Show the selected instance runtime versions (Minecraft + loader).',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.getInstanceRuntime(signal),
    },
    {
      name: 'instance_runtime_set',
      category: 'instance',
      description: 'Update the selected instance Minecraft and/or mod loader runtime versions.',
      schema: Type.Object({
        minecraft: Type.Optional(Type.String()),
        loader: Type.Optional(LoaderSchema),
        loaderVersion: Type.Optional(Type.String()),
        noLoader: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) =>
        ops.setInstanceRuntime(
          {
            minecraft: typeof args.minecraft === 'string' ? args.minecraft : undefined,
            loader: args.loader as AgentLoader | undefined,
            loaderVersion: typeof args.loaderVersion === 'string' ? args.loaderVersion : undefined,
            noLoader: Boolean(args.noLoader),
          },
          signal,
        ),
    },
    {
      name: 'instance_diagnose',
      category: 'instance',
      readonly: true,
      description: 'Diagnose issues with the selected instance (files, libraries, assets, Java).',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.diagnoseInstance(signal),
    },
    {
      name: 'instance_install',
      category: 'instance',
      description: 'Install/download the selected instance runtime (requires confirmation).',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.installInstance(signal),
    },
    {
      name: 'instance_repair',
      category: 'instance',
      description: 'Repair missing or corrupted files in the selected instance (requires confirmation).',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.repairInstance(signal),
    },
    {
      name: 'instance_manifest_status',
      category: 'instance',
      readonly: true,
      description: 'Inspect pending staged resource additions and removals in the instance manifest.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.getInstanceManifest(signal),
    },
    {
      name: 'instance_manifest_apply',
      category: 'instance',
      description: 'Apply all pending staged resource changes in the instance manifest (requires confirmation).',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.applyInstanceManifest(signal),
    },
    {
      name: 'instance_manifest_discard',
      category: 'instance',
      description: 'Discard all pending staged resource changes in the instance manifest.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.discardInstanceManifest(signal),
    },

    // --- Java ---
    {
      name: 'java_list',
      category: 'java',
      readonly: true,
      description: 'List detected local Java runtimes.',
      schema: Type.Object({
        refresh: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) => ops.listJava({ refresh: Boolean(args.refresh) }, signal),
    },
    {
      name: 'java_diagnose',
      category: 'java',
      readonly: true,
      description: 'Diagnose Java compatibility for the selected instance.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.diagnoseJava(signal),
    },
    {
      name: 'java_select',
      category: 'java',
      description: 'Select a Java runtime path for the selected instance (omit path for auto).',
      schema: Type.Object({
        path: Type.Optional(Type.String()),
      }),
      execute: (args, signal) =>
        ops.selectJava({ path: typeof args.path === 'string' ? args.path : undefined }, signal),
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
      schema: Type.Object({
        policy: Type.Optional(Type.String()),
        skipVersion: Type.Optional(Type.Boolean()),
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
    {
      name: 'resource_move',
      category: 'resource',
      description: 'Move or rename a resource file within the selected instance.',
      schema: Type.Object({
        source: Type.String({ minLength: 1 }),
        destination: Type.String({ minLength: 1 }),
      }),
      execute: (args, signal) =>
        ops.moveResource(
          { source: String(args.source), destination: String(args.destination) },
          signal,
        ),
    },
    {
      name: 'resource_copy',
      category: 'resource',
      description: 'Copy a resource file within the selected instance.',
      schema: Type.Object({
        source: Type.String({ minLength: 1 }),
        destination: Type.String({ minLength: 1 }),
      }),
      execute: (args, signal) =>
        ops.moveResource(
          { source: String(args.source), destination: String(args.destination) },
          signal,
        ),
    },

    // --- Worlds ---
    {
      name: 'world_import',
      category: 'world',
      description: 'Import a Minecraft world into the selected instance.',
      schema: Type.Object({
        path: Type.String({ minLength: 1 }),
        name: Type.Optional(Type.String()),
      }),
      execute: (args, signal) =>
        ops.importWorld(
          {
            path: String(args.path),
            name: typeof args.name === 'string' ? args.name : undefined,
          },
          signal,
        ),
    },
    {
      name: 'world_export',
      category: 'world',
      description: 'Export a world from the selected instance.',
      schema: Type.Object({
        world: Type.String({ minLength: 1 }),
        destination: Type.String({ minLength: 1 }),
        zip: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) =>
        ops.exportWorld(
          {
            world: String(args.world),
            destination: String(args.destination),
            zip: Boolean(args.zip),
          },
          signal,
        ),
    },
    {
      name: 'world_clone',
      category: 'world',
      description: 'Clone a world in the selected instance.',
      schema: Type.Object({
        world: Type.String({ minLength: 1 }),
        name: Type.Optional(Type.String()),
        destination: Type.Optional(Type.String()),
      }),
      execute: (args, signal) =>
        ops.cloneWorld(
          {
            world: String(args.world),
            name: typeof args.name === 'string' ? args.name : undefined,
            destination: typeof args.destination === 'string' ? args.destination : undefined,
          },
          signal,
        ),
    },
    {
      name: 'world_link_server',
      category: 'world',
      description: 'Link a singleplayer world as the local dedicated server world.',
      schema: Type.Object({
        world: Type.String({ minLength: 1 }),
      }),
      execute: (args, signal) => ops.linkWorldAsServer({ world: String(args.world) }, signal),
    },

    // --- Local & Remote Server ---
    {
      name: 'server_status',
      category: 'server',
      readonly: true,
      description: 'Get the status of the selected instance local dedicated server.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.getServerStatus(signal),
    },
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
      schema: Type.Object({
        nogui: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) =>
        ops.startServer({ nogui: args.nogui !== false }, signal),
    },
    {
      name: 'server_stop',
      category: 'server',
      description: 'Stop the local dedicated server for the selected instance.',
      schema: Type.Object({
        force: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) => ops.stopServer({ force: Boolean(args.force) }, signal),
    },
    {
      name: 'server_mods_deploy',
      category: 'server',
      description: 'Deploy mods from the selected instance to the local dedicated server.',
      schema: Type.Object({
        compatible: Type.Optional(Type.Boolean()),
        paths: Type.Optional(Type.Array(Type.String())),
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
      name: 'remote_status',
      category: 'remote',
      readonly: true,
      description: 'Get the status of the configured remote dedicated server.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.getRemoteServerStatus(signal),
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
      schema: Type.Object({
        action: Type.Union([
          Type.Literal('install'),
          Type.Literal('uninstall'),
          Type.Literal('start'),
          Type.Literal('stop'),
          Type.Literal('restart'),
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
      name: 'game_launch',
      category: 'game',
      description: 'Launch Minecraft for the selected instance (requires confirmation).',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.launchGame(signal),
    },
    {
      name: 'game_kill',
      category: 'game',
      description: 'Stop/kill the running Minecraft game process for the selected instance.',
      schema: Type.Object({
        force: Type.Optional(Type.Boolean()),
      }),
      execute: (args, signal) => ops.stopGame({ force: Boolean(args.force) }, signal),
    },
    {
      name: 'game_wait',
      category: 'game',
      readonly: true,
      description: 'Wait for a running Minecraft process or a timeout in seconds.',
      schema: Type.Object({
        timeoutSeconds: Type.Optional(Type.Number({ minimum: 0 })),
        gameProcess: Type.Optional(Type.Integer({ minimum: 1 })),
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
      name: 'user_list',
      category: 'user',
      readonly: true,
      description: 'List configured Minecraft user accounts.',
      schema: EmptyObjectSchema,
      execute: (_args, signal) => ops.listAccounts(signal),
    },
    {
      name: 'user_select',
      category: 'user',
      description: 'Select a Minecraft user account by ID or username.',
      schema: Type.Object({
        ref: Type.String({ minLength: 1 }),
      }),
      execute: (args, signal) => ops.selectAccount({ ref: String(args.ref) }, signal),
    },
    {
      name: 'ui_navigate',
      category: 'ui',
      description: 'Navigate the XMCL launcher UI to a route path.',
      schema: Type.Object({
        path: Type.String({ minLength: 1 }),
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

export function createUnifiedDynamicToolCatalog(
  localTools: readonly LocalDynamicTool[],
  mainBridge?: MainDynamicToolBridge,
): UnifiedDynamicToolCatalog {
  const localByName = new Map<string, LocalDynamicTool>()
  for (const tool of localTools) {
    if (localByName.has(tool.name)) {
      throw new Error(`Duplicate local dynamic tool name: ${tool.name}`)
    }
    localByName.set(tool.name, tool)
  }

  async function listMainTools(includeSchema: boolean): Promise<DynamicToolDescriptor[]> {
    if (!mainBridge) return []
    try {
      const tools = await mainBridge.listDynamicTools({ includeSchema })
      return Array.isArray(tools) ? tools : []
    } catch {
      return []
    }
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

  function matchesFilter(tool: DynamicToolDescriptor, prefix?: string, query?: string) {
    if (prefix && !tool.name.startsWith(prefix)) return false
    if (query) {
      const needle = query.toLowerCase()
      const haystack = `${tool.name} ${tool.description} ${tool.category ?? ''}`.toLowerCase()
      if (!haystack.includes(needle)) return false
    }
    return true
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
      return [...merged.values()].filter((tool) =>
        matchesFilter(tool, options.prefix, options.query),
      )
    },

    async schema(name: string) {
      const local = localByName.get(name)
      if (local) return toDescriptor(local, true)
      const mainTools = await listMainTools(true)
      return mainTools.find((tool) => tool.name === name)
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
        return mainBridge.invokeDynamicTool(name, args)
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
