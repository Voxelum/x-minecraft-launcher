import { readFileSync } from 'node:fs'
import { compileScript, parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

describe('sidebar folder expansion', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('restores each folder by id after remounting and remembers when it is closed', () => {
    // Mirrors the shared module-level expansion state from the composable,
    // kept reactive so the component's `expanded` computed tracks it.
    const expansion = Vue.reactive<Record<string, boolean>>({})
    const descriptor = parse(readFileSync(new URL('./AppSideBarGroupItem.vue', import.meta.url), 'utf8')).descriptor
    const compiled = ts.transpileModule(compileScript(descriptor, { id: 'group' }).content, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    const modules: Record<string, unknown> = {
      vue: Vue,
      '@vueuse/core': {
        notNullish: (value: unknown) => value !== null && value !== undefined,
      },
      '@/composables/instanceGroup': {
        isDraggingInstance: Vue.ref(false),
        useGroupDragDropState: () => ({}),
        useSidebarGroupExpansion: () => ({
          isGroupExpanded: (id: string) => expansion[id] === true,
          setGroupExpanded: (id: string, expanded: boolean) => {
            if (expanded) {
              expansion[id] = true
            } else {
              delete expansion[id]
            }
          },
          toggleGroupExpanded: (id: string) => {
            if (expansion[id] === true) {
              delete expansion[id]
            } else {
              expansion[id] = true
            }
          },
        }),
      },
      '@/composables/instances': { kInstances: Symbol('instances') },
      '@/composables/sidebarSettings': {
        useInjectSidebarSettings: () => ({ position: Vue.ref('left') }),
        useClassicSidebarTooltipDirection: () => Vue.ref('right'),
      },
      '@/util/favicon': {},
      '@/util/inject': { injection: () => ({ instances: Vue.ref([]) }) },
      '@/directives/contextMenu': {},
      '@/composables/dialog': { useDialog: () => ({ show: vi.fn() }) },
      '@/directives/sharedTooltip': {},
      './AppSideBarInstanceItem.vue': {},
      './AppSideBarGroupItemIndicator.vue': {},
    }
    for (const [name, value] of Object.entries(Vue)) vi.stubGlobal(name, value)
    vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
    const module = { exports: {} as any }
    new Function('require', 'module', 'exports', compiled)((id: string) => {
      if (!(id in modules)) throw new Error(`Unmocked dependency: ${id}`)
      return modules[id]
    }, module, module.exports)

    const setup = (id: string, name: string) => module.exports.default.setup(
      { group: { id, name, color: '', instances: [] }, color: '' },
      { expose: () => {}, emit: vi.fn() },
    )
    const first = setup('first', 'Folder')
    const second = setup('second', 'Folder')
    expect(first.expanded.value).toBe(false)
    first.onClick()
    expect(first.expanded.value).toBe(true)
    expect(second.expanded.value).toBe(false)
    const remounted = setup('first', 'Renamed folder')
    expect(remounted.expanded.value).toBe(true)
    remounted.onClick()
    expect(setup('first', 'Folder').expanded.value).toBe(false)
    expect(Object.keys(expansion)).toEqual([])
  })
})
