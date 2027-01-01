import { expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useInstanceScreenshots } from './screenshot'

const getScreenshotItems = vi.hoisted(() => vi.fn())
const deleteScreenshot = vi.hoisted(() => vi.fn())
vi.mock('./service', () => ({
  useService: () => ({ getScreenshotItems, deleteScreenshot, on: vi.fn(), removeListener: vi.fn() }),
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

it('reloads every consumer of an instance when a screenshot is deleted elsewhere', async () => {
  const path = ref('A')
  const scope = effectScope()
  const list = [
    { url: 'http://launcher/media?path=a.png' },
    { url: 'http://launcher/media?path=b.png' },
  ]
  getScreenshotItems.mockReset()
  getScreenshotItems.mockResolvedValueOnce(list).mockResolvedValueOnce(list).mockResolvedValue([list[1]])
  const a = scope.run(() => useInstanceScreenshots(path))!
  const b = scope.run(() => useInstanceScreenshots(path))!
  await nextTick()
  expect(a.urls.value).toHaveLength(2)
  expect(b.urls.value).toHaveLength(2)
  deleteScreenshot.mockResolvedValue(true)
  expect(await a.remove(list[0].url)).toBe(true)
  await nextTick()
  await nextTick()
  await nextTick()
  expect(b.urls.value).toEqual([list[1].url])
  scope.stop()
})
