import { describe, expect, test, vi } from 'vitest'
import { agentCommands, type ControlDeps } from '../agentControl/registry'
import { TaskBook } from '../agentControl/tasks'
import {
  describeDynamicToolConfirmation,
  invokeTool,
  isMutatingDynamicTool,
  listTools,
  requiresDynamicToolConfirmation,
} from './dynamicTools'

function createFakeDeps(portOverrides: Record<string, unknown> = {}): ControlDeps {
  return {
    port: {
      listInstances: vi.fn(async () => []),
      getInstance: vi.fn(async () => undefined),
      createInstance: vi.fn(async () => ({ id: 'inst-1', name: 'Test', runtime: { minecraft: '1.21.1' } })),
      deleteInstance: vi.fn(async () => undefined),
      instanceRoot: vi.fn(() => undefined),
      ...portOverrides,
    } as unknown as ControlDeps['port'],
    changesRoot: '/tmp/xmcl-dynamic-tools-test-changes',
    tasks: new TaskBook(),
    signal: new AbortController().signal,
  }
}

describe('dynamicTools', () => {
  test('listTools returns all registry tools with mutating flags and optional JSON schema', () => {
    const compact = listTools()
    expect(compact.length).toBe(agentCommands.length)
    expect(compact.every((t) => typeof t.name === 'string' && typeof t.description === 'string' && typeof t.mutating === 'boolean')).toBe(true)
    expect(compact.every((t) => t.inputSchema === undefined)).toBe(true)

    const del = compact.find((t) => t.name === 'instances_delete')
    expect(del?.mutating).toBe(true)
    expect(isMutatingDynamicTool('instances_delete')).toBe(true)

    const list = compact.find((t) => t.name === 'instances_list')
    expect(list?.mutating).toBe(false)
    expect(isMutatingDynamicTool('instances_list')).toBe(false)

    const withSchema = listTools({ includeSchema: true })
    expect(withSchema.length).toBe(agentCommands.length)
    expect(withSchema.every((t) => t.inputSchema && typeof t.inputSchema === 'object')).toBe(true)
  })

  test('invokeTool with unknown tool returns not_found', async () => {
    const deps = createFakeDeps()
    const result = await invokeTool('non_existent_tool', {}, { deps })
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe('not_found')
    expect(result.error?.message).toContain('non_existent_tool')
  })

  test('invokeTool with invalid args returns validation error and exact JSON schema', async () => {
    const deps = createFakeDeps()
    const confirm = vi.fn()
    // instances_create requires `name` and `minecraft`
    const result = await invokeTool('instances_create', { wrongField: 123 }, { deps, confirm })
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe('validation')
    expect(result.schema).toBeDefined()
    expect(result.schema).toMatchObject({
      type: 'object',
      properties: expect.objectContaining({
        name: expect.any(Object),
        minecraft: expect.any(Object),
      }),
    })
    // Validation fails before confirmation is requested
    expect(confirm).not.toHaveBeenCalled()
  })

  test('invokeTool on mutating tool invokes confirm; decline blocks execution, accept executes tool', async () => {
    const deleteInstance = vi.fn(async () => undefined)
    const deps = createFakeDeps({ deleteInstance, instanceRoot: vi.fn(() => '/tmp/inst-1') })

    const declineConfirm = vi.fn(async () => 'decline' as const)
    const declined = await invokeTool(
      'instances_delete',
      { instanceId: 'inst-1' },
      { deps, confirm: declineConfirm },
    )
    expect(declineConfirm).toHaveBeenCalledTimes(1)
    expect(declineConfirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Delete instance',
      confirmLabel: 'Delete',
      risk: 'high',
      actionId: 'instances_delete',
      details: ['Instance: inst-1', 'Delete files on disk'],
    }))
    expect(declined).toEqual({
      ok: false,
      error: {
        code: 'denied',
        message: 'User declined action',
        retryable: false,
      },
    })
    expect(deleteInstance).not.toHaveBeenCalled()

    const acceptConfirm = vi.fn(async () => 'accept' as const)
    const accepted = await invokeTool(
      'instances_delete',
      { instanceId: 'inst-1' },
      { deps, confirm: acceptConfirm },
    )
    expect(acceptConfirm).toHaveBeenCalledTimes(1)
    expect(accepted.ok).toBe(true)
    expect(deleteInstance).toHaveBeenCalledTimes(1)
  })

  test('invokeTool on read-only tool executes without calling confirm', async () => {
    const listInstances = vi.fn(async () => [])
    const deps = createFakeDeps({ listInstances })
    const confirm = vi.fn(async () => 'accept' as const)

    const result = await invokeTool('instances_list', {}, { deps, confirm })
    expect(result.ok).toBe(true)
    expect(result.data).toEqual({ instances: [] })
    expect(confirm).not.toHaveBeenCalled()
    expect(listInstances).toHaveBeenCalledTimes(1)
  })

  test('install_stage is not mutating and does not trigger confirm; install_discard is high-risk mutating', async () => {
    expect(isMutatingDynamicTool('install_stage')).toBe(false)
    expect(isMutatingDynamicTool('install_discard')).toBe(true)

    const stageMarket = vi.fn(async () => ({
      staged: true,
      policy: 'required' as const,
      files: ['mods/sodium.jar'],
      plan: { target: { ref: 'modrinth:AANobbMI@v1' }, required: [], optional: [], incompatible: [], embedded: [] },
    }))
    const discardInstall = vi.fn(async () => ({ discarded: true }))
    const deps = createFakeDeps({
      stageMarket,
      discardInstall,
      instanceRoot: vi.fn(() => '/tmp/inst-1'),
    })
    const confirm = vi.fn(async () => 'accept' as const)

    const staged = await invokeTool(
      'install_stage',
      { instanceId: 'inst-1', ref: 'modrinth:AANobbMI@v1' },
      { deps, confirm },
    )
    expect(staged.ok).toBe(true)
    expect(confirm).not.toHaveBeenCalled()

    const discarded = await invokeTool(
      'install_discard',
      { instanceId: 'inst-1' },
      { deps, confirm },
    )
    expect(discarded.ok).toBe(true)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Discard instance manifest',
      confirmLabel: 'Discard',
      risk: 'high',
      actionId: 'install_discard',
      details: ['Instance: inst-1'],
    }))
  })

  test('describeDynamicToolConfirmation produces rich payloads for instances_edit and worlds_import', () => {
    const editPayload = describeDynamicToolConfirmation(
      'instances_edit',
      { instanceId: 'inst-1', name: 'Renamed', minecraft: '1.21.1', fabricLoader: 'latest', maxMemory: 4096 },
      'Edit instance',
    )
    expect(editPayload).toMatchObject({
      title: 'Edit instance',
      confirmLabel: 'Save',
      risk: 'medium',
      actionId: 'instances_edit',
      details: expect.arrayContaining([
        'Instance: inst-1',
        'Name: Renamed',
        'Minecraft: 1.21.1',
        'Fabric: latest',
        'Max memory (MiB): 4096',
      ]),
    })

    const importPayload = describeDynamicToolConfirmation(
      'worlds_import',
      { instanceId: 'inst-1', path: '/tmp/world.zip', name: 'MyWorld' },
      'Import world',
    )
    expect(importPayload).toMatchObject({
      title: 'Import world',
      confirmLabel: 'Import',
      risk: 'medium',
      actionId: 'worlds_import',
      details: ['Instance: inst-1', 'Path: /tmp/world.zip', 'Name: MyWorld'],
    })
  })

  test('Wave 2A mutating tools have expected risk levels and read-only tools do not require confirmation', () => {
    const readOnlyTools = [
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
      'version_open',
      'game_wait',
      'remote_test',
    ]
    for (const tool of readOnlyTools) {
      expect(isMutatingDynamicTool(tool), `${tool} should be read-only`).toBe(false)
    }

    const mutatingTools = [
      'version_delete',
      'world_link_server',
      'server_mods_deploy',
      'server_start',
      'server_stop',
      'remote_service',
    ]
    for (const tool of mutatingTools) {
      expect(isMutatingDynamicTool(tool), `${tool} should be mutating`).toBe(true)
    }

    expect(describeDynamicToolConfirmation('version_delete', { id: '1.21.1' }, 'Delete version')).toMatchObject({
      title: 'Delete local version',
      confirmLabel: 'Delete',
      risk: 'high',
      details: ['Version: 1.21.1'],
    })

    expect(
      describeDynamicToolConfirmation('world_link_server', { instanceId: 'inst-1', saveName: 'Survival' }, 'Link world'),
    ).toMatchObject({
      title: 'Link world to local server',
      confirmLabel: 'Link',
      risk: 'medium',
      details: ['Instance: inst-1', 'World: Survival'],
    })

    expect(
      describeDynamicToolConfirmation('server_mods_deploy', { instanceId: 'inst-1' }, 'Deploy mods'),
    ).toMatchObject({
      title: 'Deploy mods to local server',
      confirmLabel: 'Deploy',
      risk: 'medium',
      details: ['Instance: inst-1', 'Mods: all enabled server-compatible mods'],
    })

    expect(
      describeDynamicToolConfirmation('server_start', { instanceId: 'inst-1', nogui: true }, 'Start server'),
    ).toMatchObject({
      title: 'Start local server',
      confirmLabel: 'Start',
      risk: 'medium',
      details: ['Instance: inst-1', 'No GUI: yes'],
    })

    expect(
      describeDynamicToolConfirmation('server_stop', { instanceId: 'inst-1', force: true }, 'Stop server'),
    ).toMatchObject({
      title: 'Stop local server',
      confirmLabel: 'Stop',
      risk: 'high',
      details: ['Instance: inst-1', 'Force kill: yes'],
    })

    for (const action of ['install', 'start'] as const) {
      expect(
        describeDynamicToolConfirmation('remote_service', { instanceId: 'inst-1', action }, 'Remote service'),
      ).toMatchObject({
        risk: 'medium',
        actionId: 'remote_service',
      })
    }
    for (const action of ['uninstall', 'stop', 'restart'] as const) {
      expect(
        describeDynamicToolConfirmation('remote_service', { instanceId: 'inst-1', action }, 'Remote service'),
      ).toMatchObject({
        risk: 'high',
        actionId: 'remote_service',
      })
    }
  })

  test('Wave 2B: 4 mutating tools confirm as medium risk and 5 read-only tools do not confirm', () => {
    for (const readonlyTool of [
      'java_diagnose',
      'instance_diagnose',
      'mod_dependencies_check',
      'mod_unused_scan',
      'mod_update_check',
    ]) {
      expect(isMutatingDynamicTool(readonlyTool)).toBe(false)
    }

    for (const mutatingTool of [
      'java_install',
      'instance_repair',
      'mod_dependencies_install',
      'mod_update_stage',
    ]) {
      expect(isMutatingDynamicTool(mutatingTool)).toBe(true)
    }

    expect(
      describeDynamicToolConfirmation('java_install', { instanceId: 'inst-1', majorVersion: 21 }, 'Install Java'),
    ).toMatchObject({
      title: 'Install Java runtime',
      confirmLabel: 'Install',
      risk: 'medium',
      actionId: 'java_install',
      details: ['Instance: inst-1', 'Major version: 21'],
    })

    expect(
      describeDynamicToolConfirmation('instance_repair', { instanceId: 'inst-1' }, 'Repair instance'),
    ).toMatchObject({
      title: 'Repair instance',
      confirmLabel: 'Repair',
      risk: 'medium',
      actionId: 'instance_repair',
      details: ['Instance: inst-1'],
    })

    expect(
      describeDynamicToolConfirmation('mod_dependencies_install', { instanceId: 'inst-1' }, 'Stage deps'),
    ).toMatchObject({
      title: 'Stage missing mod dependencies',
      confirmLabel: 'Stage',
      risk: 'medium',
      actionId: 'mod_dependencies_install',
      details: ['Instance: inst-1'],
    })

    expect(
      describeDynamicToolConfirmation(
        'mod_update_stage',
        { instanceId: 'inst-1', policy: 'modrinth', skipVersion: true, releaseOnly: true },
        'Stage updates',
      ),
    ).toMatchObject({
      title: 'Stage mod updates',
      confirmLabel: 'Stage',
      risk: 'medium',
      actionId: 'mod_update_stage',
      details: [
        'Instance: inst-1',
        'Policy: modrinth',
        'Skip mismatched MC version: yes',
        'Release only: yes',
      ],
    })
  })

  test('Wave 3A argument-aware confirmation for fetch and vfs_rm', () => {
    expect(requiresDynamicToolConfirmation('fetch', { url: 'https://api.modrinth.com/v2/project/sodium' })).toBe(false)
    expect(requiresDynamicToolConfirmation('fetch', { url: 'https://api.modrinth.com/v2/project/sodium', method: 'GET' })).toBe(false)
    expect(requiresDynamicToolConfirmation('fetch', { url: 'https://api.curseforge.com/v1/mods/files', method: 'POST' })).toBe(true)
    expect(requiresDynamicToolConfirmation('fetch', { url: 'https://api.modrinth.com/v2/x', method: 'DELETE' })).toBe(true)

    expect(
      describeDynamicToolConfirmation('fetch', { url: 'https://api.curseforge.com/v1/mods/files', method: 'POST' }, 'Fetch'),
    ).toMatchObject({
      title: 'Send POST request',
      risk: 'medium',
      details: ['Method: POST', 'URL: https://api.curseforge.com/v1/mods/files'],
    })
    expect(
      describeDynamicToolConfirmation('fetch', { url: 'https://api.modrinth.com/v2/x', method: 'DELETE' }, 'Fetch'),
    ).toMatchObject({
      title: 'Send DELETE request',
      risk: 'high',
    })

    expect(requiresDynamicToolConfirmation('vfs_rm', { path: 'mods/sodium.jar' })).toBe(false)
    expect(requiresDynamicToolConfirmation('vfs_rm', { path: 'resourcepacks/pack.zip' })).toBe(false)
    expect(requiresDynamicToolConfirmation('vfs_rm', { path: 'shaderpacks/bsl.zip' })).toBe(false)
    expect(requiresDynamicToolConfirmation('vfs_rm', { path: 'saves/World1' })).toBe(true)
    expect(requiresDynamicToolConfirmation('vfs_rm', { path: 'config/sodium.json' })).toBe(true)

    expect(
      describeDynamicToolConfirmation('vfs_rm', { instanceId: 'inst-1', path: 'saves/World1' }, 'Remove file'),
    ).toMatchObject({
      title: 'Delete instance file',
      confirmLabel: 'Delete',
      risk: 'high',
      details: ['Instance: inst-1', 'Path: saves/World1'],
    })
  })

  test('dedicated_server_* tools are discoverable via listTools with proper confirmation and high-risk classification', () => {
    const tools = listTools()
    const byName = new Map(tools.map((t) => [t.name, t]))

    const readOnlyTools = [
      'dedicated_server_catalog',
      'dedicated_server_list',
      'dedicated_server_get',
      'dedicated_server_console_read',
      'dedicated_server_world_download',
    ]
    for (const name of readOnlyTools) {
      expect(byName.get(name), `${name} should be in listTools`).toBeDefined()
      expect(byName.get(name)?.mutating).toBe(false)
      expect(requiresDynamicToolConfirmation(name)).toBe(false)
    }

    const mediumMutatingTools = [
      'dedicated_server_update',
      'dedicated_server_deploy_instance',
      'dedicated_server_start',
      'dedicated_server_advance',
      'dedicated_server_console_command',
    ]
    for (const name of mediumMutatingTools) {
      expect(byName.get(name), `${name} should be in listTools`).toBeDefined()
      expect(byName.get(name)?.mutating).toBe(true)
      expect(requiresDynamicToolConfirmation(name)).toBe(true)
      expect(describeDynamicToolConfirmation(name, { serviceId: 'dsvc_1' }, 'desc').risk).toBe('medium')
    }

    expect(describeDynamicToolConfirmation('dedicated_server_stop', { serviceId: 'dsvc_1', generation: 3 }, 'desc').details)
      .toEqual(['Server: dsvc_1', 'Generation: 3'])
    const highRiskMutatingTools = [
      'dedicated_server_create',
      'dedicated_server_stop',
      'dedicated_server_world_reset',
      'dedicated_server_cancel',
    ]
    for (const name of highRiskMutatingTools) {
      expect(byName.get(name), `${name} should be in listTools`).toBeDefined()
      expect(byName.get(name)?.mutating).toBe(true)
      expect(requiresDynamicToolConfirmation(name)).toBe(true)
      expect(describeDynamicToolConfirmation(name, { serviceId: 'dsvc_1' }, 'desc').risk).toBe('high')
    }
  })

  test('local & remote server parity tools are discoverable and enforce confirmation rules', () => {
    const tools = listTools()
    const byName = new Map(tools.map((t) => [t.name, t]))

    for (const name of ['remote_status', 'remote_logs_read', 'remote_file_read']) {
      expect(byName.get(name), `${name} should be in listTools`).toBeDefined()
      expect(byName.get(name)?.mutating).toBe(false)
      expect(requiresDynamicToolConfirmation(name)).toBe(false)
    }

    for (const name of ['server_console_command', 'remote_console_command', 'remote_file_write', 'remote_deploy']) {
      expect(byName.get(name), `${name} should be in listTools`).toBeDefined()
      expect(byName.get(name)?.mutating).toBe(true)
      expect(requiresDynamicToolConfirmation(name, {})).toBe(true)
      const card = describeDynamicToolConfirmation(name, { instanceId: 'inst-1', command: 'list', file: 'server.properties' }, 'desc')
      expect(card.title.length).toBeGreaterThan(0)
      expect(card.confirmLabel?.length ?? 0).toBeGreaterThan(0)
    }

    // remote_deploy previewOnly: true is read-only and skips confirmation
    expect(requiresDynamicToolConfirmation('remote_deploy', { previewOnly: true })).toBe(false)
    expect(requiresDynamicToolConfirmation('remote_deploy', { previewOnly: false })).toBe(true)
  })
})
