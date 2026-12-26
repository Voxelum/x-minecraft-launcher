import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UserPluginHost } from './UserPluginHost'

let root: string
let pluginRoot: string

const globals = globalThis as any

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'xmcl-user-plugins-host-'))
  pluginRoot = join(root, 'plugins')
  await mkdir(pluginRoot, { recursive: true })
  delete globals.__xmclPluginHostTest
  delete globals.__xmclPluginServiceResult
})

afterEach(async () => {
  delete globals.__xmclPluginHostTest
  delete globals.__xmclPluginServiceResult
  await rm(root, { recursive: true, force: true })
})

function createFakeApp(serviceCall = vi.fn(async () => 'service-result')) {
  return {
    appDataPath: root,
    minecraftDataPath: root,
    platform: { os: 'linux', arch: 'x64', osRelease: '' },
    version: '1.2.3',
    getLogger: () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() }),
    registry: {
      get: vi.fn(async () => ({ call: serviceCall })),
    },
    controller: {
      broadcast: vi.fn(),
    },
    shell: {
      openDirectory: vi.fn(async () => true),
    },
  } as any
}

async function installPlugin(folder: string, manifest: any, files: Record<string, string> = {}) {
  const dir = join(pluginRoot, folder)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'plugin.json'), JSON.stringify(manifest, null, 2))
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(dir, name), content)
  }
  return dir
}

describe('UserPluginHost', () => {
  it('loads main plugin, dispatches ipc and messages', async () => {
    await installPlugin('demo', { name: 'Demo', main: 'main.js' }, {
      'main.js': `
module.exports = {
  activate(ctx) {
    globalThis.__xmclPluginHostTest = {
      id: ctx.id,
      name: ctx.name,
      version: ctx.app.version,
      dataDir: ctx.dataDir,
    }
    ctx.ipc.handle('double', (value) => value * 2)
    ctx.onMessage((channel, payload) => {
      globalThis.__xmclPluginHostTest.message = [channel, ...payload]
    })
    return () => { globalThis.__xmclPluginHostTest.disposed = true }
  },
  deactivate() { globalThis.__xmclPluginHostTest.deactivated = true },
}
`,
    })

    const app = createFakeApp()
    const host = new UserPluginHost(app, pluginRoot)
    await host.initialize()

    const [entry] = host.list()
    expect(entry).toMatchObject({ id: 'demo', name: 'Demo', enabled: true, hasMain: true, loaded: true })
    expect(host.list()[0].error).toBeUndefined()

    expect(await host.invoke('demo', 'double', 21)).toBe(42)
    expect(globals.__xmclPluginHostTest).toMatchObject({
      id: 'demo',
      name: 'Demo',
      version: '1.2.3',
    })
    expect(globals.__xmclPluginHostTest.dataDir).toContain(join('plugin-data', 'demo'))

    await host.send('demo', 'hello', 'world')
    expect(globals.__xmclPluginHostTest.message).toEqual(['hello', 'world'])

    await host.setEnabled('demo', false)
    expect(host.list()[0]).toMatchObject({ enabled: false, loaded: false })
    expect(globals.__xmclPluginHostTest.disposed).toBe(true)
    expect(globals.__xmclPluginHostTest.deactivated).toBe(true)

    await host.dispose()
  })

  it('exposes launcher services to main plugins', async () => {
    const serviceCall = vi.fn(async (..._args: any[]) => 'from-service')
    await installPlugin('service', { main: 'main.js' }, {
      'main.js': `
module.exports = {
  async activate(ctx) {
    globalThis.__xmclPluginServiceResult = await ctx.services.call('BaseService', 'getSettings', 1)
  },
}
`,
    })

    const host = new UserPluginHost(createFakeApp(serviceCall), pluginRoot)
    await host.initialize()
    expect(globals.__xmclPluginServiceResult).toBe('from-service')
    expect(serviceCall).toHaveBeenCalledWith('BaseService', 'getSettings', 1)
    await host.dispose()
  })

  it('surfaces main plugin load errors without breaking other plugins', async () => {
    await installPlugin('bad', { main: 'main.js' }, {
      'main.js': 'throw new Error("bad plugin boom")',
    })
    await installPlugin('good', { main: 'main.js' }, {
      'main.js': 'module.exports = { activate() {} }',
    })

    const host = new UserPluginHost(createFakeApp(), pluginRoot)
    await host.initialize()

    const entries = host.list()
    const bad = entries.find((entry) => entry.id === 'bad')!
    const good = entries.find((entry) => entry.id === 'good')!
    expect(bad.loaded).toBe(false)
    expect(bad.error).toContain('bad plugin boom')
    expect(good.loaded).toBe(true)
    await host.dispose()
  })

  it('serves renderer source only for enabled plugins', async () => {
    await installPlugin('ui', { renderer: 'renderer.js' }, {
      'renderer.js': 'module.exports = { activate() {} }',
    })
    await installPlugin('off', { renderer: 'renderer.js' }, {
      'renderer.js': 'module.exports = {}',
      '.disabled': '',
    })

    const host = new UserPluginHost(createFakeApp(), pluginRoot)
    await host.initialize()

    const source = await host.readRenderer('ui')
    expect(source?.source).toContain('module.exports')
    expect(source?.filename).toBe('user-plugin/ui/renderer.js')
    expect(source?.filename).not.toContain(root)
    expect(await host.readRenderer('off')).toBeUndefined()
    expect(await host.readRenderer('missing')).toBeUndefined()
    await host.dispose()
  })

  it('reports renderer errors in the list', async () => {
    await installPlugin('ui', { renderer: 'renderer.js' }, {
      'renderer.js': 'module.exports = {}',
    })
    const app = createFakeApp()
    const host = new UserPluginHost(app, pluginRoot)
    await host.initialize()

    host.reportError('ui', 'renderer exploded')
    expect(host.list()[0].error).toBe('renderer exploded')
    expect(app.controller.broadcast).toHaveBeenCalledWith('user-plugin:reload', expect.any(Array))
    await host.dispose()
  })

  it('rejects unknown plugin toggles', async () => {
    const host = new UserPluginHost(createFakeApp(), pluginRoot)
    await host.initialize()
    await expect(host.setEnabled('missing', true)).rejects.toThrow('not installed')
    await host.dispose()
  })
})
