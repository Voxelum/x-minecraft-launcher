import { readFile } from 'node:fs/promises'
import { describe, expect, test } from 'vitest'
import { asInstanceId } from '@xmcl/runtime-api'
import { commandByName } from './registry'
import { createServiceLauncherPort, type XmclControlServices } from './servicePort'
import { TaskBook } from './tasks'

describe('service launcher port', () => {
  test('stages through mod.install and launches through instance.launch', async () => {
    const calls: string[] = []
    let manifest: { files: Array<{ path: string }>; oldFiles: Array<{ path: string }> } = {
      files: [],
      oldFiles: [],
    }
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'Pack' }],
            all: { '/inst': { runtime: { minecraft: '1.21.1' }, version: '1.21.1' } },
          }
        },
        async createInstance(options) {
          calls.push(JSON.stringify({ create: options }))
          return '/inst'
        },
        async editInstance(options) {
          calls.push(JSON.stringify({ edit: options }))
        },
      },
      install: {
        async stageInstanceFiles() {
          calls.push('stage-direct')
        },
        async getInstanceInstallManifest() {
          return manifest
        },
        async applyInstanceInstallManifest() {
          calls.push('apply')
        },
      },
      modpack: {
        async importModpack() {
          return { instancePath: '/imported' }
        },
      },
      versions: {
        async installInstance() {
          return { version: '1.21.1' }
        },
        async install(request) {
          calls.push(`server:${request.path}`)
          return '1.21.1'
        },
      },
      processes: {
        async kill() {
          calls.push('kill')
        },
        async getGameProcesses() {
          return [{ pid: 7, side: 'client', ready: true, options: { gameDirectory: '/inst' } }]
        },
      },
      logs: {
        async getLogContent() {
          return 'hello\n'
        },
        async getServerLogContent() {
          return ''
        },
      },
      commands: {
        async dispatch(id, input) {
          calls.push(JSON.stringify({ id, input }))
          if (id === 'mod.install') {
            const ref = (input as { ref?: string }).ref
            manifest = { files: [{ path: `mods/${ref}.jar` }], oldFiles: [] }
          }
          if (id === 'instance.launch') return 7
          return undefined
        },
      },
      dependencies: {
        async plan(input) {
          return {
            provider: 'modrinth',
            context: { minecraft: '1.21.1', loaders: ['fabric'] },
            root: {
              projectId: 'sodium',
              versionId: '1',
              versionNumber: '1',
              ref: input.ref,
              state: 'missing',
            },
            dependencies: [],
            blocked: [],
            truncated: false,
            install: [{ ref: input.ref, versionId: '1', role: 'root' }],
          }
        },
      },
    }
    const port = createServiceLauncherPort(services)
    const staged = await port.stageMarket({
      instanceId: asInstanceId('/inst'),
      ref: 'modrinth:sodium@1',
    })
    expect(staged.staged).toBe(true)
    expect(staged.files).toEqual(['mods/modrinth:sodium@1.jar'])
    expect(calls.some((call) => call.includes('"id":"mod.install"'))).toBe(true)
    expect(calls).not.toContain('stage-direct')
    const launched = await port.launch(asInstanceId('/inst'), new AbortController().signal, {
      side: 'server',
      user: 'OFFLINE',
    })
    expect(launched.pid).toBe(7)
    expect(calls.some((call) => call.includes('"user":"OFFLINE"') && call.includes('"side":"server"'))).toBe(
      true,
    )
    const server = await port.installRuntime(asInstanceId('/inst'), new AbortController().signal, 'server')
    expect(server).toEqual({ version: '1.21.1', side: 'server' })
    expect(calls.some((call) => call.includes('"version":"1.21.1"') && call.includes('"edit"'))).toBe(true)
    await port.createInstance({ name: 'Fabric', minecraft: '1.20.1', fabricLoader: '0.20.1' })
    expect(calls.some((call) => call.includes('"fabricLoader":"0.20.1"'))).toBe(true)
    await port.stopProcess(asInstanceId('/inst'), 7)
    expect(calls).toContain('kill')
    const source = await readFile(new URL('./servicePort.ts', import.meta.url), 'utf8')
    expect(source.includes('getOfficialUserProfile')).toBe(false)
    expect(source.includes('accessToken')).toBe(false)
  })

  test('diagnoses installed mods for missing dependencies, loader mismatches, and duplicates', async () => {
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'Test', runtime: { minecraft: '1.21.1', fabricLoader: '0.16.14' } }],
            all: { '/inst': { runtime: { minecraft: '1.21.1', fabricLoader: '0.16.14' } } },
          }
        },
        async createInstance() { return '/inst' },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      processes: {
        async kill() {},
        async getGameProcesses() { return [] },
      },
      logs: {
        async getLogContent() { return '' },
        async getServerLogContent() { return '' },
      },
      commands: { async dispatch() { return undefined } },
      mods: {
        async installToServer() {},
        async getInstalledMods() {
          return [
            {
              fileName: 'sodium-1.jar',
              enabled: true,
              metadata: {
                fabric: {
                  schemaVersion: 1,
                  id: 'sodium',
                  version: '0.6.0',
                  depends: {
                    minecraft: '1.21.1',
                    'fabric-api': '>=0.100.0',
                  },
                },
              },
            },
            {
              fileName: 'sodium-2.jar',
              enabled: true,
              metadata: {
                fabric: {
                  schemaVersion: 1,
                  id: 'sodium',
                  version: '0.6.1',
                },
              },
            },
            {
              fileName: 'forge-only.jar',
              enabled: true,
              metadata: {
                forge: {
                  modid: 'forgeonly',
                  name: 'ForgeOnly',
                  version: '1.0.0',
                  modsToml: [],
                  modAnnotations: [],
                  mcmodInfo: [],
                },
              },
            },
          ]
        },
      },
    }
    const port = createServiceLauncherPort(services)
    const diagnosis = await port.diagnoseMods!(asInstanceId('/inst'))
    expect(diagnosis.status).toBe('issues')
    expect(diagnosis.checkedMods).toBe(3)
    expect(diagnosis.incompatibilities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ mod: 'sodium', dependency: 'fabric-api', compatible: false }),
      ]),
    )
    expect(diagnosis.loaderIncompatibilities).toEqual([
      { mod: 'forgeonly', file: 'forge-only.jar', supportedLoaders: ['forge'] },
    ])
    expect(diagnosis.duplicates).toEqual([
      { mod: 'sodium', files: ['sodium-1.jar', 'sodium-2.jar'] },
    ])
  })

  test('exposes java, resource packs, shader packs, saves, and custom CSS through port and registry', async () => {
    let storedCss = 'body { color: white; }'
    let storedTheme: Record<string, unknown> = { settings: { customCssEnabled: false } }

    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'Pack' }],
            all: { '/inst': { runtime: { minecraft: '1.21.1' }, version: '1.21.1' } },
          }
        },
        async createInstance() { return '/inst' },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      processes: {
        async kill() {},
        async getGameProcesses() { return [] },
      },
      logs: {
        async getLogContent() { return '' },
        async getServerLogContent() { return '' },
      },
      commands: { async dispatch() { return undefined } },
      java: {
        async getJavaState() {
          return {
            all: [
              { path: '/usr/bin/java', version: '21.0.3', majorVersion: 21, valid: true },
            ],
          }
        },
      },
      resourcePacks: {
        async watch(instancePath) {
          return {
            files: [{ fileName: 'faithful.zip', name: 'Faithful', path: `${instancePath}/resourcepacks/faithful.zip` }],
          }
        },
      },
      shaderPacks: {
        async watch(instancePath) {
          return {
            files: [{ fileName: 'bsl.zip', name: 'BSL', path: `${instancePath}/shaderpacks/bsl.zip` }],
          }
        },
      },
      saves: {
        async getInstanceSaves(instancePath) {
          return [
            { name: 'Survival', path: `${instancePath}/saves/Survival`, mode: 0, cheat: false, gameVersion: '1.21.1' },
          ]
        },
      },
      theme: {
        async getCustomCss() { return storedCss },
        async setCustomCss(css) { storedCss = css },
        async getCurrentTheme() { return storedTheme },
        async setCurrentTheme(data) { storedTheme = data },
      },
    }

    const port = createServiceLauncherPort(services)
    const deps = {
      port,
      changesRoot: '/tmp/changes',
      tasks: new TaskBook(),
      signal: new AbortController().signal,
    }

    const javaRes = await commandByName('java_list')!.run({}, deps)
    expect(javaRes).toEqual({
      ok: true,
      data: {
        java: [{ path: '/usr/bin/java', version: '21.0.3', majorVersion: 21, valid: true }],
      },
    })

    const rpRes = await commandByName('resourcepacks_list')!.run({ instanceId: '/inst' }, deps)
    expect(rpRes).toEqual({
      ok: true,
      data: {
        resourcePacks: [{ fileName: 'faithful.zip', name: 'Faithful', path: '/inst/resourcepacks/faithful.zip' }],
      },
    })

    const spRes = await commandByName('shaderpacks_list')!.run({ instanceId: '/inst' }, deps)
    expect(spRes).toEqual({
      ok: true,
      data: {
        shaderPacks: [{ fileName: 'bsl.zip', name: 'BSL', path: '/inst/shaderpacks/bsl.zip' }],
      },
    })

    const savesRes = await commandByName('saves_list')!.run({ instanceId: '/inst' }, deps)
    expect(savesRes).toEqual({
      ok: true,
      data: {
        saves: [{ name: 'Survival', path: '/inst/saves/Survival', mode: 0, cheat: false, gameVersion: '1.21.1' }],
      },
    })

    const cssGet = await commandByName('custom_css_get')!.run({}, deps)
    expect(cssGet).toEqual({
      ok: true,
      data: { css: 'body { color: white; }', enabled: false },
    })

    const cssSet = await commandByName('custom_css_set')!.run(
      { css: '.app { opacity: 0.9; }', enabled: true },
      deps,
    )
    expect(cssSet).toEqual({
      ok: true,
      data: { css: '.app { opacity: 0.9; }', enabled: true },
    })
    expect((storedTheme.settings as Record<string, unknown>).customCssEnabled).toBe(true)
  })

  test('searchModrinth with projectType shader omits mod loader facets and version loader filters', async () => {
    const searchCalls: Array<{ query?: string; limit?: number; facets?: string }> = []
    const versionCalls: Array<{ projectId: string; query?: { loaders?: string[]; gameVersions?: string[] } }> = []
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'Pack' }],
            all: { '/inst': { runtime: { minecraft: '1.20.1', fabricLoader: '0.16.14' }, version: '' } },
          }
        },
        async createInstance() { return '/inst' },
      },
      catalog: {
        async searchProjects(options) {
          searchCalls.push(options)
          return {
            hits: [
              {
                project_id: 'shader1',
                slug: 'bsl-shaders',
                title: 'BSL Shaders',
                description: 'Nice shaders',
                project_type: 'shader',
              },
            ],
            offset: 0,
            limit: 5,
            total_hits: 1,
          } as any
        },
        async getProjectVersions(projectId, query) {
          versionCalls.push({ projectId, query })
          return [
            {
              id: 'ver1',
              project_id: projectId,
              version_number: '8.2.09',
              game_versions: ['1.20.1'],
              loaders: ['iris', 'optifine'],
            },
          ] as any
        },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.20.1' } },
        async install() { return '1.20.1' },
      },
      processes: {
        async kill() {},
        async getGameProcesses() { return [] },
      },
      logs: {
        async getLogContent() { return '' },
        async getServerLogContent() { return '' },
      },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)
    const res = await port.searchModrinth({
      query: 'bsl',
      instanceId: asInstanceId('/inst'),
      projectType: 'shader',
    })

    expect(JSON.parse(searchCalls[0].facets!)).toEqual([['project_type:shader'], ['versions:1.20.1']])
    expect(versionCalls[0]).toEqual({
      projectId: 'shader1',
      query: { loaders: undefined, gameVersions: ['1.20.1'] },
    })
    expect(res.hits[0].best?.ref).toBe('modrinth:shader1@ver1')
  })

  test('listModrinthVersions skips loader filter for shader/resourcepack and adds forge fallback for 1.20.1 neoforge', async () => {
    const versionCalls: Array<{ projectId: string; query?: { loaders?: string[]; gameVersions?: string[] } }> = []
    const projectTypes: Record<string, string> = {
      'bsl-shaders': 'shader',
      'faithful': 'resourcepack',
      'oculus': 'mod',
    }
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'Neo1201' }],
            all: { '/inst': { runtime: { minecraft: '1.20.1', neoForged: '47.1.106' }, version: '' } },
          }
        },
        async createInstance() { return '/inst' },
      },
      catalog: {
        async searchProjects() { return { hits: [], offset: 0, limit: 5, total_hits: 0 } as any },
        async getProject(projectId) {
          return { project_type: projectTypes[projectId] }
        },
        async getProjectVersions(projectId, query) {
          versionCalls.push({ projectId, query })
          return [
            {
              id: `v-${projectId}`,
              project_id: projectId,
              version_number: '1.0.0',
              game_versions: ['1.20.1'],
              loaders: ['forge'],
            },
          ] as any
        },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.20.1' } },
        async install() { return '1.20.1' },
      },
      processes: {
        async kill() {},
        async getGameProcesses() { return [] },
      },
      logs: {
        async getLogContent() { return '' },
        async getServerLogContent() { return '' },
      },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)
    await port.listModrinthVersions({ project: 'bsl-shaders', instanceId: asInstanceId('/inst') })
    await port.listModrinthVersions({ project: 'faithful', instanceId: asInstanceId('/inst') })
    await port.listModrinthVersions({ project: 'oculus', instanceId: asInstanceId('/inst') })

    expect(versionCalls).toEqual([
      { projectId: 'bsl-shaders', query: { loaders: undefined, gameVersions: ['1.20.1'] } },
      { projectId: 'faithful', query: { loaders: undefined, gameVersions: ['1.20.1'] } },
      { projectId: 'oculus', query: { loaders: ['neoforge', 'forge'], gameVersions: ['1.20.1'] } },
    ])
  })

  test('listResourcePacks and listShaderPacks populate enabled from instance options', async () => {
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return { instances: [{ path: '/inst', name: 'Pack' }], all: { '/inst': { runtime: { minecraft: '1.21.1' } } } }
        },
        async createInstance() { return '/inst' },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      processes: {
        async kill() {},
        async getGameProcesses() { return [] },
      },
      logs: {
        async getLogContent() { return '' },
        async getServerLogContent() { return '' },
      },
      commands: { async dispatch() { return undefined } },
      resourcePacks: {
        async watch(instancePath) {
          return {
            files: [
              { fileName: 'faithful.zip', name: 'Faithful', path: `${instancePath}/resourcepacks/faithful.zip` },
              { fileName: 'unused.zip', name: 'Unused', path: `${instancePath}/resourcepacks/unused.zip` },
            ],
          }
        },
      },
      shaderPacks: {
        async watch(instancePath) {
          return {
            files: [
              { fileName: 'bsl.zip', name: 'BSL', path: `${instancePath}/shaderpacks/bsl.zip` },
              { fileName: 'complementary.zip', name: 'Complementary', path: `${instancePath}/shaderpacks/complementary.zip` },
            ],
          }
        },
      },
      options: {
        async getGameOptions() {
          return { resourcePacks: ['vanilla', 'file/faithful.zip'] }
        },
        async getShaderOptions() {
          return { shaderPack: '(internal)' }
        },
        async getIrisShaderOptions() {
          return { shaderPack: 'bsl.zip', enableShaders: 'true' }
        },
        async getOculusShaderOptions() {
          return {}
        },
      },
    }

    const port = createServiceLauncherPort(services)
    const rps = await port.listResourcePacks!(asInstanceId('/inst'))
    expect(rps).toEqual([
      { fileName: 'faithful.zip', name: 'Faithful', path: '/inst/resourcepacks/faithful.zip', enabled: true },
      { fileName: 'unused.zip', name: 'Unused', path: '/inst/resourcepacks/unused.zip', enabled: false },
    ])

    const sps = await port.listShaderPacks!(asInstanceId('/inst'))
    expect(sps).toEqual([
      { fileName: 'bsl.zip', name: 'BSL', path: '/inst/shaderpacks/bsl.zip', enabled: true },
      { fileName: 'complementary.zip', name: 'Complementary', path: '/inst/shaderpacks/complementary.zip', enabled: false },
    ])
  })

  test('supports curseforge_search, curseforge_files (with 1.20.1 neoforge->forge fallback), and missing API key error', async () => {
    const searchCalls: unknown[] = []
    const fileCalls: unknown[] = []
    let hasKey = true
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'NeoPack' }],
            all: { '/inst': { runtime: { minecraft: '1.20.1', neoForged: '47.1.106' }, version: '' } },
          }
        },
        async createInstance() { return '/inst' },
      },
      curseforge: {
        hasApiKey: () => hasKey,
        async searchMods(options) {
          searchCalls.push(options)
          return {
            data: [
              {
                id: 238222,
                slug: 'jei',
                name: 'Just Enough Items',
                summary: 'Item and recipe viewing mod',
                classId: options.classId ?? 6,
                downloadCount: 500000,
                latestFiles: [
                  {
                    id: 555001,
                    modId: 238222,
                    fileName: 'jei-1.20.1.jar',
                    displayName: 'jei-1.20.1',
                    gameVersions: ['1.20.1'],
                    releaseType: 1,
                    fileDate: '2025-01-01T00:00:00Z',
                  },
                ],
              },
            ],
            pagination: { totalCount: 1 },
          }
        },
        async getModFiles(options) {
          fileCalls.push(options)
          if (options.modLoaderType === 6) {
            return { data: [] }
          }
          return {
            data: [
              {
                id: 555002,
                modId: options.modId,
                fileName: 'jei-1.20.1-forge.jar',
                displayName: 'jei-1.20.1-forge',
                gameVersions: ['1.20.1'],
                releaseType: 1,
                fileDate: '2025-01-02T00:00:00Z',
              },
            ],
          }
        },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.20.1' } },
        async install() { return '1.20.1' },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)
    const searchRes = await port.searchCurseforge!({
      query: 'jei',
      instanceId: asInstanceId('/inst'),
    })
    expect(searchRes.hits[0]?.latestFiles[0]?.ref).toBe('curseforge:238222/555001')
    expect(searchCalls[0]).toMatchObject({ classId: 6, gameVersion: '1.20.1', modLoaderType: 6 })

    // Non-mod classId skips modLoaderType
    await port.searchCurseforge!({
      query: 'bsl',
      instanceId: asInstanceId('/inst'),
      classId: 6552,
    })
    expect(searchCalls[1]).toMatchObject({ classId: 6552, gameVersion: '1.20.1', modLoaderType: undefined })

    // 1.20.1 neoforge falls back to forge (1) when empty
    const filesRes = await port.listCurseforgeFiles!({
      projectId: 238222,
      instanceId: asInstanceId('/inst'),
    })
    expect(fileCalls).toHaveLength(2)
    expect(fileCalls[0]).toMatchObject({ modLoaderType: 6 })
    expect(fileCalls[1]).toMatchObject({ modLoaderType: 1 })
    expect(filesRes.files[0]?.ref).toBe('curseforge:238222/555002')

    // Missing API key throws clear error
    hasKey = false
    await expect(port.searchCurseforge!({ query: 'jei' })).rejects.toThrow(/CURSEFORGE_API_KEY/)
  })

  test('supports non-mod install_stage kinds and install_discard', async () => {
    const dispatched: Array<{ id: string; input: unknown }> = []
    let discardedPath = ''
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'Pack' }],
            all: { '/inst': { runtime: { minecraft: '1.21.1' }, version: '' } },
          }
        },
        async createInstance() { return '/inst' },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() {
          return { files: [{ path: 'shaderpacks/bsl.zip' }], oldFiles: [] }
        },
        async applyInstanceInstallManifest() {},
        async discardInstanceInstallManifest(path) {
          discardedPath = path
        },
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: {
        async dispatch(id, input) {
          dispatched.push({ id, input })
          return undefined
        },
      },
    }

    const port = createServiceLauncherPort(services)
    const stagedShader = await port.stageMarket({
      instanceId: asInstanceId('/inst'),
      ref: 'modrinth:bsl@v1',
      kind: 'shaderpack',
    })
    expect(stagedShader.staged).toBe(true)
    expect(dispatched[0]).toEqual({
      id: 'shaderpack.install',
      input: { ref: 'modrinth:bsl@v1', instance: '/inst' },
    })

    await port.stageMarket({
      instanceId: asInstanceId('/inst'),
      ref: 'modrinth:rp@v1',
      kind: 'resourcepack',
    })
    expect(dispatched[1]?.id).toBe('resourcepack.install')

    await port.stageMarket({
      instanceId: asInstanceId('/inst'),
      ref: 'curseforge:123/456',
      kind: 'save',
    })
    expect(dispatched[2]?.id).toBe('save.install')

    const discarded = await port.discardInstall!(asInstanceId('/inst'))
    expect(discarded).toEqual({ discarded: true })
    expect(discardedPath).toBe('/inst')
  })

  test('instances_edit resolves loader sentinels, clears version on runtime change, and updates settings', async () => {
    const edits: unknown[] = []
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'OldName' }],
            all: {
              '/inst': {
                name: 'OldName',
                runtime: { minecraft: '1.20.1', fabricLoader: '0.15.0' },
                version: '1.20.1-fabric-0.15.0',
              },
            },
          }
        },
        async createInstance() { return '/inst' },
        async editInstance(options) {
          edits.push(options)
        },
      },
      loaders: {
        async fabric() {
          return [{ version: '0.16.14', stable: true }]
        },
        async quilt() { return [] },
        async forge() { return [] },
        async neoForged() { return [] },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)
    const updated = await port.editInstance!({
      instanceId: asInstanceId('/inst'),
      name: 'NewName',
      minecraft: '1.21.1',
      fabricLoader: 'latest',
      maxMemory: 4096,
    })

    expect(edits[0]).toEqual({
      instancePath: '/inst',
      name: 'NewName',
      runtime: {
        minecraft: '1.21.1',
        fabricLoader: '0.16.14',
        forge: '',
        quiltLoader: '',
        neoForged: '',
      },
      version: '',
      maxMemory: 4096,
    })
    expect(updated.name).toBe('NewName')
    expect(updated.fabricLoader).toBe('0.16.14')
    expect(updated.version).toBe('')
    expect(updated.resolved).toEqual([{ field: 'fabricLoader', from: 'latest', version: '0.16.14' }])
  })

  test('resource_toggle enables/disables/stage-removes mods, resourcepacks, and shaderpacks, and system_info works', async () => {
    const modActions: string[] = []
    const stagedRemovals: unknown[] = []
    let resourcePacksOpt = ['vanilla']
    let irisShader = ''
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'Pack' }],
            all: { '/inst': { runtime: { minecraft: '1.21.1', fabricLoader: '0.16.14' }, version: '' } },
          }
        },
        async createInstance() { return '/inst' },
      },
      install: {
        async stageInstanceFiles(options) {
          stagedRemovals.push(options)
        },
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: { async dispatch() { return undefined } },
      mods: {
        async installToServer() {},
        async enable({ files }) { modActions.push(`enable:${files[0]}`) },
        async disable({ files }) { modActions.push(`disable:${files[0]}`) },
        async watch(instancePath) {
          return {
            files: [
              { fileName: 'sodium.jar', path: `${instancePath}/mods/sodium.jar`, hash: 'abc', size: 100 },
              { fileName: 'iris.jar', path: `${instancePath}/mods/iris.jar`, hash: 'def', size: 200 },
            ],
          }
        },
        async getInstalledMods() {
          return [{ fileName: 'iris.jar', enabled: true, metadata: {} }]
        },
      },
      resourcePacks: {
        async watch(instancePath) {
          return {
            files: [
              { fileName: 'faithful.zip', name: 'Faithful', path: `${instancePath}/resourcepacks/faithful.zip`, hash: 'rp1', size: 50 },
            ],
          }
        },
      },
      shaderPacks: {
        async watch(instancePath) {
          return {
            files: [
              { fileName: 'bsl.zip', name: 'BSL', path: `${instancePath}/shaderpacks/bsl.zip`, hash: 'sp1', size: 80 },
            ],
          }
        },
      },
      options: {
        async getGameOptions() { return { resourcePacks: resourcePacksOpt } },
        async editGameSetting(opts) {
          if (opts.resourcePacks) resourcePacksOpt = opts.resourcePacks
        },
        async getShaderOptions() { return {} },
        async editIrisShaderOptions(opts) { irisShader = opts.shaderPack },
        async getIrisShaderOptions() { return { shaderPack: irisShader } },
      },
    }

    const port = createServiceLauncherPort(services)

    await port.toggleResource!({ instanceId: asInstanceId('/inst'), kind: 'mod', name: 'sodium.jar', action: 'disable' })
    await port.toggleResource!({ instanceId: asInstanceId('/inst'), kind: 'mod', name: 'sodium.jar', action: 'enable' })
    expect(modActions).toEqual(['disable:/inst/mods/sodium.jar', 'enable:/inst/mods/sodium.jar'])

    const modRemove = await port.toggleResource!({ instanceId: asInstanceId('/inst'), kind: 'mod', name: 'sodium.jar', action: 'remove' })
    expect(modRemove.stagedRemoval).toBe(true)
    expect(stagedRemovals[0]).toMatchObject({
      path: '/inst',
      oldFiles: [{ path: 'mods/sodium.jar', hashes: { sha1: 'abc' }, size: 100 }],
      files: [],
    })

    await port.toggleResource!({ instanceId: asInstanceId('/inst'), kind: 'resourcepack', name: 'faithful.zip', action: 'enable' })
    expect(resourcePacksOpt).toEqual(['vanilla', 'file/faithful.zip'])
    await port.toggleResource!({ instanceId: asInstanceId('/inst'), kind: 'resourcepack', name: 'faithful.zip', action: 'disable' })
    expect(resourcePacksOpt).toEqual(['vanilla'])

    await port.toggleResource!({ instanceId: asInstanceId('/inst'), kind: 'shaderpack', name: 'bsl.zip', action: 'enable' })
    expect(irisShader).toBe('bsl.zip')
    await port.toggleResource!({ instanceId: asInstanceId('/inst'), kind: 'shaderpack', name: 'bsl.zip', action: 'disable' })
    expect(irisShader).toBe('')

    const sys = await port.getSystemInfo!()
    expect(sys.operatingSystem.platform).toBeTruthy()
    expect(sys.memory.totalBytes).toBeGreaterThan(0)
    expect(sys.cpu.logicalCores).toBeGreaterThan(0)
  })

  test('supports Phase 2B parity tools: duplicateInstance, versionMetadata, localVersions, launches, launchEvidence, and world operations', async () => {
    const calls: unknown[] = []
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [
              { path: '/inst', name: 'Source' },
              { path: '/inst2', name: 'Target' },
            ],
            all: {
              '/inst': { name: 'Source', runtime: { minecraft: '1.21.1' } },
              '/inst2': { name: 'Target', runtime: { minecraft: '1.21.1' } },
            },
          }
        },
        async createInstance() { return '/inst' },
        async duplicateInstance(path) {
          calls.push({ duplicate: path })
          return `${path}-copy`
        },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      versionMetadata: {
        async getMinecraftVersions() {
          return {
            latest: { release: '1.21.4', snapshot: '25w02a' },
            versions: [
              { id: '25w02a', type: 'snapshot', releaseTime: '2025-01-08T00:00:00Z' },
              { id: '1.21.4', type: 'release', releaseTime: '2024-12-03T00:00:00Z' },
              { id: '1.21.1', type: 'release', releaseTime: '2024-08-08T00:00:00Z' },
            ],
          }
        },
        async getFabricVersions() {
          return {
            loaderVersions: [
              { version: '0.16.14', stable: true },
              { version: '0.16.13', stable: false },
            ],
          }
        },
        async getForgeVersions(mc) {
          return [
            { version: `${mc}-52.0.1`, type: 'latest', date: '2025-01-01' },
            { version: `${mc}-52.0.0`, type: 'recommended', date: '2024-12-01' },
          ]
        },
        async getQuiltVersions() {
          return {
            loaderVersions: [{ version: '0.27.1', stable: true }],
          }
        },
        async getNeoForgedVersions() {
          return ['21.1.100', '21.1.101', '21.1.102']
        },
      },
      localVersions: {
        async getLocalVersions() {
          return {
            local: [
              { id: '1.21.1-fabric-0.16.14', minecraft: '1.21.1', fabric: '0.16.14' },
              { id: '1.20.1', minecraft: '1.20.1' },
            ],
          }
        },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: {
        async getLogContent() { return '' },
        async getServerLogContent() { return '' },
        async listLaunches() {
          return [
            {
              launchId: 'launch-2',
              side: 'client',
              version: '1.21.1',
              state: 'crashed',
              exitCode: 1,
              startedAt: 1735776000000,
              endedAt: 1735776060000,
              evidenceFiles: ['game.log', 'crash-report.txt'],
            },
            {
              launchId: 'launch-1',
              side: 'client',
              version: '1.21.1',
              state: 'exited',
              exitCode: 0,
              startedAt: 1735689600000,
              endedAt: 1735690200000,
              evidence: {
                gameLog: 'available',
                debugLog: 'absent',
                crashReport: 'absent',
                launcherOutput: 'available',
              },
            },
          ]
        },
        async getLaunchEvidence(_instancePath, launchId, name) {
          if (launchId === 'launch-2' && name === 'crash-report.txt') {
            return 'line1\nline2\nline3\nline4'
          }
          return ''
        },
      },
      saves: {
        async getInstanceSaves() { return [] },
        async importSave(opts) {
          calls.push({ importSave: opts })
          return `${opts.instancePath}/saves/${opts.saveName ?? 'Imported'}`
        },
        async exportSave(opts) {
          calls.push({ exportSave: opts })
        },
        async cloneSave(opts) {
          calls.push({ cloneSave: opts })
        },
      },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)
    await port.listInstances()
    const deps = {
      port,
      changesRoot: '/tmp/changes',
      tasks: new TaskBook(),
      signal: new AbortController().signal,
    }

    // duplicateInstance
    const dup = await commandByName('instances_duplicate')!.run({ instanceId: '/inst' }, deps)
    expect(dup).toEqual({ ok: true, data: { instanceId: '/inst-copy', from: '/inst' } })
    expect(port.instanceRoot(asInstanceId('/inst-copy'))).toBe('/inst-copy')

    // version_metadata: minecraft (releases only vs snapshots), fabric, forge, neoforge (reversed)
    const mcRel = await port.getVersionMetadata!({ kind: 'minecraft' })
    expect(mcRel.latest).toBe('1.21.4')
    expect(mcRel.versions.map((v) => v.id)).toEqual(['1.21.4', '1.21.1'])

    const mcSnap = await port.getVersionMetadata!({ kind: 'minecraft', includeSnapshots: true, limit: 2 })
    expect(mcSnap.latest).toBe('25w02a')
    expect(mcSnap.versions.map((v) => v.id)).toEqual(['25w02a', '1.21.4'])

    const fab = await port.getVersionMetadata!({ kind: 'fabric' })
    expect(fab.latest).toBe('0.16.14')

    const forge = await port.getVersionMetadata!({ kind: 'forge', minecraft: '1.21.1' })
    expect(forge.latest).toBe('1.21.1-52.0.0')

    await expect(port.getVersionMetadata!({ kind: 'forge' })).rejects.toThrow(/minecraft version is required/)

    const neo = await port.getVersionMetadata!({ kind: 'neoforge', minecraft: '1.21.1', limit: 2 })
    expect(neo.latest).toBe('21.1.102')
    expect(neo.versions.map((v) => v.id)).toEqual(['21.1.102', '21.1.101'])

    // versions_list
    const localRes = await commandByName('versions_list')!.run({}, deps)
    expect(localRes).toEqual({
      ok: true,
      data: {
        local: [
          { id: '1.21.1-fabric-0.16.14', minecraft: '1.21.1', fabric: '0.16.14' },
          { id: '1.20.1', minecraft: '1.20.1' },
        ],
      },
    })

    // launches_list & launch_evidence_read ('latest' + tailLines + absent evidence -> not_found)
    const launchesRes = await commandByName('launches_list')!.run({ instanceId: '/inst' }, deps)
    expect(launchesRes.ok).toBe(true)
    if (launchesRes.ok) {
      const launches = (launchesRes.data as { launches: Array<{ launchId: string; evidenceFiles: string[] }> }).launches
      expect(launches.map((l) => l.launchId)).toEqual(['launch-2', 'launch-1'])
      expect(launches[1].evidenceFiles).toEqual(['game.log', 'launcher-output.log'])
    }

    const evRes = await commandByName('launch_evidence_read')!.run(
      { instanceId: '/inst', launchId: 'latest', evidence: 'crash-report.txt', tailLines: 2 },
      deps,
    )
    expect(evRes).toEqual({
      ok: true,
      data: {
        launchId: 'launch-2',
        evidence: 'crash-report.txt',
        lines: ['line3', 'line4'],
        truncated: true,
        returned: 2,
      },
    })

    const missingEv = await commandByName('launch_evidence_read')!.run(
      { instanceId: '/inst', launchId: 'latest', evidence: 'debug.log' },
      deps,
    )
    expect(missingEv).toMatchObject({ ok: false, error: { code: 'not_found' } })

    // worlds_import, worlds_export, worlds_clone
    const imp = await commandByName('worlds_import')!.run(
      { instanceId: '/inst', path: '/tmp/world.zip', name: 'MyWorld' },
      deps,
    )
    expect(imp).toEqual({ ok: true, data: { path: '/inst/saves/MyWorld' } })

    const exp = await commandByName('worlds_export')!.run(
      { instanceId: '/inst', world: 'MyWorld', destination: '/tmp/out.zip' },
      deps,
    )
    expect(exp).toEqual({ ok: true, data: { destination: '/tmp/out.zip', zip: true } })

    const cln = await commandByName('worlds_clone')!.run(
      { instanceId: '/inst', world: 'MyWorld', name: 'MyWorldCopy', destinationInstanceId: '/inst2' },
      deps,
    )
    expect(cln).toEqual({
      ok: true,
      data: { world: 'MyWorld', name: 'MyWorldCopy', destinationInstanceId: '/inst2' },
    })

    // worlds_clone with custom port.instanceRoot rejects unknown destinationInstanceId
    const badCln = await commandByName('worlds_clone')!.run(
      { instanceId: '/inst', world: 'MyWorld', name: 'Copy', destinationInstanceId: '/unknown' },
      {
        ...deps,
        port: {
          ...port,
          instanceRoot(id) {
            return id === '/inst' || id === '/inst2' ? id : undefined
          },
        },
      },
    )
    expect(badCln.ok).toBe(false)
  })

  test('Wave 1 parity: instances_edit clearOtherLoaders/noLoader/java validation, version_metadata instanceId/type, market presentations', async () => {
    const editedPatches: Array<Record<string, unknown>> = []
    let currentRuntime: Record<string, string> = {
      minecraft: '1.21.1',
      fabricLoader: '0.16.14',
      forge: '',
      quiltLoader: '',
      neoForged: '',
    }
    const modrinthQueries: Array<Record<string, unknown>> = []
    const curseforgeQueries: Array<Record<string, unknown>> = []

    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'Pack', runtime: currentRuntime }],
            all: { '/inst': { name: 'Pack', runtime: currentRuntime } },
          }
        },
        async createInstance() { return '/inst' },
        async editInstance(opts) {
          editedPatches.push(opts as unknown as Record<string, unknown>)
          if (opts.runtime) {
            currentRuntime = { ...currentRuntime, ...opts.runtime }
          }
        },
      },
      java: {
        async getJavaState() {
          return {
            all: [
              { path: '/usr/bin/java21', version: '21.0.2', majorVersion: 21, valid: true },
              { path: '/usr/bin/java-broken', version: '17.0.1', majorVersion: 17, valid: false },
            ],
          }
        },
      },
      versionMetadata: {
        async getMinecraftVersions() {
          return {
            latest: { release: '1.21.4', snapshot: '25w02a' },
            versions: [
              { id: '25w02a', type: 'snapshot', releaseTime: '2025-01-08' },
              { id: '1.21.4', type: 'release', releaseTime: '2024-12-03' },
              { id: 'b1.7.3', type: 'old_beta', releaseTime: '2011-07-08' },
            ],
          }
        },
        async getFabricVersions() { return { loaderVersions: [{ version: '0.16.14', stable: true }] } },
        async getQuiltVersions() { return { loaderVersions: [] } },
        async getForgeVersions(mc) {
          return [{ version: `${mc}-51.0.0`, type: 'recommended', date: '2024-10-01' }]
        },
        async getNeoForgedVersions() { return [] },
      },
      catalog: {
        async searchProjects(opts) {
          modrinthQueries.push(opts as unknown as Record<string, unknown>)
          return {
            hits: [
              {
                project_id: 'AANobbMI',
                slug: 'sodium',
                title: 'Sodium',
                description: 'Fast rendering',
                project_type: 'mod',
                icon_url: 'https://cdn.modrinth.com/sodium.png',
                author: 'jellysquid3',
                downloads: 5000000,
                latest_version: 'v-latest',
              },
            ] as never,
            offset: opts.offset ?? 0,
            limit: opts.limit ?? 5,
            total_hits: 25,
          }
        },
        async getProjectVersions() {
          return [
            {
              id: 'v1',
              project_id: 'AANobbMI',
              version_number: '0.6.0',
              game_versions: ['1.21.1'],
              loaders: ['fabric'],
            } as never,
          ]
        },
      },
      curseforge: {
        hasApiKey: () => true,
        async searchMods(opts) {
          curseforgeQueries.push(opts as unknown as Record<string, unknown>)
          return {
            data: [
              {
                id: 238222,
                slug: 'jei',
                name: 'Just Enough Items',
                summary: 'Recipe viewer',
                classId: 6,
                downloadCount: 9000000,
                logo: { thumbnailUrl: 'https://cf.example/jei.png' },
                authors: [{ name: 'mezz' }],
                latestFiles: [
                  {
                    id: 555,
                    modId: 238222,
                    fileName: 'jei.jar',
                    displayName: 'JEI 1.21.1',
                    gameVersions: ['1.21.1'],
                    releaseType: 1,
                    fileDate: '2024-10-01',
                  },
                ],
              },
            ],
            pagination: { totalCount: 30 },
          }
        },
        async getModFiles() { return { data: [] } },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      processes: {
        async kill() {},
        async getGameProcesses() { return [] },
      },
      logs: {
        async getLogContent() { return '' },
        async getServerLogContent() { return '' },
      },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)

    // 1. instances_edit with clearOtherLoaders switches Fabric -> Forge atomically
    await port.editInstance!({
      instanceId: asInstanceId('/inst'),
      forge: '51.0.0',
      clearOtherLoaders: true,
    })
    expect(editedPatches.at(-1)?.runtime).toMatchObject({
      minecraft: '1.21.1',
      fabricLoader: '',
      forge: '51.0.0',
      optifine: '',
      labyMod: '',
    })

    // 2. instances_edit with noLoader clears all loaders
    await port.editInstance!({
      instanceId: asInstanceId('/inst'),
      noLoader: true,
    })
    expect(editedPatches.at(-1)?.runtime).toMatchObject({
      fabricLoader: '',
      forge: '',
      quiltLoader: '',
      neoForged: '',
    })

    // 3. instances_edit validates java path against getJavaState()
    await expect(
      port.editInstance!({
        instanceId: asInstanceId('/inst'),
        java: '/usr/bin/java-broken',
      }),
    ).rejects.toMatchObject({ code: 'validation' })

    await port.editInstance!({
      instanceId: asInstanceId('/inst'),
      java: '/usr/bin/java21',
    })
    expect(editedPatches.at(-1)?.java).toBe('/usr/bin/java21')

    // 4. version_metadata with instanceId fallback & type filter
    const forgeMeta = await port.getVersionMetadata!({
      kind: 'forge',
      instanceId: asInstanceId('/inst'),
    })
    expect(forgeMeta.versions[0]?.id).toBe('1.21.1-51.0.0')

    const betaMeta = await port.getVersionMetadata!({
      kind: 'minecraft',
      type: 'old_beta',
    })
    expect(betaMeta.versions.map((v) => v.id)).toEqual(['b1.7.3'])

    // 5. modrinth_search returns presentation + supports categories, page, all
    const mr = await port.searchModrinth({
      query: 'sodium',
      instanceId: asInstanceId('/inst'),
      all: true,
      categories: ['optimization'],
      page: 2,
      limit: 5,
    })
    expect(mr.page).toBe(2)
    expect(mr.pageSize).toBe(5)
    expect(mr.totalPages).toBe(5)
    expect(mr.presentation).toMatchObject({
      type: 'market-project-list',
      source: 'modrinth',
      query: 'sodium',
      total: 25,
      page: 2,
      pageSize: 5,
      totalPages: 5,
      items: [
        expect.objectContaining({
          provider: 'modrinth',
          projectType: 'mod',
          id: 'AANobbMI',
          title: 'Sodium',
          icon: 'https://cdn.modrinth.com/sodium.png',
          author: 'jellysquid3',
          downloads: 5000000,
          installRef: 'modrinth:AANobbMI@v1',
        }),
      ],
    })
    expect(modrinthQueries[0]).toMatchObject({ offset: 5, limit: 5 })
    expect(String(modrinthQueries[0].facets)).toContain('categories:optimization')
    expect(String(modrinthQueries[0].facets)).not.toContain('versions:1.21.1')

    // 6. curseforge_search returns presentation + supports page, all
    const cf = await port.searchCurseforge!({
      query: 'jei',
      instanceId: asInstanceId('/inst'),
      all: true,
      page: 2,
      limit: 10,
    })
    expect(cf.presentation).toMatchObject({
      type: 'market-project-list',
      source: 'curseforge',
      query: 'jei',
      total: 30,
      page: 2,
      pageSize: 10,
      totalPages: 3,
      items: [
        expect.objectContaining({
          provider: 'curseforge',
          projectType: 'mod',
          id: '238222',
          title: 'Just Enough Items',
          icon: 'https://cf.example/jei.png',
          author: 'mezz',
          downloads: 9000000,
        }),
      ],
    })
    expect(curseforgeQueries[0]).toMatchObject({ index: 10, pageSize: 10 })
    expect(curseforgeQueries[0].gameVersion).toBeUndefined()
  })

  test('vfsRm stages removal for mods/resourcepacks/shaderpacks and deletes saves/logs/crash-reports directly', async () => {
    const staged: Array<{ path: string; oldFiles: unknown[]; files: unknown[] }> = []
    const deletedSaves: Array<{ saveName: string; instancePath?: string }> = []
    const removedLogs: Array<{ instancePath: string; name: string }> = []
    const removedCrashes: Array<{ instancePath: string; name: string }> = []
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            path: '/inst',
            instances: [{ path: '/inst', name: 'Main' }],
            all: { '/inst': { runtime: { minecraft: '1.21.1', fabricLoader: '0.16.0' } } },
          }
        },
        async createInstance() { return '/inst' },
      },
      mods: {
        async installToServer() {},
        async watch() {
          return { files: [{ fileName: 'sodium.jar', path: '/inst/mods/sodium.jar', hash: 'abc', size: 100 }] }
        },
      },
      saves: {
        async getInstanceSaves() { return [] },
        async deleteSave(opts) { deletedSaves.push(opts) },
      },
      install: {
        async stageInstanceFiles(opts) {
          staged.push(opts)
          return { files: opts.files, oldFiles: opts.oldFiles }
        },
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: {
        async getLogContent() { return '' },
        async getServerLogContent() { return '' },
        async removeLog(instancePath, name) { removedLogs.push({ instancePath, name }) },
        async removeCrashReport(instancePath, name) { removedCrashes.push({ instancePath, name }) },
      },
      commands: { async dispatch() { return undefined } },
    }
    const port = createServiceLauncherPort(services)

    const modRm = await port.vfsRm!({ path: 'mods/sodium.jar', changesRoot: '/tmp/changes' })
    expect(modRm.staged).toBe(true)
    expect(modRm.removed).toBe('mods/sodium.jar')
    expect(staged).toHaveLength(1)

    const saveRm = await port.vfsRm!({ path: 'saves/World1', changesRoot: '/tmp/changes' })
    expect(saveRm).toEqual({ deleted: true, path: 'saves/World1' })
    expect(deletedSaves).toEqual([{ saveName: 'World1', instancePath: '/inst' }])

    const logRm = await port.vfsRm!({ path: 'logs/latest.log', changesRoot: '/tmp/changes' })
    expect(logRm).toEqual({ deleted: true, path: 'logs/latest.log' })
    expect(removedLogs).toEqual([{ instancePath: '/inst', name: 'latest.log' }])

    const crashRm = await port.vfsRm!({ path: 'crash-reports/crash-1.txt', changesRoot: '/tmp/changes' })
    expect(crashRm).toEqual({ deleted: true, path: 'crash-reports/crash-1.txt' })
    expect(removedCrashes).toEqual([{ instancePath: '/inst', name: 'crash-1.txt' }])

    await expect(
      port.vfsRm!({ path: 'instance.json', changesRoot: '/tmp/changes' }),
    ).rejects.toThrow(/Invalid removal path|Refusing/)
  })

  test('stageMarket replaces older installed versions of the same Modrinth/CurseForge mod via oldFiles', async () => {
    const stagedCalls: Array<{ path: string; oldFiles: unknown[]; files: unknown[] }> = []
    let manifestFiles: Array<{ path: string; modrinth?: { projectId: string; versionId: string } }> = []
    let manifestOldFiles: Array<{ path: string }> = []
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            instances: [{ path: '/inst', name: 'Main' }],
            all: { '/inst': { runtime: { minecraft: '1.21.1', fabricLoader: '0.16.0' } } },
          }
        },
        async createInstance() { return '/inst' },
      },
      dependencies: {
        async plan() {
          return {
            provider: 'modrinth',
            context: { minecraft: '1.21.1', loaders: ['fabric'] },
            root: {
              ref: 'modrinth:AANobbMI@v2',
              projectId: 'AANobbMI',
              versionId: 'v2',
              versionNumber: '0.6.0',
              state: 'missing',
            },
            dependencies: [],
            blocked: [],
            truncated: false,
            install: [{ ref: 'modrinth:AANobbMI@v2', versionId: 'v2', role: 'root' }],
          }
        },
      },
      mods: {
        async installToServer() {},
        async getInstalledMods() {
          return [
            {
              fileName: 'sodium-0.5.0.jar',
              hash: 'oldsha1',
              size: 1234,
              enabled: true,
              metadata: { modrinth: { projectId: 'AANobbMI', versionId: 'v1' } },
            },
          ]
        },
      },
      install: {
        async stageInstanceFiles(opts) {
          stagedCalls.push(opts)
          manifestOldFiles = (opts.oldFiles as Array<{ path: string }>).map((f) => ({ path: f.path }))
        },
        async getInstanceInstallManifest() {
          return { files: manifestFiles, oldFiles: manifestOldFiles }
        },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: {
        async dispatch(id) {
          if (id === 'mod.install') {
            manifestFiles = [{ path: 'mods/sodium-0.6.0.jar', modrinth: { projectId: 'AANobbMI', versionId: 'v2' } }]
          }
        },
      },
    }

    const port = createServiceLauncherPort(services)
    const res = await port.stageMarket({
      instanceId: asInstanceId('/inst'),
      ref: 'modrinth:AANobbMI@v2',
    })
    expect(res.staged).toBe(true)
    expect(res.files).toEqual(['mods/sodium-0.6.0.jar'])
    expect(res.oldFiles).toEqual(['mods/sodium-0.5.0.jar'])
    expect(res.guidance).toContain('install_apply')
    expect(stagedCalls).toHaveLength(1)
    expect(stagedCalls[0].oldFiles).toEqual([
      { path: 'mods/sodium-0.5.0.jar', hashes: { sha1: 'oldsha1' }, size: 1234 },
    ])
  })

  test('waitForGame resolves on minecraft-exit and cleans up listeners on both exit and timeout', async () => {
    const listeners = new Set<(payload: { pid: number; launchId?: string; code?: number; signal?: string }) => void>()
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() { return { instances: [], all: {} } },
        async createInstance() { return '/inst' },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      processes: {
        async kill() {},
        async getGameProcesses() { return [] },
        async getGameProcess(pid) {
          return { pid, launchId: 'launch-1', side: 'client', ready: true, options: { gameDirectory: '/inst' } }
        },
        on(_event, listener) {
          listeners.add(listener)
        },
        removeListener(_event, listener) {
          listeners.delete(listener)
        },
      },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)

    // 1. Timeout path cleans up listener
    const timedOut = await port.waitForGame!({ pid: 42, timeoutMs: 10 })
    expect(timedOut).toMatchObject({ ok: true, pid: 42, exited: false, timedOut: true })
    expect(listeners.size).toBe(0)

    // 2. Exit event path resolves and cleans up listener
    const waitPromise = port.waitForGame!({ pid: 42, timeoutMs: 5000 })
    await new Promise((r) => setTimeout(r, 10))
    expect(listeners.size).toBe(1)
    for (const fn of listeners) fn({ pid: 42, launchId: 'launch-1', code: 0 })
    const exited = await waitPromise
    expect(exited).toMatchObject({ ok: true, pid: 42, exited: true, code: 0 })
    expect(listeners.size).toBe(0)
  })

  test('Wave 2B: java_diagnose and java_install resolve compatibility and install target Java', async () => {
    const installedRequests: Array<{ type: 'java'; target: { majorVersion: number; component: string } }> = []
    let refreshed = false
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            path: '/inst/mc21',
            instances: [{ path: '/inst/mc21', name: 'MC 1.21.1', runtime: { minecraft: '1.21.1' }, version: '1.21.1' }],
            all: {
              '/inst/mc21': { name: 'MC 1.21.1', runtime: { minecraft: '1.21.1' }, version: '1.21.1' },
            },
          }
        },
        async createInstance() { return '/inst/mc21' },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst/mc21' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
        async installJava(req) {
          installedRequests.push(req)
          return { path: '/jre/21/bin/java', version: '21.0.5', majorVersion: req.target.majorVersion }
        },
      },
      localVersions: {
        async getLocalVersions() {
          return { local: [{ id: '1.21.1', minecraft: '1.21.1' }] }
        },
        async resolveLocalVersion(id) {
          return { id, minecraftVersion: '1.21.1', javaVersion: { majorVersion: 21, component: 'java-runtime-delta' } }
        },
      },
      java: {
        async getJavaState() {
          return {
            all: [{ path: '/usr/bin/java17', version: '17.0.10', majorVersion: 17, valid: true }],
          }
        },
        async refreshLocalJava() {
          refreshed = true
        },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)
    const diag = await port.diagnoseJava!({})
    expect(diag).toMatchObject({
      available: true,
      issue: 'missing',
      noJavaFound: false,
      requiredMajorVersion: 21,
      selectedJava: null,
    })

    const installed = await port.installJava!({})
    expect(installedRequests).toEqual([{ type: 'java', target: { majorVersion: 21, component: 'java-runtime-delta' } }])
    expect(refreshed).toBe(true)
    expect(installed).toMatchObject({
      ok: true,
      sourcePreference: 'globalPreferredJavaVendor',
      requiredMajorVersion: 21,
      path: '/jre/21/bin/java',
      version: '21.0.5',
      majorVersion: 21,
    })
  })

  test('Wave 2B: instance_diagnose and instance_repair diagnose issues and repair version', async () => {
    let repaired = false
    const edited: Array<{ instancePath: string; version?: string }> = []
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            path: '/inst/mc',
            instances: [{ path: '/inst/mc', name: 'MC', runtime: { minecraft: '1.21.1' }, version: '' }],
            all: {
              '/inst/mc': { name: 'MC', runtime: { minecraft: '1.21.1' }, version: '' },
            },
          }
        },
        async createInstance() { return '/inst/mc' },
        async editInstance(opts) {
          edited.push({ instancePath: opts.instancePath, version: opts.version })
        },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst/mc' } } },
      versions: {
        async installInstance() {
          repaired = true
          return { version: '1.21.1-fabric' }
        },
        async install() { return '1.21.1' },
        async diagnose() {
          return repaired
            ? { libraries: [], assets: [] }
            : { libraries: [{ name: 'lib1' }], assets: [{ name: 'a1' }, { name: 'a2' }] }
        },
      },
      localVersions: {
        async getLocalVersions() {
          return { local: [{ id: '1.21.1', minecraft: '1.21.1' }] }
        },
        async resolveLocalVersion(id) {
          return { id, minecraftVersion: '1.21.1', javaVersion: { majorVersion: 21, component: 'java-runtime-delta' } }
        },
      },
      java: {
        async getJavaState() {
          return { all: [{ path: '/jre/21/bin/java', version: '21.0.5', majorVersion: 21, valid: true }] }
        },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)
    const before = await port.diagnoseInstance!({})
    expect(before).toMatchObject({
      available: true,
      healthy: false,
      counts: { libraries: 1, assets: 2 },
    })

    const repair = await port.repairInstance!({})
    expect(repair).toMatchObject({
      ok: true,
      before: { healthy: false },
      after: { healthy: true, counts: { libraries: 0, assets: 0 } },
    })
    expect(edited).toEqual([{ instancePath: '/inst/mc', version: '1.21.1-fabric' }])
  })

  test('Wave 2B: mod_dependencies_check and stateless mod_dependencies_install stage missing deps', async () => {
    const stagedCalls: Array<{ path: string; oldFiles: unknown[]; files: unknown[] }> = []
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            path: '/inst/modded',
            instances: [{ path: '/inst/modded', name: 'Modded', runtime: { minecraft: '1.21.1', fabricLoader: '0.16.14' } }],
            all: { '/inst/modded': { name: 'Modded', runtime: { minecraft: '1.21.1', fabricLoader: '0.16.14' } } },
          }
        },
        async createInstance() { return '/inst/modded' },
      },
      install: {
        async stageInstanceFiles(opts) {
          stagedCalls.push(opts)
          return { files: opts.files }
        },
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst/modded' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      mods: {
        async installToServer() {},
        async getInstalledMods() {
          return [
            {
              fileName: 'sodium-0.6.0.jar',
              path: '/inst/modded/mods/sodium-0.6.0.jar',
              hash: 'sha1-sodium',
              enabled: true,
              name: 'Sodium',
              metadata: { modrinth: { projectId: 'AANobbMI', versionId: 'v-sodium' } },
            },
          ]
        },
      },
      catalog: {
        async searchProjects() { return { hits: [], offset: 0, limit: 10, total_hits: 0 } },
        async getProjectVersions() { return [] },
        async getProjectVersionsByHash() {
          return {
            'sha1-sodium': {
              project_id: 'AANobbMI',
              dependencies: [{ project_id: 'P7dR8mSH', version_id: 'v-fapi', dependency_type: 'required' }],
            },
          }
        },
        async getProjectVersionsById() {
          return [
            {
              id: 'v-fapi',
              project_id: 'P7dR8mSH',
              version_number: '0.100.0',
              files: [{ filename: 'fabric-api-0.100.0.jar', primary: true, hashes: { sha1: 'sha1-fapi' } }],
            },
          ]
        },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)
    const checked = await port.checkModDependencies!({})
    expect(checked).toEqual({
      missing: [{ file: 'mods/fabric-api-0.100.0.jar', requiredBy: 'Sodium' }],
    })

    const staged = await port.installModDependencies!({})
    expect(staged).toMatchObject({
      staged: 1,
      files: ['mods/fabric-api-0.100.0.jar'],
    })
    expect(stagedCalls).toHaveLength(1)
  })

  test('Wave 2B: mod_unused_scan identifies unused library mods only', async () => {
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            path: '/inst/libs',
            instances: [{ path: '/inst/libs', name: 'Libs', runtime: { minecraft: '1.21.1', fabricLoader: '0.16.14' } }],
            all: { '/inst/libs': { name: 'Libs', runtime: { minecraft: '1.21.1', fabricLoader: '0.16.14' } } },
          }
        },
        async createInstance() { return '/inst/libs' },
      },
      install: {
        async stageInstanceFiles() {},
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst/libs' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      mods: {
        async installToServer() {},
        async getInstalledMods() {
          return [
            {
              fileName: 'cloth-config.jar',
              path: '/inst/libs/mods/cloth-config.jar',
              hash: 'h1',
              enabled: true,
              metadata: {
                fabric: { id: 'cloth-config', version: '1.0.0' },
                modrinth: { projectId: 'cloth-proj' },
              },
            },
            {
              fileName: 'sodium.jar',
              path: '/inst/libs/mods/sodium.jar',
              hash: 'h2',
              enabled: true,
              metadata: {
                fabric: { id: 'sodium', version: '0.6.0' },
                modrinth: { projectId: 'sodium-proj' },
              },
            },
          ]
        },
      },
      catalog: {
        async searchProjects() { return { hits: [], offset: 0, limit: 10, total_hits: 0 } },
        async getProjectVersions() { return [] },
        async getProjects() {
          return [
            { id: 'cloth-proj', categories: ['library'] },
            { id: 'sodium-proj', categories: ['optimization'] },
          ]
        },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)
    const scanned = await port.scanUnusedMods!({})
    expect(scanned).toEqual({
      unused: [{ path: 'mods/cloth-config.jar' }],
    })
  })

  test('Wave 2B: mod_update_check fixes CurseForge skipVersion and mod_update_stage reuses cache or recomputes statelessly', async () => {
    let cfModFilesCalls = 0
    const stagedCalls: Array<{ path: string; oldFiles: unknown[]; files: unknown[] }> = []
    const services: XmclControlServices = {
      instances: {
        async getSharedInstancesState() {
          return {
            path: '/inst/up',
            instances: [{ path: '/inst/up', name: 'Up', runtime: { minecraft: '1.21.1', forge: '51.0.0' } }],
            all: { '/inst/up': { name: 'Up', runtime: { minecraft: '1.21.1', forge: '51.0.0' } } },
          }
        },
        async createInstance() { return '/inst/up' },
      },
      install: {
        async stageInstanceFiles(opts) {
          stagedCalls.push(opts)
          return { files: opts.files }
        },
        async getInstanceInstallManifest() { return undefined },
        async applyInstanceInstallManifest() {},
      },
      modpack: { async importModpack() { return { instancePath: '/inst/up' } } },
      versions: {
        async installInstance() { return { version: '1.21.1' } },
        async install() { return '1.21.1' },
      },
      mods: {
        async installToServer() {},
        async getInstalledMods() {
          return [
            {
              fileName: 'jei-old.jar',
              path: '/inst/up/mods/jei-old.jar',
              hash: 'sha1-jei-old',
              size: 100,
              enabled: true,
              name: 'JEI',
              version: '19.0.0',
              metadata: { curseforge: { projectId: 238222, fileId: 1001 } },
            },
            {
              fileName: 'legacy-mod.jar',
              path: '/inst/up/mods/legacy-mod.jar',
              hash: 'sha1-legacy',
              size: 200,
              enabled: true,
              name: 'LegacyMod',
              version: '1.0.0',
              metadata: { curseforge: { projectId: 999999, fileId: 2001 } },
            },
          ]
        },
      },
      curseforge: {
        hasApiKey: () => true,
        async searchMods() { return { data: [] } },
        async getFiles() {
          return [
            { id: 1001, modId: 238222, gameVersions: ['1.21.1'] },
            { id: 2001, modId: 999999, gameVersions: ['1.20.1'] },
          ]
        },
        async getModFiles(opts) {
          cfModFilesCalls++
          if (opts.modId === 238222) {
            return {
              data: [
                {
                  id: 1002,
                  modId: 238222,
                  fileName: 'jei-new.jar',
                  displayName: 'JEI 19.1.0',
                  gameVersions: ['1.21.1'],
                  releaseType: 1,
                  fileDate: '2025-01-01T00:00:00Z',
                  hashes: [{ algo: 1, value: 'sha1-jei-new' }],
                  fileLength: 150,
                } as never,
              ],
            }
          }
          return { data: [] }
        },
      },
      processes: { async kill() {}, async getGameProcesses() { return [] } },
      logs: { async getLogContent() { return '' }, async getServerLogContent() { return '' } },
      commands: { async dispatch() { return undefined } },
    }

    const port = createServiceLauncherPort(services)
    const checked = await port.checkModUpdates!({ policy: 'curseforgeOnly', skipVersion: true })
    // legacy-mod (fileId 2001, modId 999999) was skipped because its file targeted 1.20.1, not 1.21.1
    expect(checked).toEqual({
      updates: [{ mod: 'JEI', from: '19.0.0', to: 'JEI 19.1.0', source: 'curseforge' }],
    })
    expect(cfModFilesCalls).toBe(1)

    // Subsequent stage with no explicit options reuses cached plans without re-fetching
    const staged = await port.stageModUpdates!({})
    expect(cfModFilesCalls).toBe(1)
    expect(staged).toMatchObject({
      staged: 1,
      mods: ['JEI'],
    })
    expect(stagedCalls).toHaveLength(1)

    // Stateless fallback after cache was cleared recomputes fresh
    const stagedAgain = await port.stageModUpdates!({ policy: 'curseforgeOnly', skipVersion: true })
    expect(cfModFilesCalls).toBe(2)
    expect(stagedAgain).toMatchObject({
      staged: 1,
      mods: ['JEI'],
    })
  })
})
