import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import * as vue from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import { ModuleKind, transpileModule } from 'typescript'
import * as three from 'three'
import { VantaBase } from '../util/vantaBase'
import { isWebGLContextCreationError } from '../util/webgl'

const contextError = () => new Error('Error creating WebGL context.')
const createRenderer = vi.hoisted(() => vi.fn())
vi.mock('three', async (importOriginal) => ({
  ...await importOriginal<typeof import('three')>(),
  WebGLRenderer: class {
    constructor() { return createRenderer() }
  },
}))

class ElementNode extends EventTarget {
  parentNode: ElementNode | null = null
  children: ElementNode[] = []
  style = {}
  classList = { add: vi.fn() }
  props: Record<string, unknown> = {}
  text = ''
  offsetWidth = 1200
  offsetHeight = 720
  constructor(readonly tag: string) { super() }
  get childNodes() { return this.children }
  getBoundingClientRect() { return { top: 0 } }
  appendChild(node: ElementNode) { node.remove(); node.parentNode = this; this.children.push(node) }
  removeChild(node: ElementNode) { node.remove() }
  remove() {
    if (!this.parentNode) return
    this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1)
    this.parentNode = null
  }
}

const host = vue.createRenderer<ElementNode, ElementNode>({
  createElement: tag => new ElementNode(tag),
  createText: text => Object.assign(new ElementNode('#text'), { text }),
  createComment: () => new ElementNode('#comment'),
  insert: (node, parent) => parent.appendChild(node),
  remove: node => node.remove(),
  setText: (node, text) => { node.text = text },
  setElementText: (node, text) => { node.text = text },
  parentNode: node => node.parentNode,
  nextSibling: node => node.parentNode?.children[node.parentNode.children.indexOf(node) + 1] ?? null,
  patchProp: (node, key, _, value) => { node.props[key] = value },
})

// Compile the real templates and run their hooks without a browser dependency.
function loadComponent(path: string, stubs: Record<string, unknown> = {}) {
  const { descriptor } = parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
  const script = compileScript(descriptor, { id: path, inlineTemplate: true })
  const compiled = transpileModule(script.content, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText
  const result = {} as { default: vue.Component }
  const dependencies = { vue, three, '@/util/webgl': { isWebGLContextCreationError }, ...stubs }
  const load = (id: keyof typeof dependencies) => {
    if (id in dependencies) return dependencies[id]
    throw new Error(`Unexpected dependency ${id}`)
  }
  const { ref, computed, reactive, onMounted, onBeforeUnmount, onUnmounted, watch } = vue
  const autoImports = { ref, computed, reactive, onMounted, onBeforeUnmount, onUnmounted, watch, useI18n: () => ({ t: (key: string) => key }) }
  new Function('require', 'exports', ...Object.keys(autoImports), compiled)(load, result, ...Object.values(autoImports))
  return result.default
}

function mount(component: vue.Component, props: Record<string, unknown> = {}) {
  const state = vue.reactive(props)
  const root = new ElementNode('root')
  const app = host.createApp({ render: () => vue.h(component, { ...state }) })
  const errors = vi.fn()
  app.config.errorHandler = errors
  app.component('v-icon', { render: () => vue.h('icon') })
  app.component('v-progress-circular', { render: () => vue.h('progress') })
  app.mount(root)
  return { app, root, state, errors }
}

const frames = new Map<number, FrameRequestCallback>()
let windowMock: ReturnType<typeof mockWindow>
function mockWindow() {
  let nextFrame = 0
  const events = new EventTarget()
  return {
    addEventListener: vi.fn(events.addEventListener.bind(events)),
    removeEventListener: vi.fn(events.removeEventListener.bind(events)),
    requestAnimationFrame: vi.fn((callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame }),
    cancelAnimationFrame: vi.fn((id: number) => { frames.delete(id) }),
    devicePixelRatio: 1,
    innerWidth: 1200,
    innerHeight: 720,
    pageYOffset: 1,
  }
}

beforeEach(() => {
  frames.clear()
  windowMock = mockWindow()
  vi.stubGlobal('window', windowMock)
  vi.stubGlobal('HTMLElement', ElementNode)
  vi.stubGlobal('getComputedStyle', () => ({ position: 'relative' }))
  vi.stubGlobal('requestAnimationFrame', windowMock.requestAnimationFrame)
  vi.stubGlobal('cancelAnimationFrame', windowMock.cancelAnimationFrame)
  createRenderer.mockReset().mockImplementation(() => { throw contextError() })
})

afterEach(() => vi.unstubAllGlobals())

describe('WebGL unavailable in renderer components', () => {
  test('SkinView replaces the failed canvas with a sized drop target; updates and unmount are safe', async () => {
    const SkinView = loadComponent('./SkinView.vue', {
      skinview3d: {
        SkinViewer: class { constructor() { createRenderer() } },
        IdleAnimation: class {}, WalkingAnimation: class {}, RunningAnimation: class {},
      },
    })
    const onDrop = vi.fn()
    const { app, root, state, errors } = mount(SkinView, { skin: 'before.png', onDrop })
    await vue.nextTick()
    const fallback = root.children.at(-1)!
    expect(fallback.tag).toBe('div')
    expect(fallback.props.style).toEqual({ width: '210px', height: '400px' })
    const drop = new Event('drop')
    ;(fallback.props.onDrop as (event: Event) => void)(drop)
    expect(onDrop).toHaveBeenCalledWith(drop)
    Object.assign(state, { skin: 'after.png', cape: 'cape.png', paused: true, slim: true, name: 'Alex', animation: 'walking' })
    await vue.nextTick()
    app.unmount()
    expect(createRenderer).toHaveBeenCalledTimes(1)
    expect(errors).not.toHaveBeenCalled()
  })

  test.each([false, true])('Halo leaves no active effect on unmount (WebGL available: %s)', async available => {
    const fakeRenderer = {
      domElement: new ElementNode('canvas'),
      dispose: vi.fn(), render: vi.fn(), setSize: vi.fn(), setPixelRatio: vi.fn(),
      setClearColor: vi.fn(), setRenderTarget: vi.fn(), clear: vi.fn(),
    }
    if (available) createRenderer.mockReturnValue(fakeRenderer)
    const { default: initHalo } = await import('./halo')
    const isDark = vue.ref(true)
    const component = loadComponent('./Halo.vue', {
      './halo': { __esModule: true, default: initHalo },
      '@/util/inject': { injection: () => ({ isDark }) },
      '@/composables/theme': {},
    })
    const { app, root, errors } = mount(component)
    const el = root.children[0]
    expect(el.children.map(node => node.tag)).toEqual(available ? ['canvas'] : [])
    if (!available) {
      expect(windowMock.addEventListener).not.toHaveBeenCalled()
      expect(windowMock.requestAnimationFrame).not.toHaveBeenCalled()
    }
    isDark.value = false
    await vue.nextTick()
    app.unmount()
    expect(el.children).toEqual([])
    for (const listener of windowMock.addEventListener.mock.calls) {
      expect(windowMock.removeEventListener).toHaveBeenCalledWith(...listener)
    }
    expect(fakeRenderer.dispose).toHaveBeenCalledTimes(Number(available))
    const resizes = fakeRenderer.setSize.mock.calls.length
    // The animation frame is cancelled; Vanta's one-shot resize is now a no-op.
    expect(frames.size).toBe(available ? 1 : 0)
    const remainingFrame = frames.entries().next().value
    if (remainingFrame) {
      const [id, callback] = remainingFrame
      frames.delete(id)
      callback(16)
    }
    expect(frames.size).toBe(0)
    expect(fakeRenderer.setSize).toHaveBeenCalledTimes(resizes)
    expect(windowMock.requestAnimationFrame).toHaveBeenCalledTimes(available ? 2 : 0)
    expect(createRenderer).toHaveBeenCalledTimes(1)
    expect(errors).not.toHaveBeenCalled()
  })

  test('the local Vanta base falls back to its static color without installing handlers', () => {
    class Effect extends VantaBase {
      protected onUpdate() {}
      protected onMouseMove() {}
    }
    const effect = new Effect({ backgroundColor: 0 })
    const el = new ElementNode('div')
    expect(() => effect.mount(el as unknown as HTMLElement)).not.toThrow()
    expect(el.style).toEqual({ background: '#000000' })
    expect(el.children).toEqual([])
    expect(windowMock.addEventListener).not.toHaveBeenCalled()
    expect(windowMock.requestAnimationFrame).not.toHaveBeenCalled()
    expect(() => effect.dispose()).not.toThrow()
  })

  test('BlueprintPreview catches renderer construction and shows its existing error overlay', async () => {
    const loadBlockTexture = vi.fn()
    const component = loadComponent('../views/BlueprintPreview.vue', {
      '@/composables/service': { useService: () => ({}) },
      '@xmcl/runtime-api': {},
      '@/util/blockTexture': { loadBlockTexture },
    })
    const { app, root, errors } = mount(component, {
      instancePath: '/instance', fileName: 'sample.litematic',
      size: { x: 1, y: 1, z: 1 }, palette: [{ name: 'minecraft:stone' }], voxels: [0, 0, 0, 0],
    })
    await vue.nextTick()
    const children = root.children[0].children
    const canvas = children.find(node => node.props.class === 'blueprint-preview__canvas')
    const overlay = children.find(node => String(node.props.class).includes('blueprint-preview__overlay'))
    expect(canvas?.children).toEqual([])
    expect(overlay?.children.some(node => node.text === contextError().message)).toBe(true)
    expect(windowMock.requestAnimationFrame).not.toHaveBeenCalled()
    expect(loadBlockTexture).not.toHaveBeenCalled()
    app.unmount()
    expect(errors).not.toHaveBeenCalled()
  })
})
