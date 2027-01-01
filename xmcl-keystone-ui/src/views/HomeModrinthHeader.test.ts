import { readFileSync } from 'node:fs'
import { compileScript, parse } from '@vue/compiler-sfc'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'

function setupModrinthHeader(
  initialRoute: { path: string; query: Record<string, string | undefined> },
  isBedrock = false,
  instanceType = 'client',
) {
  const route = Vue.reactive(initialRoute)
  const descriptor = parse(readFileSync(new URL('./HomeModrinthHeader.vue', import.meta.url), 'utf8')).descriptor
  const compiled = ts.transpileModule(compileScript(descriptor, { id: 'modrinth-header' }).content, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText

  const instance = Vue.ref({
    name: 'Test Instance',
    icon: '',
    edition: isBedrock ? 'bedrock' : 'java',
    instanceType,
    runtime: { minecraft: '1.21.4' },
  })

  const modules: Record<string, unknown> = {
    vue: Vue,
    '@/components/AvatarItemList.vue': {},
    '@/composables/extensionItems': {
      useExtensionItemsGamePlay: () => Vue.computed(() => []),
      useExtensionItemsVersion: () => Vue.computed(() => []),
    },
    '@/composables/instance': { kInstance: Symbol('instance') },
    '@/composables/instanceFolder': {
      useShowInstanceFolder: () => ({ showInstanceFolder: () => {}, loadingBedrockStorage: Vue.ref(false) }),
    },
    '@/composables/instanceVersion': { kInstanceVersion: Symbol('instanceVersion') },
    '@/composables/modpackVersionSuffix': {
      useModpackVersionSuffix: () => ({ versions: new Map([['/test-instance', '1.2.3']]) }),
    },
    '@/composables/serverStatus': {
      useInstanceServerStatus: () => ({ status: Vue.ref(undefined) }),
    },
    '@/composables/uiLayout': {
      useActiveModrinthInstanceLayout: () => Vue.ref(true),
    },
    '@/directives/sharedTooltip': {
      vSharedTooltip: {},
    },
    '@/util/favicon': {
      getInstanceIcon: (inst: { icon?: string; edition?: string }) => inst.icon || 'builtin:default',
    },
    '@/util/inject': {
      injection: (key: symbol) => {
        if (key.description === 'instance') {
          return { instance, name: Vue.ref('Test Instance'), path: Vue.ref('/test-instance'), runtime: Vue.ref({ minecraft: '1.21.4' }) }
        }
        return { versionHeader: Vue.ref(undefined) }
      },
    },
    '@xmcl/instance': {
      isBedrockInstance: (inst: { edition?: string }) => inst.edition === 'bedrock',
    },
    '@vueuse/core': {
      useResizeObserver: () => {},
    },
    './HomeLaunchButton.vue': {},
    './HomeLaunchButtonStatus.vue': {},
  }

  for (const [name, value] of Object.entries(Vue)) vi.stubGlobal(name, value)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  vi.stubGlobal('useRoute', () => route)

  const module = { exports: {} as any }
  new Function('require', 'module', 'exports', compiled)((id: string) => {
    if (!(id in modules)) throw new Error(`Unmocked dependency: ${id}`)
    return modules[id]
  }, module, module.exports)

  const state = module.exports.default.setup(
    { scrolled: false },
    { expose: () => {}, emit: vi.fn() },
  )
  return { route, state, template: descriptor.template?.content ?? '' }
}

describe('HomeModrinthHeader contextual primary action', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('mounts BaseSettingExtension and switches the primary action slot on modpack/server/modrinth-project tabs', () => {
    const { route, state, template } = setupModrinthHeader({ path: '/base-setting', query: {} })

    expect(state.showRouteSlots.value).toBe(false)
    expect(state.showRouteExtensions.value).toBe(true)
    expect(state.hasContextualPrimaryAction.value).toBe(false)

    route.query = { target: 'modpack' }
    expect(state.hasContextualPrimaryAction.value).toBe(true)

    route.query = { target: 'server' }
    expect(state.hasContextualPrimaryAction.value).toBe(true)

    route.query = { target: 'modrinth-project' }
    expect(state.hasContextualPrimaryAction.value).toBe(true)

    route.query = { target: 'appearance' }
    expect(state.hasContextualPrimaryAction.value).toBe(false)

    route.path = '/'
    route.query = {}
    expect(state.showRouteExtensions.value).toBe(false)
    expect(state.hasContextualPrimaryAction.value).toBe(false)

    expect(template).toContain('id="modrinth-header-primary-action-slot"')
  })

  it('does not enable server contextual primary action for Bedrock instances', () => {
    const { state } = setupModrinthHeader({ path: '/base-setting', query: { target: 'server' } }, true)
    expect(state.hasContextualPrimaryAction.value).toBe(false)
  })

  it('uses dedicated server tabs and hides the client launch button for server instances', () => {
    const { route, state } = setupModrinthHeader({ path: '/server-instance', query: {} }, false, 'serverInstance')

    expect(state.tabs.value.map((tab: { to: string }) => tab.to)).toEqual(['/server-instance', '/base-setting', '/mods'])
    // The console page provides its own start/stop control in the header slot.
    expect(state.hasContextualPrimaryAction.value).toBe(true)
    expect(state.showClientLaunchButton.value).toBe(false)

    route.path = '/mods'
    expect(state.hasContextualPrimaryAction.value).toBe(false)
    expect(state.showClientLaunchButton.value).toBe(false)

    route.path = '/base-setting'
    expect(state.showClientLaunchButton.value).toBe(false)
  })

  it('appends the recorded modpack version to the instance page title', () => {
    const { state } = setupModrinthHeader({ path: '/', query: {} })
    expect(state.modpackVersionSuffix.value).toBe(' - 1.2.3')
    expect(state.displayName.value).toBe('Test Instance - 1.2.3')
  })

  it('teleports BaseSettingExtension contextual actions into the Modrinth primary action slot', () => {
    const extensionSource = readFileSync(new URL('./BaseSettingExtension.vue', import.meta.url), 'utf8')
    expect(extensionSource).toContain('to="#modrinth-header-primary-action-slot"')
    expect(extensionSource).toContain(':disabled="!modrinthLayout"')
    expect(extensionSource).toContain('id="modpack-export-button"')
    expect(extensionSource).toContain('data-testid="server-tab-launch"')
    expect(extensionSource).toContain('data-testid="modrinth-project-page-save"')
  })
})
