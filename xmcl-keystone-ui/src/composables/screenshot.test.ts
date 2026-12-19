import { expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useInstanceScreenshots } from './screenshot'

const getScreenshotItems = vi.hoisted(() => vi.fn())
vi.mock('./service', () => ({
  useService: () => ({ getScreenshotItems, on: vi.fn(), removeListener: vi.fn() }),
}))
vi.mock('vue', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue')>(),
  onUnmounted: vi.fn(),
}))

it('never exposes screenshots of the previous instance while loading or after a failed switch', async () => {
  const path = ref('A')
  const scope = effectScope()
  const pending = Promise.withResolvers<{ url: string }[]>()
  getScreenshotItems.mockResolvedValueOnce([{ url: 'A.png' }]).mockReturnValueOnce(pending.promise)
  const { urls } = scope.run(() => useInstanceScreenshots(path))!
  await nextTick()
  expect(urls.value).toEqual(['A.png'])
  path.value = 'B'
  await nextTick()
  expect(urls.value).toEqual([])
  pending.reject(new Error('unavailable'))
  await nextTick()
  expect(urls.value).toEqual([])
  scope.stop()
})
