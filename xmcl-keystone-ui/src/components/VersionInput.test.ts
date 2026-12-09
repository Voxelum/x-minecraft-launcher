import { readFileSync } from 'node:fs'
import { compileScript, parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { expect, it } from 'vitest'
import * as Vue from 'vue'

it('applies the requested menu theme without changing the default menu', () => {
  const source = readFileSync(new URL('./VersionInput.vue', import.meta.url), 'utf8')
  const script = compileScript(parse(source).descriptor, { id: 'version-input-test', inlineTemplate: true })
  const compiled = ts.transpileModule(script.content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const modules: Record<string, unknown> = {
    vue: { ...Vue, resolveComponent: (name: string) => name },
    './VersionMenu.vue': { default: 'VersionMenu' },
    '@/composables/versionAutoSelect': { useVersionAutoSelect: () => {} },
  }
  const module = { exports: {} as { default: { setup: (props: object, context: object) => (context: object, cache: unknown[]) => Vue.VNode } } }
  new Function('require', 'module', 'exports', compiled)((id: string) => {
    if (!(id in modules)) throw new Error(`Unmocked dependency: ${id}`)
    return modules[id]
  }, module, module.exports)

  const props = Vue.reactive({ icon: '', title: '', url: '', placeholder: '', items: [], menuContentClass: '' })
  const render = module.exports.default.setup(props, { emit() {} })
  function findMenu(node: Vue.VNode): Vue.VNode | undefined {
    if (node.type === 'VersionMenu') return node
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        if (Vue.isVNode(child)) {
          const menu = findMenu(child)
          if (menu) return menu
        }
      }
    }
  }

  expect(findMenu(render({}, []))?.props?.['menu-props']).toBeUndefined()
  props.menuContentClass = 'dialog-themed-menu'
  expect(findMenu(render({}, []))?.props?.['menu-props']).toEqual({ contentProps: { class: 'dialog-themed-menu' } })
})
