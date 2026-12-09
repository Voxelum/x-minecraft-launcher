import { describe, expect, test, vi } from 'vitest'
import {
  createLauncherDynamicTools,
  createUnifiedDynamicToolCatalog,
  LAUNCHER_EXCLUDED_MAIN_TOOLS,
  withModrinthSearchInstallRef,
  type AgentCommandOperations,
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
    listLocalVersions: vi.fn(async (input) => ({ localVersions: input })),
    getLocalVersion: vi.fn(async (input) => ({ localVersion: input.id })),
    getServerStatus: vi.fn(async () => ({ running: false })),
    getRemoteServerStatus: vi.fn(async () => ({ remote: 'ok' })),
    selectAccount: vi.fn(async (input) => ({ selectedAccount: input.ref })),
    listJava: vi.fn(async (input) => ({ javaRefresh: input.refresh })),
    listVfs: vi.fn(async (path) => ({ path })),
    readVfs: vi.fn(async (input) => ({ read: input.path })),
    removeVfs: vi.fn(async (paths) => ({ removed: paths })),
    grepConfig: vi.fn(async (input) => ({ grep: input })),
    navigateUi: vi.fn(async (input) => ({ navigated: input.path })),
  }
}

describe('dynamicToolCatalog', () => {
  test('exposes exactly the 10 renderer-side local tools and none of the 9 Wave 2B main-process tools', async () => {
    const ops = createMockOps()
    const localTools = createLauncherDynamicTools(ops)
    const localNames = localTools.map((tool) => tool.name)

    expect(localTools).toHaveLength(10)
    expect(localNames).toEqual([
      'vfs_rm',
      'modrinth_me',
      'modrinth_follow',
      'modrinth_unfollow',
      'modrinth_collection_create',
      'modrinth_collection_add',
      'modrinth_collection_remove',
      'modrinth_collection_delete',
      'user_select',
      'ui_navigate',
    ])

    const wave2BTools = [
      'java_diagnose',
      'java_install',
      'instance_diagnose',
      'instance_repair',
      'mod_dependencies_check',
      'mod_dependencies_install',
      'mod_unused_scan',
      'mod_update_check',
      'mod_update_stage',
    ] as const

    for (const toolName of wave2BTools) {
      expect(localNames).not.toContain(toolName)
      expect(LAUNCHER_EXCLUDED_MAIN_TOOLS.has(toolName)).toBe(false)
    }

    const mainBridge = {
      listDynamicTools: vi.fn(async ({ includeSchema } = {}) =>
        wave2BTools.map((name) => ({
          name,
          description: `Main-process ${name}`,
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

    const listedNames = (await catalog.list()).map((tool) => tool.name)
    for (const toolName of wave2BTools) {
      expect(listedNames).toContain(toolName)
      await expect(catalog.invoke(toolName, {})).resolves.toEqual({
        fromMain: true,
        name: toolName,
        args: { instanceId: '/instances/selected' },
      })
    }
  })

  test('lists, filters by prefix/query, includes schemas on demand, and merges main-process tools without duplicates', async () => {
    const ops = createMockOps()
    const localTools = createLauncherDynamicTools(ops)
    const mainBridge = {
      listDynamicTools: vi.fn(async ({ includeSchema } = {}) => [
        {
          name: 'modrinth_me',
          description: 'main-process duplicate that should be deduplicated',
          ...(includeSchema ? { inputSchema: { type: 'object' } } : {}),
        },
        {
          name: 'modrinth_search',
          description: 'Search Modrinth projects in main process',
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
    expect(allCompact.some((t) => t.name === 'modrinth_me')).toBe(true)
    expect(allCompact.some((t) => t.name === 'modrinth_search')).toBe(true)
    expect(allCompact.some((t) => t.name === 'mods_diagnose')).toBe(true)
    expect(allCompact.filter((t) => t.name === 'modrinth_me')).toHaveLength(1)
    expect(allCompact.find((t) => t.name === 'modrinth_me')?.inputSchema).toBeUndefined()

    const modrinthWithSchema = await catalog.list({ prefix: 'modrinth_', includeSchema: true })
    expect(modrinthWithSchema.length).toBeGreaterThanOrEqual(8)
    expect(modrinthWithSchema.every((t) => t.name.startsWith('modrinth_'))).toBe(true)
    expect(modrinthWithSchema[0].inputSchema).toBeDefined()

    const queried = await catalog.list({ query: 'stage removals' })
    expect(queried.map((t) => t.name)).toContain('vfs_rm')
  })

  test('inspects exact schema and returns schema on validation error', async () => {
    const catalog = createUnifiedDynamicToolCatalog(createLauncherDynamicTools(createMockOps()))

    const userSelectSchema = await catalog.schema('user_select')
    expect(userSelectSchema?.name).toBe('user_select')
    expect(userSelectSchema?.inputSchema).toMatchObject({
      type: 'object',
      required: ['ref'],
    })

    const invalid = (await catalog.invoke('user_select', {})) as Record<string, unknown>
    expect(invalid.ok).toBe(false)
    expect(invalid.error).toMatchObject({
      code: 'validation',
      message: expect.stringContaining('Missing required field "ref"'),
    })
    expect(invalid.schema).toBeDefined()

    const invalidPaths = (await catalog.invoke('vfs_rm', { paths: [] })) as Record<
      string,
      unknown
    >
    expect(invalidPaths.ok).toBe(false)
    expect(invalidPaths.error).toMatchObject({ code: 'validation' })
    expect(invalidPaths.schema).toBeDefined()
  })

  test('dispatches representative local tools and main-process fallback', async () => {
    const ops = createMockOps()
    const mainBridge = {
      listDynamicTools: vi.fn(async () => [
        { name: 'mods_diagnose', description: 'Main process mod diagnosis' },
        { name: 'install_stage', description: 'Main process staged install' },
      ]),
      invokeDynamicTool: vi.fn(async (name, args) => ({ fromMain: true, name, args })),
    }
    const catalog = createUnifiedDynamicToolCatalog(
      createLauncherDynamicTools(ops),
      mainBridge,
    )

    await expect(catalog.invoke('vfs_rm', { paths: ['mods/sodium.jar'] })).resolves.toEqual({
      removed: ['mods/sodium.jar'],
    })
    await expect(catalog.invoke('modrinth_me', {})).resolves.toEqual({
      modrinthQuery: { kind: 'authenticated-user' },
    })
    await expect(catalog.invoke('modrinth_follow', { project: 'AANobbMI' })).resolves.toEqual({
      modrinthMutation: { kind: 'follow', project: 'AANobbMI' },
    })
    await expect(catalog.invoke('user_select', { ref: 'player1' })).resolves.toEqual({
      selectedAccount: 'player1',
    })
    await expect(catalog.invoke('ui_navigate', { path: '/mods' })).resolves.toEqual({
      navigated: '/mods',
    })
    await expect(
      catalog.invoke('install_stage', { ref: 'modrinth:AANobbMI@ver1', kind: 'mod' }),
    ).resolves.toEqual({
      fromMain: true,
      name: 'install_stage',
      args: { ref: 'modrinth:AANobbMI@ver1', kind: 'mod' },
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
    const localTools = createLauncherDynamicTools(ops)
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
    const mainBridge = {
      listDynamicTools: vi.fn(async () => [
        { name: 'java_install', description: 'Install a compatible Java runtime' },
        { name: 'mod_update_check', description: 'Check for available mod updates' },
      ]),
      invokeDynamicTool: vi.fn(async () => ({})),
    }
    const catalog = createUnifiedDynamicToolCatalog(createLauncherDynamicTools(ops), mainBridge)

    // Multi-word query that previously returned empty with literal substring match
    const javaInstall = await catalog.list({ query: 'install java' })
    expect(javaInstall.length).toBeGreaterThan(0)
    expect(javaInstall[0].name).toBe('java_install')

    // Plural query matching singular tool names
    const modUpdates = await catalog.list({ query: 'check mod updates' })
    expect(modUpdates.length).toBeGreaterThan(0)
    expect(modUpdates[0].name).toBe('mod_update_check')

    // Multi-word Modrinth query
    const modrinthCollection = await catalog.list({ query: 'modrinth collection create' })
    expect(modrinthCollection.length).toBeGreaterThan(0)
    expect(modrinthCollection[0].name).toBe('modrinth_collection_create')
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
    expect(prompt).toContain('install_stage')
    expect(prompt).toContain('install_apply')
    expect(prompt).toContain('install_discard')
    expect(prompt).toContain('task_status')
    expect(prompt).toContain('crash-reports')
    expect(prompt).toContain('kubejs/*')
    expect(prompt).toContain('defaultconfigs/*')
    expect(prompt).toContain('scripts/*')
    expect(prompt).toContain('datapacks/*')
    expect(prompt).not.toContain('mod_install')
    expect(prompt).not.toContain('resourcepack_install')
    expect(prompt).not.toContain('shaderpack_install')
    expect(prompt).not.toContain('save_install')
    expect(prompt).not.toContain('vfs_rollback')
    expect(prompt).not.toContain('instance_manifest_status')
    expect(prompt).not.toContain('vfs_shell')
  })

  test('Wave 1 + Wave 2A + Wave 2B consolidated tools are no longer local and main-process canonical tools are exposed with default instanceId', async () => {
    const ops = createMockOps()
    const localTools = createLauncherDynamicTools(ops)
    const localNames = new Set(localTools.map((t) => t.name))

    // Local tool count is down to the remaining 10 renderer-only tools
    expect(localTools).toHaveLength(10)

    // All Wave 1 + Wave 2A removed local duplicates must not be registered locally
    for (const removed of [
      // Wave 1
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
      // Wave 2A (24 migrated + 5 consolidated)
      'modrinth_tags',
      'modrinth_categories',
      'modrinth_project',
      'modrinth_version',
      'modrinth_hash',
      'modrinth_user',
      'modrinth_team',
      'curseforge_categories',
      'curseforge_project',
      'curseforge_file',
      'curseforge_files_by_id',
      'curseforge_description',
      'curseforge_changelog',
      'curseforge_fingerprints',
      'version_refresh',
      'version_delete',
      'version_open',
      'world_link_server',
      'game_wait',
      'server_mods_deploy',
      'server_start',
      'server_stop',
      'remote_test',
      'remote_service',
      'mod_install',
      'resourcepack_install',
      'shaderpack_install',
      'save_install',
      'server_install',
    ]) {
      expect(localNames.has(removed)).toBe(false)
    }

    // Their canonical main-process replacements must NOT be excluded
    const canonicalMainTools = [
      'instances_edit',
      'instances_duplicate',
      'install_stage',
      'install_discard',
      'runtime_install',
      'resource_toggle',
      'version_metadata',
      'worlds_import',
      'worlds_export',
      'worlds_clone',
      'modrinth_search',
      'modrinth_versions',
      'modrinth_tags',
      'modrinth_categories',
      'modrinth_project',
      'modrinth_version',
      'modrinth_hash',
      'modrinth_user',
      'modrinth_team',
      'curseforge_search',
      'curseforge_files',
      'curseforge_categories',
      'curseforge_project',
      'curseforge_file',
      'curseforge_files_by_id',
      'curseforge_description',
      'curseforge_changelog',
      'curseforge_fingerprints',
      'version_refresh',
      'version_delete',
      'version_open',
      'world_link_server',
      'game_wait',
      'server_mods_deploy',
      'server_start',
      'server_stop',
      'remote_test',
      'remote_service',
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
