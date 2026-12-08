import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import { ModuleKind, transpileModule } from 'typescript'
import { Settings } from '@xmcl/runtime-api'

function compileSfc(fileUrl: URL, id: string) {
  const source = readFileSync(fileUrl, 'utf8')
  const { descriptor } = parse(source)
  return transpileModule(
    compileScript(descriptor, {
      id,
      inlineTemplate: true,
    }).content,
    { compilerOptions: { module: ModuleKind.CommonJS } },
  ).outputText
}

const settingGlobalCompiled = compileSfc(
  new URL('./SettingGlobal.vue', import.meta.url),
  'setting-global-sync-test',
)
const settingJavaCompiled = compileSfc(
  new URL('./SettingJava.vue', import.meta.url),
  'setting-java-sync-test',
)

function createHarness(initial?: Partial<Settings>) {
  const settings = new Settings()
  Object.assign(settings, initial)
  const state = vue.shallowRef(settings)
  const kGlobalLaunchOptionsDraft = Symbol('GlobalLaunchOptionsDraft')

  const globalVmOptions = vue.computed(() => state.value.globalVmOptions)
  const globalPrependCommand = vue.computed(() => state.value.globalPrependCommand)

  const settingModule = {
    kGlobalLaunchOptionsDraft,
    useGlobalSettings: () => ({
      globalAssignMemory: vue.computed(() => state.value.globalAssignMemory),
      globalMinMemory: vue.computed(() => state.value.globalMinMemory),
      globalMaxMemory: vue.computed(() => state.value.globalMaxMemory),
      globalJava: vue.computed(() => state.value.globalJava),
      globalPreferredJavaVendor: vue.computed(() => state.value.globalPreferredJavaVendor),
      defaultPreferredJavaVendor: vue.computed(() => state.value.defaultPreferredJavaVendor),
      globalMcOptions: vue.computed(() => state.value.globalMcOptions),
      globalVmOptions,
      globalFastLaunch: vue.computed(() => state.value.globalFastLaunch),
      globalHideLauncher: vue.computed(() => state.value.globalHideLauncher),
      globalShowLog: vue.computed(() => state.value.globalShowLog),
      globalDisableAuthlibInjector: vue.computed(() => state.value.globalDisableAuthlibInjector),
      globalDisableElyByAuthlib: vue.computed(() => state.value.globalDisableElyByAuthlib),
      globalSyncGameLanguage: vue.computed(() => state.value.globalSyncGameLanguage),
      globalPrependCommand,
      globalPreExecuteCommand: vue.computed(() => state.value.globalPreExecuteCommand),
      globalEnv: vue.computed(() => state.value.globalEnv),
      globalResolution: vue.computed(() => state.value.globalResolution),
      setGlobalSettings: (payload: Parameters<Settings['globalInstanceSetting']>[0]) => {
        state.value.globalInstanceSetting(payload)
      },
      setGlobalJavaSettings: async (payload: Parameters<Settings['globalJavaSetting']>[0]) => {
        state.value.globalJavaSetting(payload)
      },
    }),
  }

  const stub = vue.defineComponent({
    setup: (_, { slots }) => () => vue.h('div', Object.values(slots).flatMap((slot) => slot?.())),
  })

  const mountedHooks: Array<() => void> = []
  const unmountedHooks: Array<() => void> = []
  const provided = new Map<symbol, unknown>()

  const sharedVmOptions = vue.ref(globalVmOptions.value.join(' '))
  const sharedPrependCommand = vue.ref(globalPrependCommand.value)
  provided.set(kGlobalLaunchOptionsDraft, {
    vmOptions: sharedVmOptions,
    prependCommand: sharedPrependCommand,
  })

  const vueMock = {
    ...vue,
    inject: (key: symbol, fallback?: unknown) => (provided.has(key) ? provided.get(key) : fallback),
    onMounted: (fn: () => void) => {
      mountedHooks.push(fn)
    },
    onUnmounted: (fn: () => void) => {
      unmountedHooks.push(fn)
    },
  }

  const load = (name: string) => {
    if (name === 'vue') return vueMock
    if (name === 'vue-i18n') return { useI18n: () => ({ t: (key: string) => key }) }
    if (name === '@vueuse/core') return { useEventListener: vi.fn() }
    if (name === '@/composables/setting') return settingModule
    if (name === '@/composables/resolutionPresets') return { useResolutionPresets: () => vue.ref([]) }
    if (name === '@/composables/monitor') return { useMonitorItems: () => vue.ref([]) }
    if (name === '@/composables') return { useService: () => ({ showItemInDirectory: vi.fn() }) }
    if (name === '@/directives/sharedTooltip') return { vSharedTooltip: {} }
    if (name === '@/util/inject') {
      return {
        injection: () => ({
          all: vue.ref([]),
          update: vi.fn(),
          remove: vi.fn(),
        }),
      }
    }
    if (name === '@/composables/java') return { javaVendors: [], kJavaContext: Symbol('java') }
    if (name === '@/util/javaPin') return { shouldClearPinOnRemove: () => false }
    if (name === '@/composables/dialog.js') return { useDialog: () => ({ show: vi.fn() }) }
    if (name === '@xmcl/runtime-api') return { BaseServiceKey: Symbol('base') }
    if (name.endsWith('.vue')) return { default: stub }
    throw new Error(`Unexpected dependency: ${name}`)
  }

  const runSetup = (compiled: string) => {
    const exports: { default?: { setup?: (...args: any[]) => any } } = {}
    new Function(
      'require',
      'exports',
      'ref',
      'computed',
      'inject',
      'onMounted',
      'onUnmounted',
      'useI18n',
      compiled,
    )(
      load,
      exports,
      vueMock.ref,
      vueMock.computed,
      vueMock.inject,
      vueMock.onMounted,
      vueMock.onUnmounted,
      () => ({ t: (key: string) => key }),
    )
    const exposed = {}
    exports.default!.setup!({}, { expose: (v: unknown) => Object.assign(exposed, v) })
    return exposed
  }

  runSetup(settingGlobalCompiled)
  runSetup(settingJavaCompiled)
  for (const fn of mountedHooks) fn()

  return {
    settings,
    sharedVmOptions,
    sharedPrependCommand,
    unmountAll: () => {
      for (const fn of unmountedHooks) fn()
    },
  }
}

describe('SettingGlobal and SettingJava shared global launch options', () => {
  it('preserves prependCommand edited in SettingGlobal when SettingJava unmounts afterwards', () => {
    const { settings, sharedPrependCommand, unmountAll } = createHarness({
      globalPrependCommand: '',
    })

    sharedPrependCommand.value = 'gamemoderun mangohud'
    unmountAll()

    expect(settings.globalPrependCommand).toBe('gamemoderun mangohud')
  })

  it('preserves vmOptions and sequential edits across SettingGlobal and SettingJava without overwriting', () => {
    const { settings, sharedVmOptions, sharedPrependCommand, unmountAll } = createHarness({
      globalPrependCommand: 'initial-cmd',
      globalVmOptions: ['-Xmx2G'],
    })

    sharedPrependCommand.value = '  mangohud  '
    sharedVmOptions.value = '  -XX:+UseG1GC   -Xmx4G  '
    unmountAll()

    expect(settings.globalPrependCommand).toBe('mangohud')
    expect(settings.globalVmOptions).toEqual(['-XX:+UseG1GC', '-Xmx4G'])
  })
})
