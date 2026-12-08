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
    queryCurseforge: vi.fn(async (input) => ({ curseforgeQuery: input })),
    getCurseforgeCategories: vi.fn(async (input) => ({ cfCategories: input })),
    listLocalVersions: vi.fn(async (input) => ({ localVersions: input })),
    getLocalVersion: vi.fn(async (input) => ({ localVersion: input.id })),
    refreshLocalVersions: vi.fn(async (input) => ({ refreshed: input })),
    deleteLocalVersion: vi.fn(async (input) => ({ deleted: input.id })),
    openLocalVersion: vi.fn(async (input) => ({ opened: input.id })),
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
    installJava: vi.fn(async () => ({ javaInstalled: true })),
    checkModDependencies: vi.fn(async () => ({ missing: [] })),
    installModDependencies: vi.fn(async () => ({ installedDeps: true })),
    scanUnusedMods: vi.fn(async () => ({ unused: [] })),
    checkModUpdates: vi.fn(async (input) => ({ updates: input })),
    stageModUpdates: vi.fn(async () => ({ stagedUpdates: true })),
    linkWorldAsServer: vi.fn(async (input) => ({ linkedWorld: input.world })),
    diagnoseInstance: vi.fn(async () => ({ problems: [] })),
    repairInstance: vi.fn(async () => ({ repaired: true })),
    listVfs: vi.fn(async (path) => ({ path })),
    readVfs: vi.fn(async (input) => ({ read: input.path })),
    removeVfs: vi.fn(async (paths) => ({ removed: paths })),
    grepConfig: vi.fn(async (input) => ({ grep: input })),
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

    const queried = await catalog.list({ query: 'stage removals' })
    expect(queried.map((t) => t.name)).toContain('vfs_rm')
  })

  test('inspects exact schema and returns schema on validation error', async () => {
    const catalog = createUnifiedDynamicToolCatalog(
      createLauncherDynamicTools(createMockOps(), createMockStagedInstall()),
    )

    const modInstallSchema = await catalog.schema('mod_install')
    expect(modInstallSchema?.name).toBe('mod_install')
    expect(modInstallSchema?.inputSchema).toMatchObject({
      type: 'object',
      required: ['ref'],
    })

    const invalid = (await catalog.invoke('mod_install', {})) as Record<string, unknown>
    expect(invalid.ok).toBe(false)
    expect(invalid.error).toMatchObject({
      code: 'validation',
      message: expect.stringContaining('Missing required field "ref"'),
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

    await expect(catalog.invoke('vfs_rm', { paths: ['mods/sodium.jar'] })).resolves.toEqual({
      removed: ['mods/sodium.jar'],
    })
    await expect(catalog.invoke('modrinth_tags', { tag: 'loaders' })).resolves.toEqual({
      modrinthQuery: { kind: 'tags', tag: 'loaders' },
    })
    await expect(catalog.invoke('curseforge_project', { ids: [12345] })).resolves.toEqual({
      curseforgeQuery: { kind: 'projects', ids: [12345] },
    })
    await expect(catalog.invoke('java_diagnose', {})).resolves.toEqual({
      javaOk: true,
    })
    await expect(
      catalog.invoke('mod_install', { ref: 'modrinth:AANobbMI@ver1' }),
    ).resolves.toEqual({
      staged: 'mod',
      ref: 'modrinth:AANobbMI@ver1',
    })
    await expect(
      catalog.invoke('world_link_server', { world: 'MyWorld' }),
    ).resolves.toEqual({
      linkedWorld: 'MyWorld',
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
          name: 'java_list',
          description: 'Main-process java_list duplicate',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'resourcepacks_list',
          description: 'Main-process resourcepacks_list duplicate',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'shaderpacks_list',
          description: 'Main-process shaderpacks_list duplicate',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'saves_list',
          description: 'Main-process saves_list duplicate',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'logs_read',
          description: 'Main-process logs_read duplicate',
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

    // Canonical side-effect main-process tools exist; read-only v:* duplicates are excluded
    expect(names).toContain('launch')
    expect(names).toContain('process_stop')
    for (const removed of [
      'document_list',
      'document_search',
      'document_read',
      'system_info',
      'vfs_grep',
      'java_list',
      'version_list',
      'version_info',
      'server_status',
      'remote_status',
      'instances_list',
      'install_status',
      'accounts_list',
      'processes_list',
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
      'resource_copy',
    ]) {
      expect(names).not.toContain(removed)
    }

    // Shadowed VFS tools, v:* read-only duplicates, orphaned/duplicate main tools, and CSS-only tools are excluded; vfs_rm remains
    for (const excluded of [
      'vfs_list',
      'vfs_read',
      'vfs_write',
      'vfs_delete',
      'vfs_grep',
      'vfs_rollback',
      'install_stage',
      'resourcepacks_list',
      'shaderpacks_list',
      'saves_list',
      'logs_read',
      'instances_list',
      'install_status',
      'accounts_list',
      'processes_list',
      'java_list',
      'system_info',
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
    expect(names).toContain('vfs_rm')

    // Canonical main-process invocations delegate cleanly and default instanceId when accepted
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

  test('tokenized multi-word and plural-tolerant search ranks relevant tools first', async () => {
    const ops = createMockOps()
    const staged = createMockStagedInstall()
    const catalog = createUnifiedDynamicToolCatalog(
      createLauncherDynamicTools(ops, staged),
    )

    // Multi-word query that previously returned empty with literal substring match
    const installMod = await catalog.list({ query: 'install mod' })
    expect(installMod.length).toBeGreaterThan(0)
    expect(installMod[0].name).toBe('mod_install')

    // Plural query matching singular tool names
    const shaderPacks = await catalog.list({ query: 'install shaderpacks' })
    expect(shaderPacks.length).toBeGreaterThan(0)
    expect(shaderPacks[0].name).toBe('shaderpack_install')

    // Multi-word marketplace query
    const modrinthProject = await catalog.list({ query: 'modrinth project' })
    expect(modrinthProject.length).toBeGreaterThan(0)
    expect(modrinthProject[0].name).toBe('modrinth_project')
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

  test('buildAgentSystemPrompt guides Shadow-style 4-tool, v:* virtual resources, and built-in skills', () => {
    const prompt = buildAgentSystemPrompt({
      role: 'launcher-main',
      locale: 'English',
      tools: [
        { name: 'read' },
        { name: 'write' },
        { name: 'search' },
        { name: 'invoke_tool' },
      ],
      readonly: false,
      documents: [{ id: 'mod-install', description: 'How to install mods' }],
    })
    expect(prompt).toContain('### Core Tools')
    expect(prompt).toContain('### Virtual Resources (`v:*`)')
    expect(prompt).toContain('### Skills (`v:skills/`)')
    expect(prompt).toContain('<skill id="mod-install">How to install mods</skill>')
    expect(prompt).toContain('v:tools/')
    expect(prompt).toContain('v:manifest')
    expect(prompt).toContain('install_apply')
    expect(prompt).toContain('task_status')
    expect(prompt).toContain('crash-reports')
    expect(prompt).toContain('kubejs/*')
    expect(prompt).toContain('defaultconfigs/*')
    expect(prompt).toContain('scripts/*')
    expect(prompt).toContain('datapacks/*')
    expect(prompt).not.toContain('vfs_rollback')
    expect(prompt).not.toContain('instance_manifest_status')
    expect(prompt).not.toContain('vfs_shell')
  })

  test('Wave 1 consolidated tools are no longer local and main-process canonical tools are exposed with default instanceId', async () => {
    const ops = createMockOps()
    const staged = createMockStagedInstall()
    const localTools = createLauncherDynamicTools(ops, staged)
    const localNames = new Set(localTools.map((t) => t.name))

    // All 15 removed local duplicates must not be registered locally
    for (const removed of [
      'modrinth_search',
      'modrinth_versions',
      'curseforge_search',
      'curseforge_files',
      'version_metadata_minecraft',
      'version_metadata_loader',
      'instance_duplicate',
      'instance_runtime_show',
      'instance_runtime_set',
      'instance_manifest_discard',
      'java_select',
      'resource_move',
      'world_import',
      'world_export',
      'world_clone',
    ]) {
      expect(localNames.has(removed)).toBe(false)
    }

    // Their canonical main-process replacements must NOT be excluded
    const canonicalMainTools = [
      'instances_edit',
      'instances_duplicate',
      'install_discard',
      'resource_toggle',
      'version_metadata',
      'worlds_import',
      'worlds_export',
      'worlds_clone',
      'modrinth_search',
      'modrinth_versions',
      'curseforge_search',
      'curseforge_files',
    ]
    for (const name of canonicalMainTools) {
      expect(LAUNCHER_EXCLUDED_MAIN_TOOLS.has(name)).toBe(false)
    }

    // Read-only VFS / v:* duplicates remain excluded
    for (const excluded of ['versions_list', 'launches_list', 'launch_evidence_read']) {
      expect(LAUNCHER_EXCLUDED_MAIN_TOOLS.has(excluded)).toBe(true)
    }

    // Main-process canonical tools receive auto-injected defaultInstanceId when schema accepts instanceId
    const mainBridge = {
      listDynamicTools: vi.fn(async ({ includeSchema } = {}) =>
        canonicalMainTools.map((name) => ({
          name,
          description: `Main ${name}`,
          ...(includeSchema
            ? {
                inputSchema: {
                  type: 'object',
                  properties: { instanceId: { type: 'string' } },
                },
              }
            : {}),
        })),
      ),
      invokeDynamicTool: vi.fn(async (name, args) => ({ fromMain: true, name, args })),
    }
    const catalog = createUnifiedDynamicToolCatalog(localTools, mainBridge, {
      excludeMainTools: LAUNCHER_EXCLUDED_MAIN_TOOLS,
      defaultInstanceId: '/instances/selected',
    })

    const listedNames = (await catalog.list()).map((t) => t.name)
    for (const name of canonicalMainTools) {
      expect(listedNames).toContain(name)
      await expect(catalog.invoke(name, {})).resolves.toEqual({
        fromMain: true,
        name,
        args: { instanceId: '/instances/selected' },
      })
    }
  })
})
