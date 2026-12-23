import { describe, expect, test, vi } from 'vitest'

vi.mock('electron', () => ({
  ipcMain: {
    on: vi.fn(),
  },
  MessageChannelMain: vi.fn(),
}))

import { BrowserRtcController } from './BrowserRtcController'

describe('BrowserRtcController', () => {
  test('rejects immediately when no webContents is attached', async () => {
    const controller = new BrowserRtcController()
    await expect(controller.getProvider()).rejects.toThrow('multiplayer_rtc_provider_unavailable')
  })

  test('rejects pending waiters on dispose', async () => {
    const controller = new BrowserRtcController()
    controller.attach({ id: 42 } as any)
    const pending = controller.getProvider(5_000)
    controller.dispose()
    await expect(pending).rejects.toThrow('multiplayer_rtc_provider_closed')
  })

  test('rejects pending waiters after timeout', async () => {
    const controller = new BrowserRtcController()
    controller.attach({ id: 7 } as any)
    await expect(controller.getProvider(30)).rejects.toThrow('multiplayer_rtc_provider_timeout')
  })
})
