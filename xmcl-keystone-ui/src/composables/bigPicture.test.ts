import { afterEach, expect, it, vi } from 'vitest'
import { useBigPicture } from './bigPicture'

vi.mock('./gamepad', () => ({ useGamepad: () => ({ connected: { value: false } }) }))
vi.mock('./service', () => ({ useService: () => ({ getEnvironment: async () => ({}) }) }))
vi.mock('@xmcl/runtime-api', () => ({ BaseServiceKey: Symbol() }))
vi.mock('./bigPictureSound', () => ({ playBigPictureTone: vi.fn() }))

const mode = useBigPicture()
afterEach(() => {
  mode.exitBigPicture()
  vi.unstubAllGlobals()
})

it.each(['success', 'denied', 'early exit'])('handles fullscreen: %s', async (scenario) => {
  const pending = Promise.withResolvers<void>()
  const requestFullscreen = vi.fn(() => pending.promise)
  const exitFullscreen = vi.fn(async () => {})
  const doc = { documentElement: { requestFullscreen }, fullscreenElement: null as object | null, exitFullscreen }
  vi.stubGlobal('document', doc)
  mode.enterBigPicture()
  mode.enterBigPicture()
  expect(requestFullscreen).toHaveBeenCalledOnce()
  if (scenario === 'early exit') mode.exitBigPicture()
  if (scenario === 'denied') pending.reject(new Error('No user activation'))
  else {
    doc.fullscreenElement = doc.documentElement
    pending.resolve()
  }
  await Promise.resolve()
  expect(mode.isBigPicture.value).toBe(scenario === 'success')
  if (scenario === 'success') mode.exitBigPicture()
  expect(exitFullscreen).toHaveBeenCalledTimes(scenario === 'denied' ? 0 : 1)
})

it('keeps a normal-mode fullscreen toggle active until toggled off', async () => {
  const requestFullscreen = vi.fn(async () => {})
  const exitFullscreen = vi.fn(async () => {})
  const doc = { documentElement: { requestFullscreen }, fullscreenElement: null as object | null, exitFullscreen }
  vi.stubGlobal('document', doc)
  expect(mode.isBigPicture.value).toBe(false)
  mode.toggleFullscreen()
  doc.fullscreenElement = doc.documentElement
  await Promise.resolve()
  expect(requestFullscreen).toHaveBeenCalledOnce()
  expect(exitFullscreen).not.toHaveBeenCalled()
  mode.toggleFullscreen()
  expect(exitFullscreen).toHaveBeenCalledOnce()
})
