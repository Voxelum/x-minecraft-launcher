import { describe, expect, test, vi } from 'vitest'
import {
  createLauncherDynamicTools,
  createUnifiedDynamicToolCatalog,
  LAUNCHER_EXCLUDED_MAIN_TOOLS,
  withModrinthSearchInstallRef,
  type AgentCommandOperations,
  type AgentStagedInstallHandlers,
} from './dynamicToolCatalog'
import { buildAgentSystemPrompt } from './prompt'

function createMockOps(): AgentCommandOperations {
  return {
    listDocuments: vi.fn(async () => [{ id: 'doc-1', description: 'Test doc' }]),
    searchDocuments: vi.fn(async (input) => ({ results: [input.query], limit: input.limit })),
    readDocument: vi.fn(async (id) => ({ id, content: 'Document body' })),
    getSystemInfo: vi.fn(async () => ({ platform: 'darwin' })),
    queryModrinth: vi.fn(async (input) => ({ modrinthQuery: input })),
    mutateModrinth: vi.fn(async (input) => ({ modrinthMutation: input })),
    getModrinthCategories: vi.fn(async (input) => ({ categories: input })),
    searchModrinth: vi.fn(async (input) => ({ hits: [input.query], type: input.type })),
    getModrinthVersions: vi.fn(async (input) => ({ versionsFor: input.project })),
    queryCurseforge: vi.fn(async (input) => ({ curseforgeQuery: input })),
    getCurseforgeCategories: vi.fn(async (input) => ({ cfCategories: input })),
    searchCurseforge: vi.fn(async (input) => ({ cfHits: [input.query] })),
    getCurseforgeFiles: vi.fn(async (input) => ({ cfFilesFor: input.project })),
    listLoaderMetadata: vi.fn(async (input) => ({ loader: input.loader })),
    listMinecraftMetadata: vi.fn(async (input) => ({ mcType: input.type })),
    listLocalVersions: vi.fn(async (input) => ({ localVersions: input })),
    getLocalVersion: vi.fn(async (input) => ({ localVersion: input.id })),
    refreshLocalVersions: vi.fn(async (input) => ({ refreshed: input })),
    deleteLocalVersion: vi.fn(async (input) => ({ deleted: input.id })),
    openLocalVersion: vi.fn(async (input) => ({ opened: input.id })),
    getInstanceRuntime: vi.fn(async () => ({ minecraft: '1.21.1' })),
    setInstanceRuntime: vi.fn(async (input) => ({ runtimeSet: input })),
    discardInstanceManifest: vi.fn(async () => ({ discarded: true })),
    getServerStatus: vi.fn(async () => ({ running: false })),
    installServer: vi.fn(async () => ({ serverInstalled: true })),
    deployServerMods: vi.fn(async (input) => ({ deployed: input })),
    startServer: vi.fn(async (input) => ({ started: input })),
    stopServer: vi.fn(async (input) => ({ stopped: input })),
    getRemoteServerStatus: vi.fn(async () => ({ remote: 'ok' })),
    testRemoteServerConnection: vi.fn(async () => ({ connected: true })),
    installRemoteServerService: vi.fn(async () => ({ service: 'installed' })),
    uninstallRemoteServerService: vi.fn(async () => ({ service: 'uninstalled' })),
    startRemoteServer: vi.fn(async () => ({ service: 'started' })),
    stopRemoteServer: vi.fn(async () => ({ service: 'stopped' })),
    restartRemoteServer: vi.fn(async () => ({ service: 'restarted' })),
    selectAccount: vi.fn(async (input) => ({ selectedAccount: input.ref })),
    diagnoseJava: vi.fn(async () => ({ javaOk: true })),
    listJava: vi.fn(async (input) => ({ javaRefresh: input.refresh })),
    selectJava: vi.fn(async (input) => ({ selectedJava: input.path })),
    installJava: vi.fn(async () => ({ javaInstalled: true })),
    checkModDependencies: vi.fn(async () => ({ missing: [] })),
    installModDependencies: vi.fn(async () => ({ installedDeps: true })),
    scanUnusedMods: vi.fn(async () => ({ unused: [] })),
    checkModUpdates: vi.fn(async (input) => ({ updates: input })),
    stageModUpdates: vi.fn(async () => ({ stagedUpdates: true })),
    importWorld: vi.fn(async (input) => ({ importedWorld: input })),
    exportWorld: vi.fn(async (input) => ({ exportedWorld: input })),
    cloneWorld: vi.fn(async (input) => ({ clonedWorld: input })),
    linkWorldAsServer: vi.fn(async (input) => ({ linkedWorld: input.world })),
    diagnoseInstance: vi.fn(async () => ({ problems: [] })),
    repairInstance: vi.fn(async () => ({ repaired: true })),
    duplicateInstance: vi.fn(async (input) => ({ duplicated: input.source })),
    listVfs: vi.fn(async (path) => ({ path })),
    readVfs: vi.fn(async (input) => ({ read: input.path })),
    removeVfs: vi.fn(async (paths) => ({ removed: paths })),
    grepConfig: vi.fn(async (input) => ({ grep: input })),
    moveResource: vi.fn(async (input) => ({ moved: input })),
    wait: vi.fn(async (input) => ({ waited: input })),
    navigateUi: vi.fn(async (input) => ({ navigated: input.path })),
  }
}

function createMockStagedInstall(): AgentStagedInstallHandlers {
  return {
    installMod: vi.fn(async (input) => ({ staged: 'mod', ref: input.ref })),
    installResourcePack: vi.fn(async (input) => ({ staged: 'resourcepack', ref: input.ref })),
    installShaderPack: vi.fn(async (input) => ({ staged: 'shaderpack', ref: input.ref })),
    installSave: vi.fn(async (input) => ({ staged: 'save', ref: input.ref })),
  }
}

describe('dynamicToolCatalog', () => {
  test('lists, filters by prefix/query, includes schemas on demand, and merges main-process tools without duplicates', async () => {
    const ops = createMockOps()
    const staged = createMockStagedInstall()
    const localTools = createLauncherDynamicTools(ops, staged)
    const mainBridge = {
      listDynamicTools: vi.fn(async ({ includeSchema } = {}) => [
        {
          name: 'modrinth_search',
          description: 'main-process duplicate that should be deduplicated',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'mods_diagnose',
          description: 'Diagnose mod conflicts in main process',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
      ]),
      invokeDynamicTool: vi.fn(async (name, args) => ({ fromMain: true, name, args })),
    }
    const catalog = createUnifiedDynamicToolCatalog(localTools, mainBridge)

    const allCompact = await catalog.list()
    expect(allCompact.some((t) => t.name === 'modrinth_search')).toBe(true)
    expect(allCompact.some((t) => t.name === 'mods_diagnose')).toBe(true)
    expect(allCompact.filter((t) => t.name === 'modrinth_search')).toHaveLength(1)
    expect(allCompact.find((t) => t.name === 'modrinth_search')?.inputSchema).toBeUndefined()

    const modrinthWithSchema = await catalog.list({ prefix: 'modrinth_', includeSchema: true })
    expect(modrinthWithSchema.length).toBeGreaterThan(10)
    expect(modrinthWithSchema.every((t) => t.name.startsWith('modrinth_'))).toBe(true)
    expect(modrinthWithSchema[0].inputSchema).toBeDefined()

    const queried = await catalog.list({ query: 'workflow document' })
    expect(queried.map((t) => t.name)).toContain('document_search')
  })

  test('inspects exact schema and returns schema on validation error', async () => {
    const catalog = createUnifiedDynamicToolCatalog(
      createLauncherDynamicTools(createMockOps(), createMockStagedInstall()),
    )

    const docReadSchema = await catalog.schema('document_read')
    expect(docReadSchema?.name).toBe('document_read')
    expect(docReadSchema?.inputSchema).toMatchObject({
      type: 'object',
      required: ['id'],
    })

    const invalid = (await catalog.invoke('document_read', {})) as Record<string, unknown>
    expect(invalid.ok).toBe(false)
    expect(invalid.error).toMatchObject({
      code: 'validation',
      message: expect.stringContaining('Missing required field "id"'),
    })
    expect(invalid.schema).toBeDefined()

    const invalidEnum = (await catalog.invoke('remote_service', { action: 'explode' })) as Record<
      string,
      unknown
    >
    expect(invalidEnum.ok).toBe(false)
    expect(invalidEnum.error).toMatchObject({ code: 'validation' })
    expect(invalidEnum.schema).toBeDefined()
  })

  test('dispatches representative tools across all categories and main-process fallback', async () => {
    const ops = createMockOps()
    const staged = createMockStagedInstall()
    const mainBridge = {
      listDynamicTools: vi.fn(async () => [
        { name: 'mods_diagnose', description: 'Main process mod diagnosis' },
      ]),
      invokeDynamicTool: vi.fn(async (name, args) => ({ fromMain: true, name, args })),
    }
    const catalog = createUnifiedDynamicToolCatalog(
      createLauncherDynamicTools(ops, staged),
      mainBridge,
    )

    await expect(catalog.invoke('document_search', { query: 'shader', limit: 5 })).resolves.toEqual({
      results: ['shader'],
      limit: 5,
    })
    await expect(catalog.invoke('modrinth_search', { query: 'sodium', type: 'mod' })).resolves.toEqual({
      hits: ['sodium'],
      type: 'mod',
    })
    await expect(catalog.invoke('curseforge_project', { ids: [12345] })).resolves.toEqual({
      curseforgeQuery: { kind: 'projects', ids: [12345] },
    })
    await expect(
      catalog.invoke('instance_runtime_set', { minecraft: '1.21.1', loader: 'fabric' }),
    ).resolves.toEqual({
      runtimeSet: {
        minecraft: '1.21.1',
        loader: 'fabric',
        loaderVersion: undefined,
        noLoader: false,
      },
    })
    await expect(catalog.invoke('java_list', { refresh: true })).resolves.toEqual({
      javaRefresh: true,
    })
    await expect(
      catalog.invoke('mod_install', { ref: 'modrinth:AANobbMI@ver1' }),
    ).resolves.toEqual({
      staged: 'mod',
      ref: 'modrinth:AANobbMI@ver1',
    })
    await expect(
      catalog.invoke('world_export', { world: 'MyWorld', destination: '/tmp/w.zip', zip: true }),
    ).resolves.toEqual({
      exportedWorld: { world: 'MyWorld', destination: '/tmp/w.zip', zip: true },
    })
    await expect(catalog.invoke('server_start', { nogui: false })).resolves.toEqual({
      started: { nogui: false },
    })
    await expect(catalog.invoke('remote_service', { action: 'restart' })).resolves.toEqual({
      service: 'restarted',
    })
    await expect(catalog.invoke('user_select', { ref: 'player1' })).resolves.toEqual({
      selectedAccount: 'player1',
    })
    await expect(catalog.invoke('ui_navigate', { path: '/mods' })).resolves.toEqual({
      navigated: '/mods',
    })
    await expect(
      catalog.invoke('mods_diagnose', { instanceId: 'inst-1' }),
    ).resolves.toEqual({
      fromMain: true,
      name: 'mods_diagnose',
      args: { instanceId: 'inst-1' },
    })
  })

  test('deduplicates canonical main-process tools, filters shadowed VFS and CSS tools, and defaults instanceId', async () => {
    const ops = createMockOps()
    const staged = createMockStagedInstall()
    const localTools = createLauncherDynamicTools(ops, staged)
    const mainBridge = {
      listDynamicTools: vi.fn(async ({ includeSchema } = {}) => [
        {
          name: 'instances_list',
          description: 'List instances',
          ...(includeSchema ? { inputSchema: { type: 'object', properties: {} } } : {}),
        },
        {
          name: 'install_status',
          description: 'Inspect staged manifest',
          ...(includeSchema
            ? {
                inputSchema: {
                  type: 'object',
                  properties: { instanceId: { type: 'string' } },
                  required: ['instanceId'],
                },
              }
            : {}),
        },
        {
          name: 'accounts_list',
          description: 'List accounts',
          ...(includeSchema ? { inputSchema: { type: 'object', properties: {} } } : {}),
        },
        {
          name: 'launch',
          description: 'Launch game',
          ...(includeSchema
            ? {
                inputSchema: {
                  type: 'object',
                  properties: { instanceId: { type: 'string' } },
                  required: ['instanceId'],
                },
              }
            : {}),
        },
        {
          name: 'process_stop',
          description: 'Stop game process',
          ...(includeSchema ? { inputSchema: { type: 'object', properties: { pid: { type: 'number' } } } } : {}),
        },
        {
          name: 'vfs_list',
          description: 'Shadowed top-level VFS list',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'vfs_read',
          description: 'Shadowed top-level VFS read',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'vfs_write',
          description: 'Shadowed top-level VFS write',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'vfs_delete',
          description: 'Shadowed top-level VFS delete',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'vfs_rollback',
          description: 'Rollback VFS change',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'vfs_grep',
          description: 'Main-process vfs_grep duplicate',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'custom_css_get',
          description: 'CSS agent only',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'custom_css_set',
          description: 'CSS agent only',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
      ]),
      invokeDynamicTool: vi.fn(async (name, args) => ({ fromMain: true, name, args })),
    }

    const catalog = createUnifiedDynamicToolCatalog(localTools, mainBridge, {
      excludeMainTools: LAUNCHER_EXCLUDED_MAIN_TOOLS,
      defaultInstanceId: '/instances/selected',
    })

    const listed = await catalog.list()
    const names = listed.map((t) => t.name)

    // Canonical main-process tools exist; removed local duplicates do NOT
    expect(names).toContain('instances_list')
    expect(names).toContain('install_status')
    expect(names).toContain('accounts_list')
    expect(names).toContain('launch')
    expect(names).toContain('process_stop')
    for (const removed of [
      'instance_list',
      'instance_create',
      'instance_delete',
      'instance_import',
      'instance_manifest_status',
      'instance_manifest_apply',
      'instance_install',
      'user_list',
      'game_launch',
      'game_kill',
    ]) {
      expect(names).not.toContain(removed)
    }

    // Shadowed VFS tools and CSS-only tools are excluded, while vfs_rollback and vfs_grep remain once
    for (const excluded of [
      'vfs_list',
      'vfs_read',
      'vfs_write',
      'vfs_delete',
      'custom_css_get',
      'custom_css_set',
    ]) {
      expect(names).not.toContain(excluded)
      await expect(catalog.schema(excluded)).resolves.toBeUndefined()
      await expect(catalog.invoke(excluded, {})).resolves.toMatchObject({
        ok: false,
        error: { code: 'not_found' },
      })
    }
    expect(names).toContain('vfs_rollback')
    expect(names.filter((n) => n === 'vfs_grep')).toHaveLength(1)

    // Canonical main-process invocations delegate cleanly and default instanceId when accepted
    await expect(catalog.invoke('instances_list', {})).resolves.toEqual({
      fromMain: true,
      name: 'instances_list',
      args: {},
    })
    await expect(catalog.invoke('install_status', {})).resolves.toEqual({
      fromMain: true,
      name: 'install_status',
      args: { instanceId: '/instances/selected' },
    })
    await expect(catalog.invoke('accounts_list', {})).resolves.toEqual({
      fromMain: true,
      name: 'accounts_list',
      args: {},
    })
    await expect(catalog.invoke('launch', {})).resolves.toEqual({
      fromMain: true,
      name: 'launch',
      args: { instanceId: '/instances/selected' },
    })
    await expect(catalog.invoke('process_stop', { pid: 42 })).resolves.toEqual({
      fromMain: true,
      name: 'process_stop',
      args: { pid: 42 },
    })
  })

  test('withModrinthSearchInstallRef attaches installRef when latest_version is present', () => {
    expect(
      withModrinthSearchInstallRef({ project_id: 'AANobbMI', latest_version: 'v123' }),
    ).toEqual({
      project_id: 'AANobbMI',
      latest_version: 'v123',
      installRef: 'modrinth:AANobbMI@v123',
    })
    expect(withModrinthSearchInstallRef({ project_id: 'AANobbMI' })).toEqual({
      project_id: 'AANobbMI',
    })
  })

  test('buildAgentSystemPrompt guides invoke_tool and built-in documents', () => {
    const prompt = buildAgentSystemPrompt({
      role: 'launcher-main',
      locale: 'English',
      tools: [{ name: 'vfs_read' }, { name: 'invoke_tool' }],
      readonly: false,
      documents: [{ id: 'mod-install', description: 'How to install mods' }],
    })
    expect(prompt).toContain('The `invoke_tool` tool discovers and executes typed XMCL launcher tools')
    expect(prompt).toContain('### Built-in documents')
    expect(prompt).toContain('- ID: mod-install')
    expect(prompt).toContain('document_search')
    expect(prompt).toContain('document_read')
    expect(prompt).toContain('install_status')
    expect(prompt).toContain('install_apply')
    expect(prompt).not.toContain('instance_manifest_status')
    expect(prompt).not.toContain('vfs_shell')
  })
})
