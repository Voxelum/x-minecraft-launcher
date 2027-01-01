import { onScopeDispose, ref, watch, type Ref } from 'vue'

/** A closed preview, superseded download or previous selection must not publish late results. */
export function useInstanceRequest(path?: Ref<string>) {
  const pending = ref(false)
  let generation = 0
  function invalidate() {
    generation++
    pending.value = false
  }
  if (path) watch(path, invalidate, { flush: 'sync' })
  onScopeDispose(invalidate)

  async function run<T>(load: () => Promise<T>, accept: (value: T) => void, fail?: (error: unknown) => void) {
    const current = ++generation
    pending.value = true
    try {
      const value = await load()
      if (current === generation) accept(value)
    } catch (error) {
      if (current !== generation) return
      if (!fail) throw error
      fail(error)
    } finally {
      if (current === generation) pending.value = false
    }
  }
  return { pending, invalidate, run }
}
