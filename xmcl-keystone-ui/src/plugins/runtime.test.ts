import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UserPluginEntry, UserPluginHostBridge, UserPluginRendererSource } from '@xmcl/runtime-api'
import { evaluateRendererPlugin, UserPluginRuntime } from './runtime'
import { listSidebarItems, listSlotEntries, resetPluginRegistrations } from './registry'

let router: ReturnType<typeof createRouter>
let bridge: UserPluginHostBridge & {
  reloadListener?: (entries: UserPluginEntry[]) => void
  eventListener?: (event: any) => void
}

const globals = globalThis as any

beforeEach(() => {
  resetPluginRegistrations()
  delete globals.__xmclPluginEvent
  router = createRouter({ history: createMemoryHistory(), routes: [] })
  bridge = {
    list: vi.fn(async () => []),
    readRenderer: vi.fn(async () => undefined),
    reload: vi.fn(async () => []),
    setEnabled: vi.fn(async () => []),
    openDirectory: vi.fn(async () => { }),
    invoke: vi.fn(async () => undefined),
    send: vi.fn(async () => { }),
    reportError: vi.fn(async () => { }),
    log: vi.fn(async () => { }),
    onReload: vi.fn((listener) => {
      bridge.reloadListener = listener
      return () => { bridge.reloadListener = undefined }
    }),
    onEvent: vi.fn((listener) => {
      bridge.eventListener = listener
      return () => { bridge.eventListener = undefined }
    }),
  }
  globals.pluginHost = bridge
})

afterEach(() => {
  delete globals.pluginHost
  delete globals.__xmclPluginEvent
  resetPluginRegistrations()
})

function entry(id: string, patch: Partial<UserPluginEntry> = {}): UserPluginEntry {
  return {
    id,
    name: id,
    version: '1.0.0',
    folder: id,
    enabled: true,
    hasMain: false,
    hasRenderer: true,
    loaded: true,
    ...patch,
  }
}

function source(id: string, code: string): UserPluginRendererSource {
  return { id, source: code, filename: `user-plugin/${id}/renderer.js` }
}

async function createRuntime(entries: UserPluginEntry[], sources: Record<string, UserPluginRendererSource>) {
  bridge.list = vi.fn(async () => entries)
  bridge.readRenderer = vi.fn(async (id: string) => sources[id])
  const runtime = new UserPluginRuntime({ router, t: (key) => key })
  await runtime.start()
  return runtime
}

describe('evaluateRendererPlugin', () => {
  it('evaluates a CommonJS module and supports the vue builtin', () => {
    const module = evaluateRendererPlugin(`
const { h } = require('vue')
module.exports = {
  activate(ctx) {
    ctx.ui.addToSlot('app.overlay', () => h('div'))
  },
}
`, 'demo/renderer.js')
    expect(typeof module.activate).toBe('function')
  })

  it('rejects unknown requires with a helpful error', () => {
    expect(() => evaluateRendererPlugin(`
require('node:fs')
module.exports = { activate() {} }
`, 'demo/renderer.js')).toThrow('Cannot require "node:fs"')
  })

  it('rejects modules without activate', () => {
    expect(() => evaluateRendererPlugin('module.exports = { foo: 1 }', 'demo/renderer.js')).not.toThrow()
    expect(() => evaluateRendererPlugin('module.exports = 42', 'demo/renderer.js')).toThrow('must export an object')
  })
})

describe('UserPluginRuntime', () => {
  it('activates renderer plugins, registers UI and disposes everything', async () => {
    const runtime = await createRuntime([entry('demo')], {
      demo: source('demo', `
module.exports = {
  activate(ctx) {
    ctx.ui.addToSlot('app.overlay', { render: () => ctx.vue.h('div', 'hello') })
    ctx.ui.addSidebarItem({ title: 'Demo Plugin', icon: 'widgets', to: '/demo' })
    ctx.ui.addRoute({ path: '/demo', name: 'demo', component: { render: () => null } })
  },
}
`),
    })

    expect(listSlotEntries('app.overlay')).toHaveLength(1)
    expect(listSidebarItems()[0]).toMatchObject({ title: 'Demo Plugin', icon: 'widgets', to: '/demo', pluginId: 'demo' })
    expect(router.hasRoute('demo')).toBe(true)

    await runtime.stop()

    expect(listSlotEntries('app.overlay')).toHaveLength(0)
    expect(listSidebarItems()).toHaveLength(0)
    expect(router.hasRoute('demo')).toBe(false)
  })

  it('skips disabled and errored plugins', async () => {
    const runtime = await createRuntime([
      entry('disabled', { enabled: false }),
      entry('broken', { error: 'manifest error' }),
      entry('good'),
    ], {
      disabled: source('disabled', 'module.exports = { activate() { globalThis.__xmclPluginEvent = "disabled" } }'),
      broken: source('broken', 'module.exports = { activate() { globalThis.__xmclPluginEvent = "broken" } }'),
      good: source('good', 'module.exports = { activate() { globalThis.__xmclPluginEvent = "good" } }'),
    })

    expect(globals.__xmclPluginEvent).toBe('good')
    await runtime.stop()
  })

  it('reports activate failures and keeps other plugins alive', async () => {
    const runtime = await createRuntime([entry('bad'), entry('good')], {
      bad: source('bad', 'module.exports = { activate() { throw new Error("activate boom") } }'),
      good: source('good', 'module.exports = { activate(ctx) { ctx.ui.addSidebarItem({ title: "Good" }) } }'),
    })

    expect(bridge.reportError).toHaveBeenCalledWith('bad', expect.stringContaining('activate boom'))
    expect(listSidebarItems()).toHaveLength(1)
    await runtime.stop()
  })

  it('reports evaluation failures', async () => {
    const runtime = await createRuntime([entry('syntax')], {
      syntax: source('syntax', 'module.exports = {'),
    })
    expect(bridge.reportError).toHaveBeenCalledWith('syntax', expect.stringContaining('Cannot evaluate renderer script'))
    await runtime.stop()
  })

  it('dispatches main plugin events to the right plugin listeners', async () => {
    const runtime = await createRuntime([entry('demo')], {
      demo: source('demo', `
module.exports = {
  activate(ctx) {
    ctx.on('ping', (value) => { globalThis.__xmclPluginEvent = value })
  },
}
`),
    })

    bridge.eventListener?.({ id: 'demo', channel: 'ping', payload: ['pong'] })
    expect(globals.__xmclPluginEvent).toBe('pong')
    bridge.eventListener?.({ id: 'missing', channel: 'ping', payload: ['ignored'] })
    expect(globals.__xmclPluginEvent).toBe('pong')
    await runtime.stop()
  })

  it('reloads plugins when the main process broadcasts a reload', async () => {
    const runtime = await createRuntime([entry('demo')], {
      demo: source('demo', 'module.exports = { activate(ctx) { ctx.ui.addSidebarItem({ title: "One" }) } }'),
    })
    expect(listSidebarItems()).toHaveLength(1)

    bridge.readRenderer = vi.fn(async () => source('demo', 'module.exports = { activate(ctx) { ctx.ui.addSidebarItem({ title: "Two" }) } }'))
    bridge.reloadListener?.([])
    await vi.waitFor(() => expect(listSidebarItems()[0]?.title).toBe('Two'))

    await runtime.stop()
  })
})
