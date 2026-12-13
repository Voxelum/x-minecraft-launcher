import { readFileSync } from 'fs'
import * as Vue from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { evaluateRendererPlugin } from './runtime'

const source = readFileSync(
  new URL('../../../examples/user-plugins/home-banner/renderer.js', import.meta.url),
  'utf8',
)

function createContext() {
  const storage = new Map<string, any>()
  const addToSlot = vi.fn()
  const ctx = {
    id: 'home-banner',
    name: 'Home Banner',
    version: '1.0.0',
    vue: Vue,
    router: {},
    ui: {
      addToSlot,
      addRoute: vi.fn(),
      addSidebarItem: vi.fn(),
      addCss: vi.fn(),
      currentRoute: Vue.computed(() => ({})),
    },
    services: {
      call: vi.fn(),
      get: vi.fn(),
      on: vi.fn(),
    },
    plugins: {
      list: vi.fn(),
      reload: vi.fn(),
      setEnabled: vi.fn(),
      openDirectory: vi.fn(),
    },
    ipc: {
      invoke: vi.fn(async () => undefined),
    },
    send: vi.fn(),
    on: vi.fn(() => () => { }),
    storage: {
      get: (key: string, fallback?: any) => storage.has(key) ? storage.get(key) : fallback,
      set: vi.fn((key: string, value: any) => storage.set(key, value)),
      remove: vi.fn((key: string) => storage.delete(key)),
    },
    t: (key: string) => key,
    log: vi.fn(),
    logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
  }
  return { ctx: ctx as any, storage, addToSlot }
}

describe('home-banner example plugin', () => {
  it('registers a component in the home.page.before slot', () => {
    const { ctx, addToSlot } = createContext()
    const plugin = evaluateRendererPlugin(source, 'home-banner/renderer.js')

    plugin.activate?.(ctx)

    expect(addToSlot).toHaveBeenCalledTimes(1)
    const [slot, component, options] = addToSlot.mock.calls[0]
    expect(slot).toBe('home.page.before')
    expect(component).toMatchObject({ name: 'HomeBannerExample' })
    expect(options).toEqual({ id: 'home-banner', order: 1 })
    expect(ctx.logger.log).toHaveBeenCalledWith('home-banner activated')
  })

  it('renders the banner and dismisses it through its own logic', () => {
    const { ctx, addToSlot, storage } = createContext()
    const plugin = evaluateRendererPlugin(source, 'home-banner/renderer.js')
    plugin.activate?.(ctx)

    const component = addToSlot.mock.calls[0][1]
    const render = (component as any).setup()
    const vnode = render()

    expect(vnode.type).toBe('div')
    const button = vnode.children.find((child: any) => child.type === 'button')
    expect(button).toBeTruthy()

    button.props.onClick()

    expect(storage.get('dismissed')).toBe(true)
    expect(render()).toBeNull()
  })

  it('stays dismissed after a reload when storage says so', () => {
    const { ctx, addToSlot, storage } = createContext()
    storage.set('dismissed', true)
    const plugin = evaluateRendererPlugin(source, 'home-banner/renderer.js')
    plugin.activate?.(ctx)

    const component = addToSlot.mock.calls[0][1]
    const render = (component as any).setup()
    expect(render()).toBeNull()
  })
})
