import { AgentSkillStore } from '@xmcl/runtime/agent/skills'
import { join } from 'path'
import { describe, expect, test } from 'vitest'
import { resolveAgentSkillDirectory } from './pluginAgentSkills'

describe('main-process Agent skills', () => {
  const store = new AgentSkillStore(join(__dirname, 'agent-skills'))

  test('indexes and reads the shader-pack workflow', async () => {
    const results = await store.search('shaderpack gpu')
    expect(results[0]).toEqual(expect.objectContaining({ id: 'shaderpack-enable' }))
    const document = await store.read('shaderpack-enable')
    expect(document.body).toContain('v:system')
    expect(document.body).toContain('install_stage')
    expect(document.body).toContain('kind: "mod"')
    expect(document.body).toContain('kind: "shaderpack"')
    expect(document.body).toContain('install_apply')
    expect(document.body).toContain('config/iris.properties')
    expect(document.body).toContain('config/oculus.properties')
    expect(document.body).toContain('optionsshaders.txt')
    expect(document.body).toContain('enableShaders=true')
    expect(document.body).toContain('Read the config again')
  })

  test('indexes and reads the Sodium NeoForge troubleshooting workflow', async () => {
    const results = await store.search('sodium black screen neoforge')
    expect(results[0]).toEqual(expect.objectContaining({ id: 'sodium-neoforge-black-screen' }))
    const document = await store.read('sodium-neoforge-black-screen')
    expect(document.body).toContain('switch the Sodium version first')
    expect(document.body).toContain('version_metadata')
    expect(document.body).toContain('newest version first')
    expect(document.body).toContain('instances_edit')
    expect(document.body).toContain('runtime_install')
  })

  test('lazily exposes marketplace resource workflow details', async () => {
    const listed = await store.list()
    expect(listed).toContainEqual({
      id: 'marketplace-resource-install',
      description: 'Discover compatible marketplace (modrinth/curseforge) resources, stage exact files, review pending changes, and apply them once.',
    })
    expect(JSON.stringify(listed)).not.toContain('installRef')
    const document = await store.read('marketplace-resource-install')
    expect(document.body).toContain('modrinth_search')
    expect(document.body).toContain('v:skills/marketplace-api')
    expect(document.body).toContain('installRef')
    expect(document.body).toContain('install_apply')
  })

  test('indexes and reads the marketplace-api skill', async () => {
    const listed = await store.list()
    expect(listed.map((doc) => doc.id)).toContain('marketplace-api')
    const document = await store.read('marketplace-api')
    expect(document.body).toContain('api.modrinth.com')
    expect(document.body).toContain('api.curseforge.com')
    expect(document.body).toContain('fetch')
  })

  test('indexes and reads the instance runtime change workflow', async () => {
    const results = await store.search('modloader')
    expect(results[0]).toEqual(expect.objectContaining({ id: 'instance-runtime-change' }))
    const listed = await store.list()
    expect(listed).toContainEqual({
      id: 'instance-runtime-change',
      description: 'Change the selected instance Minecraft or mod-loader version, validate compatibility, clear conflicting runtimes, and install the resolved version.',
    })
    const document = await store.read('instance-runtime-change')
    expect(document.body).toContain('version_metadata')
    expect(document.body).toContain('instances_edit')
    expect(document.body).toContain('Set the exact Minecraft and loader versions atomically')
    expect(document.body).toContain('runtime_install')
    expect(document.body).toContain('instance_diagnose')
    expect(document.body).toContain('mod_update_check')
    expect(document.body).toContain('upgrade or downgrade a mod')
    expect(document.body).toContain('mod_update_stage')
    expect(document.body).toContain('install_apply')
  })

  test('indexes server-management, remote-ssh-server, together-dedicated-server, and mod-diagnosis-and-updates skills', async () => {
    const listed = await store.list()
    expect(listed.map((doc) => doc.id)).toEqual(
      expect.arrayContaining([
        'server-management',
        'server-crash-diagnosis',
        'client-crash-diagnosis',
        'remote-ssh-server',
        'together-dedicated-server',
        'mod-diagnosis-and-updates',
      ]),
    )

    const clientCrashDoc = await store.read('client-crash-diagnosis')
    expect(clientCrashDoc.body).toContain('client_diagnose')
    expect(clientCrashDoc.body).toContain('client_logs_search')
    expect(clientCrashDoc.body).toContain('mod_inspect')
    expect(clientCrashDoc.body).toContain('resource_toggle')
    expect(clientCrashDoc.body).toContain('waitFor: "ready"')

    const crashDoc = await store.read('server-crash-diagnosis')
    expect(crashDoc.body).toContain('server_diagnose')
    expect(crashDoc.body).toContain('server_logs_search')
    expect(crashDoc.body).toContain('server_mod_inspect')
    expect(crashDoc.body).toContain('server_world_backup')
    expect(crashDoc.body).toContain('server_wait_ready')
    expect(crashDoc.body).toContain('dedicated_server_diagnostics_read')

    const serverDoc = await store.read('server-management')
    expect(serverDoc.body).toContain('v:server')
    expect(serverDoc.body).toContain('runtime_install')
    expect(serverDoc.body).toContain('server_mods_deploy')
    expect(serverDoc.body).toContain('world_link_server')
    expect(serverDoc.body).toContain('server_start')
    expect(serverDoc.body).toContain('server_stop')
    expect(serverDoc.body).toContain('server_console_command')
    expect(serverDoc.body).toContain('v:skills/remote-ssh-server')
    expect(serverDoc.body).toContain('v:skills/together-dedicated-server')
    expect(serverDoc.body).toContain('selected.profileName')
    expect(serverDoc.body).toContain('Bound Together dedicated server')
    expect(serverDoc.body).not.toContain('remote/server/')

    const remoteSearch = await store.search('remote ssh systemd sftp')
    expect(remoteSearch[0]).toEqual(expect.objectContaining({ id: 'remote-ssh-server' }))
    const remoteDoc = await store.read('remote-ssh-server')
    expect(remoteDoc.body).toContain('remote_test')
    expect(remoteDoc.body).toContain('remote_status')
    expect(remoteDoc.body).toContain('remote_file_read')
    expect(remoteDoc.body).toContain('remote_file_write')
    expect(remoteDoc.body).toContain('remote_deploy')
    expect(remoteDoc.body).toContain('remote_service')
    expect(remoteDoc.body).toContain('remote_logs_read')
    expect(remoteDoc.body).toContain('remote_console_command')

    const togetherSearch = await store.search('together cloud dedicated rental')
    expect(togetherSearch[0]).toEqual(expect.objectContaining({ id: 'together-dedicated-server' }))
    const togetherDoc = await store.read('together-dedicated-server')
    for (const toolName of [
      'dedicated_server_catalog',
      'dedicated_server_list',
      'dedicated_server_get',
      'dedicated_server_create',
      'dedicated_server_deploy_instance',
      'dedicated_server_update',
      'dedicated_server_start',
      'dedicated_server_advance',
      'dedicated_server_console_read',
      'dedicated_server_console_command',
      'dedicated_server_stop',
      'dedicated_server_world_download',
      'dedicated_server_world_reset',
      'dedicated_server_cancel',
    ]) {
      expect(togetherDoc.body).toContain(toolName)
    }

    expect(togetherDoc.body).toContain('Bound Together dedicated server')
    expect(togetherDoc.body).toContain('selected.profileName')
    const modDoc = await store.read('mod-diagnosis-and-updates')
    expect(modDoc.body).toContain('mod_dependencies_check')
    expect(modDoc.body).toContain('v:manifest')
  })

  test('resolves source files in development and resources in packaged builds', () => {
    expect(resolveAgentSkillDirectory(true)).toBe(join(__dirname, 'agent-skills'))
    expect(resolveAgentSkillDirectory(false, 'C:/package/resources')).toBe(join('C:/package/resources', 'agent-skills'))
  })
})
