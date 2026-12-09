import { readFileSync } from 'node:fs'
import { compileScript, parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { afterEach, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

const source = readFileSync(new URL('./Halo.vue', import.meta.url), 'utf8')
const script = compileScript(parse(source).descriptor, { id: 'halo-test' })
const compiled = ts.transpileModule(script.content, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

afterEach(() => vi.unstubAllGlobals())

it('updates the theme and destroys the effect when the component unmounts', async () => {
  const isDark = Vue.ref(true)
  const effect = { setOptions: vi.fn(), destroy: vi.fn() }
  const initHalo = vi.fn(() => effect)
  let mount: () => void = () => { throw new Error('Missing mount hook') }
  let unmount: () => void = () => { throw new Error('Missing unmount hook') }
  let stopWatch = () => {}
  vi.stubGlobal('window', {})

  const modules: Record<string, unknown> = {
    vue: {
      defineComponent: (component: unknown) => component,
      ref: Vue.ref,
      watch: (source: Vue.Ref<boolean>, callback: (dark: boolean) => void) => {
        stopWatch = Vue.watch(source, callback)
      },
      onMounted: (hook: () => void) => { mount = hook },
      onBeforeUnmount: (hook: () => void) => { unmount = hook },
    },
    three: {},
    './halo': { default: initHalo },
    '@/util/inject': { injection: () => ({ isDark }) },
    '@/composables/theme': { kTheme: 'theme' },
  }
  const module = { exports: {} as { default: { setup: (props: object, context: object) => { halo: Vue.Ref<HTMLElement | null> } } } }
  new Function('require', 'module', 'exports', compiled)((id: string) => {
    if (!(id in modules)) throw new Error(`Unmocked dependency: ${id}`)
    return modules[id]
  }, module, module.exports)

  const { halo } = module.exports.default.setup({}, { expose: () => {} })
  const element = {} as HTMLElement
  halo.value = element
  mount()
  expect(initHalo).toHaveBeenCalledWith(element, 0)

  isDark.value = false
  await Vue.nextTick()
  expect(effect.setOptions).toHaveBeenCalledWith({ lightTheme: 1 })

  unmount()
  expect(effect.destroy).toHaveBeenCalledOnce()
  stopWatch()
})
