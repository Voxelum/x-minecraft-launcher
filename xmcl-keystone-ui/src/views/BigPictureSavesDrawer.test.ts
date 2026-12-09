import { readFileSync } from 'node:fs'
import { compileScript, parse } from '@vue/compiler-sfc'
import { ModuleKind, transpileModule } from 'typescript'
import { expect, test, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref } from 'vue'
import * as vue from 'vue'

test('refreshes saves when opened and launches a world by its folder name', async () => {
  const { descriptor, errors } = parse(readFileSync(new URL('./BigPictureSavesDrawer.vue', import.meta.url), 'utf8'))
  if (errors.length) throw errors[0]
  const compiled = transpileModule(compileScript(descriptor, { id: 'saves-drawer-test' }).content, {
    compilerOptions: { module: ModuleKind.CommonJS },
  }).outputText
  const saveKey = Symbol('save')
  const launchKey = Symbol('launch')
  const revalidate = vi.fn().mockResolvedValue(undefined)
  const launch = vi.fn().mockResolvedValue(undefined)
  const modules: Record<string, unknown> = {
    vue,
    'vue-i18n': { useI18n: () => ({ t: String }) },
    '@/composables/instanceSave': { kInstanceSave: saveKey },
    '@/composables/instanceLaunch': { kInstanceLaunch: launchKey },
    '@/composables/gamepad': { useGamepad: () => ({ connected: ref(false), buttonA: ref('A'), buttonB: ref('B') }) },
    '@/composables/notifier': { useNotifier: () => ({ notify: vi.fn() }) },
    '@/util/date': { getLocalDateString: String },
    '@/util/inject': {
      injection: (key: symbol) => {
        if (key === saveKey) return { saves: ref([]), isValidating: ref(false), error: ref(), revalidate }
        if (key === launchKey) return { launch }
        throw new Error(`Unexpected injection ${String(key)}`)
      },
    },
  }
  const exports: { default?: { setup: (props: object, context: object) => { playWorld: (world: object) => Promise<void> } } } = {}
  new Function('require', 'exports', compiled)((name: string) => {
    if (!(name in modules)) throw new Error(`Unexpected import ${name}`)
    return modules[name]
  }, exports)
  const scope = effectScope()
  try {
    const props = reactive({ modelValue: false })
    const state = scope.run(() => exports.default!.setup(props, { expose: () => {}, emit: vi.fn() }))!
    expect(revalidate).not.toHaveBeenCalled()
    props.modelValue = true
    await nextTick()
    expect(revalidate).toHaveBeenCalledOnce()
    await state.playWorld({ path: '/instance/saves/world-folder', name: 'world-folder' })
    expect(launch).toHaveBeenCalledWith('client', { world: 'world-folder' })
  } finally {
    scope.stop()
  }
})
