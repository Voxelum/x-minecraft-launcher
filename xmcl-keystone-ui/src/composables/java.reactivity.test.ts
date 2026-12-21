import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, shallowRef, triggerRef, watch, type ShallowRef } from 'vue'
import { JavaState, type JavaRecord } from '@xmcl/runtime-api'
import type { Instance } from '@xmcl/instance'

const h = vi.hoisted(() => ({ state: undefined as ShallowRef<JavaState> | undefined }))
vi.mock('@/composables', () => ({
  useService: () => ({}),
  useRefreshable: () => ({}),
}))
vi.mock('./syncableState', () => ({
  useState: (_fetcher: unknown, Type: typeof JavaState) => {
    h.state = shallowRef(new Type())
    return { state: h.state, isValidating: ref(false), error: ref(undefined) }
  },
}))
vi.mock('@/constant', () => ({ BuiltinImages: {} }))
vi.mock('./service', () => ({
  useService: () => ({ resolveJava: async (path: string) => ({ path, version: '17', majorVersion: 17 }) }),
}))
vi.mock('./instanceLoading', () => ({
  useInstanceLoading: () => ({ begin: () => () => {}, isLoading: ref(false) }),
}))
vi.mock('./refreshable', () => ({
  useRefreshable: (refresh: () => Promise<void>) => ({ refresh, error: ref(undefined) }),
}))

import { useJavaContext } from './java'
import { useInstanceJava } from './instanceJava'

describe('Java selection reactivity', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('does not re-notify Java watchers for an unchanged resolution', async () => {
    vi.stubGlobal('computed', computed)
    const java: JavaRecord = {
      path: '/jre/old/bin/java',
      version: '17',
      majorVersion: 17,
      valid: true,
    }
    const context = useJavaContext()
    const state = h.state!
    state.value.javaUpdate(java)
    triggerRef(state)
    const changed = vi.fn()
    const stop = watch(context.all, changed)

    state.value.javaUpdate({ ...java })
    triggerRef(state)
    await nextTick()
    expect(changed).not.toHaveBeenCalled()

    state.value.javaUpdate({ ...java, version: '17.0.1' })
    triggerRef(state)
    await nextTick()
    expect(changed).toHaveBeenCalledOnce()
    stop()
  })

  it('initializes and refreshes selection when only the instance path changes', async () => {
    vi.stubGlobal('computed', computed)
    vi.stubGlobal('shallowRef', shallowRef)
    vi.stubGlobal('watch', watch)
    const java: JavaRecord = { path: '/java', version: '17', majorVersion: 17, valid: true }
    const instance = ref({ path: '/first', java: '/java', runtime: { minecraft: '1.20.1', forge: '' } } as Instance)
    const scope = effectScope()
    try {
      const context = scope.run(() => useInstanceJava(instance, ref(undefined), ref([java])))!
      await vi.waitFor(() => expect(context.status.value?.instance).toBe('/first'))
      expect(context.java.value?.path).toBe('/java')
      instance.value = { ...instance.value, path: '/second' }
      await vi.waitFor(() => expect(context.status.value?.instance).toBe('/second'))
    } finally {
      scope.stop()
    }
  })
})
