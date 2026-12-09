import { readFileSync } from 'node:fs'
import { compileScript, parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { afterEach, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

const source = readFileSync(new URL('./Particles.vue', import.meta.url), 'utf8')
const script = compileScript(parse(source).descriptor, { id: 'particles-test' })
const compiled = ts.transpileModule(script.content, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

afterEach(() => vi.unstubAllGlobals())

it('updates the active particle effect and cleans up its listeners', async () => {
  let mount: () => void = () => { throw new Error('Missing mount hook') }
  let unmount: () => void = () => { throw new Error('Missing unmount hook') }
  const canvas = { dispatchEvent: vi.fn() }
  const destroy = vi.fn()
  const effect = {
    pJS: {
      canvas: { el: canvas },
      particles: {
        color: { value: '#dedede' },
        line_linked: { color: '#dedede', color_rgb_line: { r: 222, g: 222, b: 222 } },
        move: { enable: true },
        array: [{ color: { rgb: { r: 222, g: 222, b: 222 } } }],
      },
      interactivity: { events: { onclick: { mode: 'push' } } },
      fn: { vendors: { destroypJS: destroy } },
    },
  }
  const browser = {
    pJSDom: [ { pJS: { canvas: { el: {} } } } ],
    particlesJS: vi.fn(() => browser.pJSDom.push(effect)),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }
  class ElementStub {
    constructor(private interactive: boolean) {}
    closest() { return this.interactive ? this : null }
  }
  class MouseEventStub {
    constructor(public type: string, public options: object) {}
  }
  vi.stubGlobal('window', browser)
  vi.stubGlobal('Element', ElementStub)
  vi.stubGlobal('MouseEvent', MouseEventStub)
  const modules: Record<string, unknown> = {
    './particle': {},
    vue: {
      ...Vue,
      onMounted: (hook: () => void) => { mount = hook },
      onBeforeUnmount: (hook: () => void) => { unmount = hook },
    },
  }
  const module = { exports: {} as { default: { setup: (props: object, context: object) => {
    root: Vue.Ref<{ contains: (element: unknown) => boolean }>
    forwardPointer: (event: object) => void
  } } } }
  new Function('require', 'module', 'exports', compiled)((id: string) => {
    if (!(id in modules)) throw new Error(`Unmocked dependency: ${id}`)
    return modules[id]
  }, module, module.exports)

  const props = Vue.reactive({ color: '#dedede', linesColor: '#dedede', clickMode: 'push', moveEnabled: true })
  const scope = Vue.effectScope()
  try {
    const component = scope.run(() => module.exports.default.setup(props, { expose() {} }))!
    component.root.value = { contains: (element) => element === canvas }
    mount()
    await Vue.nextTick()
    await Vue.nextTick()

    props.clickMode = 'remove'
    props.color = '#404040'
    props.linesColor = '#404040'
    await Vue.nextTick()
    expect(effect.pJS.interactivity.events.onclick.mode).toBe('remove')
    expect(effect.pJS.particles.array[0].color.rgb).toEqual({ r: 64, g: 64, b: 64 })
    expect(effect.pJS.particles.line_linked.color_rgb_line).toEqual({ r: 64, g: 64, b: 64 })

    component.forwardPointer({ type: 'click', target: new ElementStub(false), clientX: 20, clientY: 30 })
    component.forwardPointer({ type: 'click', target: new ElementStub(true), clientX: 20, clientY: 30 })
    expect(canvas.dispatchEvent.mock.calls.map(([event]) => event.type)).toEqual(['mousemove', 'click'])

    unmount()
    expect(destroy).toHaveBeenCalledOnce()
    expect(browser.removeEventListener).toHaveBeenCalledTimes(3)
  } finally {
    scope.stop()
  }
})
