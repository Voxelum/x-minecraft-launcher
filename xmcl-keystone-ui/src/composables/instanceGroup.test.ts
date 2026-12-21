import { afterEach, expect, it, vi } from 'vitest'
import { computed, createRenderer, h, nextTick, provide, ref, shallowRef, watch } from 'vue'
import { InstanceState } from '@xmcl/runtime-api'
import { kInstances, useInstances } from './instances'
import { kUserContext } from './user'
import { useInstanceGroup } from './instanceGroup'

vi.mock('./service', () => ({ useService: () => ({ editInstance: vi.fn() }) }))
vi.mock('./user', () => ({ kUserContext: Symbol('user') }))
vi.mock('./theme', () => ({ kTheme: Symbol('theme') }))
vi.mock('./version', () => ({ useMinecraftReleaseTimes: () => shallowRef() }))
vi.mock('./uiLayout', () => ({ useInstanceLayoutPreferences: () => ({}) }))
vi.mock('@vueuse/core', async (original) => ({
  ...(await original<typeof import('@vueuse/core')>()), useLocalStorage: () => ref(''),
}))
vi.mock('./syncableState', () => ({ useState: () => ({ state }) }))

const state = shallowRef<InstanceState>()
const renderer = createRenderer<any, any>({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  insert() {}, remove() {}, setText() {}, setElementText() {}, patchProp() {},
  parentNode: () => null, nextSibling: () => null,
})

afterEach(() => {
  state.value = undefined
  vi.unstubAllGlobals()
})

it.each([
  { mountedEarly: false, legacy: '[]', saved: ['/b', '/a'], expected: ['/b', '/a'] },
  { mountedEarly: false, legacy: '["/missing"]', saved: [], expected: ['/a', '/b'] },
  { mountedEarly: true, legacy: '["/b"]', saved: [], expected: ['/b', '/a'] },
])('reconciles legacy layout $legacy with loaded instances (mounted early: $mountedEarly)', async ({ mountedEarly, legacy, saved, expected }) => {
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  let stored: string | null = legacy
  vi.stubGlobal('localStorage', { getItem: () => stored, removeItem: () => { stored = null } })
  const visible = ref(mountedEarly)
  const sidebar = { setup() { useInstanceGroup(); return () => null } }
  const app = renderer.createApp({ setup() {
    const instances = useInstances()
    provide(kInstances, instances)
    return () => visible.value ? h(sidebar) : null
  } })
  app.provide(kUserContext, {} as any)
  try {
    app.mount({})
    const data = new InstanceState()
    for (const path of ['/a', '/b']) data.instanceAdd({ path, name: path, runtime: { minecraft: '1.21' } } as any)
    data.instanceGroupsSet(saved)
    state.value = data
    await nextTick()
    visible.value = true
    await nextTick()
    expect(data.groups.flatMap(item => typeof item === 'string' ? [item] : item.instances)).toEqual(expected)
    expect(stored).toBeNull()
  } finally {
    app.unmount()
  }
})
