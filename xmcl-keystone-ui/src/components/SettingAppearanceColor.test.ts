import { readFileSync } from 'node:fs'
import { compileScript, parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { afterEach, expect, it, vi } from 'vitest'
import * as Vue from 'vue'
import { isParsableColor, parseColor, RGBtoHex } from 'vuetify/lib/util/colorUtils.js'
import { areColorsEqual } from '../util/colors'

const source = readFileSync(new URL('./SettingAppearanceColor.vue', import.meta.url), 'utf8')
const script = compileScript(parse(source).descriptor, { id: 'appearance-color-test', inlineTemplate: true })
const compiled = ts.transpileModule(script.content, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

afterEach(() => vi.unstubAllGlobals())

it('resets color and blur independently to the supplied defaults', () => {
  vi.stubGlobal('computed', Vue.computed)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  const modules: Record<string, unknown> = {
    vue: { ...Vue, resolveComponent: (name: string) => name },
    '@/composables/theme': { kTheme: 'theme' },
    '@/directives/sharedTooltip': { vSharedTooltip: {} },
    '@/util/inject': { injection: () => ({ isDark: Vue.ref(true) }) },
    '@/util/colors': { areColorsEqual },
    'vuetify/lib/util/colorUtils.js': { isParsableColor, parseColor, RGBtoHex },
  }
  const module = { exports: {} as { default: { setup: (props: object, context: object) => (context: object, cache: unknown[]) => Vue.VNode } } }
  new Function('require', 'module', 'exports', compiled)((id: string) => {
    if (!(id in modules)) throw new Error(`Unmocked dependency: ${id}`)
    return modules[id]
  }, module, module.exports)

  const props = Vue.reactive({
    modelValue: '#123456',
    defaultColor: '#abcdef',
    text: 'Color',
    hasBlur: true,
    blur: 12,
    defaultBlur: 3,
  })
  const emit = vi.fn()
  const render = module.exports.default.setup(props, { emit })
  const buttons: Vue.VNode[] = []
  const inputs: Vue.VNode[] = []
  function visit(value: unknown) {
    if (Array.isArray(value)) {
      value.forEach(visit)
    } else if (Vue.isVNode(value)) {
      if (value.type === 'v-btn') buttons.push(value)
      if (value.type === 'input') inputs.push(value)
      const children = value.children
      if (Array.isArray(children)) visit(children)
      else if (children && typeof children === 'object' && 'default' in children && typeof children.default === 'function') {
        visit(children.default())
      }
    }
  }
  visit(render({}, []))

  expect(buttons).toHaveLength(2)
  buttons[0].props?.onClick()
  expect(emit).toHaveBeenLastCalledWith('update:modelValue', '#abcdef')
  buttons[1].props?.onClick()
  expect(emit).toHaveBeenLastCalledWith('update:blur', 3)

  props.blur = 3
  props.defaultColor = '#fedcba'
  buttons.length = 0
  inputs.length = 0
  visit(render({}, []))
  expect(buttons[1].props?.disabled).toBe(true)
  buttons[0].props?.onClick()
  expect(emit).toHaveBeenLastCalledWith('update:modelValue', '#fedcba')

  props.modelValue = 'rgba(17, 17, 17, 0.8)'
  props.defaultColor = '#111111cc'
  buttons.length = 0
  inputs.length = 0
  visit(render({}, []))
  expect(buttons[0].props?.disabled).toBe(true)

  props.modelValue = '#111111'
  props.defaultColor = '#111111FF'
  buttons.length = 0
  inputs.length = 0
  visit(render({}, []))
  expect(buttons[0].props?.disabled).toBe(true)

  class TestInput {
    valueAsNumber = 2.75
    reportValidity = vi.fn(() => true)
  }
  vi.stubGlobal('HTMLInputElement', TestInput)
  const input = new TestInput()
  inputs[0].props?.onChange({ target: input })
  expect(emit).toHaveBeenLastCalledWith('update:blur', 2.75)
  input.reportValidity.mockReturnValue(false)
  input.valueAsNumber = 31
  emit.mockClear()
  inputs[0].props?.onChange({ target: input })
  expect(input.reportValidity).toHaveBeenCalledTimes(2)
  expect(emit).not.toHaveBeenCalled()
})

it('shows the opaque RGB color without changing the saved alpha', () => {
  vi.stubGlobal('computed', Vue.computed)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  const setupScript = compileScript(parse(source).descriptor, { id: 'appearance-color-swatch-test' })
  const output = ts.transpileModule(setupScript.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const modules: Record<string, unknown> = {
    vue: Vue,
    '@/composables/theme': { kTheme: 'theme' },
    '@/directives/sharedTooltip': { vSharedTooltip: {} },
    '@/util/inject': { injection: () => ({ isDark: Vue.ref(true) }) },
    '@/util/colors': { areColorsEqual },
    'vuetify/lib/util/colorUtils.js': { isParsableColor, parseColor, RGBtoHex },
  }
  const module = { exports: {} as { default: { setup: (props: object, context: object) => {
    shadowColor: Vue.ComputedRef<{ 'background-color': string }>
  } } } }
  new Function('require', 'module', 'exports', output)((id: string) => {
    if (!(id in modules)) throw new Error(`Unmocked dependency: ${id}`)
    return modules[id]
  }, module, module.exports)

  const props = Vue.reactive({ modelValue: '#12345680', defaultColor: '#12345680', text: 'Color' })
  const { shadowColor } = module.exports.default.setup(props, { expose() {}, emit() {} })
  expect(shadowColor.value['background-color']).toBe('#123456FF')
  expect(props.modelValue).toBe('#12345680')
  props.modelValue = 'rgba(17, 34, 51, 0.3)'
  expect(shadowColor.value['background-color']).toBe('#112233FF')
  expect(props.modelValue).toBe('rgba(17, 34, 51, 0.3)')
})
