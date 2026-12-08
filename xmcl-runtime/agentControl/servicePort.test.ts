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
})
