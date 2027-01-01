import { EventEmitter } from 'events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ElectronController } from '../ElectronController'
import type { MenuItemConstructorOptions } from 'electron'

const mocks = vi.hoisted(() => ({
  items: [] as MenuItemConstructorOptions[],
}))

vi.mock('../utils/icons', () => ({ darkTray: '', lightTray: '', darkIcon: '', lightIcon: '' }))
vi.mock('@xmcl/runtime/app', () => ({ BaseService: Symbol('BaseService') }))
vi.mock('@xmcl/runtime/settings', () => ({ kSettings: Symbol('settings') }))
vi.mock('electron', () => ({
  app: { on: vi.fn(), dock: undefined },
  contentTracing: {},
  dialog: { showErrorBox: vi.fn() },
  Menu: { buildFromTemplate: (items: MenuItemConstructorOptions[]) => { mocks.items = items; return {} } },
  Tray: class {
    setContextMenu() {}
    setToolTip() {}
    setImage() {}
    on() {}
  },
  nativeTheme: { shouldUseDarkColors: false },
  nativeImage: { createFromPath: () => ({ resize: vi.fn() }) },
  shell: {},
}))

import { trayPlugin } from './tray'

class Contents extends EventEmitter {
  loading = false
  isLoadingMainFrame() { return this.loading }
  send = vi.fn()
  executeJavaScript = vi.fn().mockResolvedValue(true)
}

function setupTray(loading: boolean, existing: boolean) {
  const contents = new Contents()
  contents.loading = loading
  const window = {
    webContents: contents,
    isDestroyed: () => false,
    isMinimized: () => false,
    show: vi.fn(),
    focus: vi.fn(),
  }
  const controller = {
    mainWin: existing ? window : undefined as typeof window | undefined,
    activatedManifest: {},
    maximized: false,
    i18n: { t: (key: string) => key },
    logger: { error: vi.fn(), warn: vi.fn() },
    activate: vi.fn(async () => { controller.mainWin = window }),
    app: {
      waitEngineReady: async () => {},
      registry: { get: async () => ({ subscribe: () => ({ subscribe: vi.fn() }) }) },
      platform: { os: 'linux' },
      on: vi.fn(),
    },
  }
  trayPlugin.call(controller as unknown as ElectronController)
  return { contents, window, controller }
}

async function clickBigPicture() {
  await vi.waitFor(() => expect(mocks.items.find(item => item.label === 'enterBigPicture')).toBeDefined())
  const click = mocks.items.find(item => item.label === 'enterBigPicture')?.click
  if (!click) throw new Error('Big Picture tray action is missing')
  Reflect.apply(click, undefined, [])
}

describe('Big Picture tray action', () => {
  beforeEach(() => {
    mocks.items = []
  })

  it('waits for a newly created launcher to load before sending the event', async () => {
    const { contents, window, controller } = setupTray(true, false)
    await clickBigPicture()
    await vi.waitFor(() => expect(contents.listenerCount('did-finish-load')).toBe(1))
    expect(controller.activate).toHaveBeenCalledOnce()
    expect(contents.send).not.toHaveBeenCalled()
    contents.emit('did-finish-load')
    await vi.waitFor(() => expect(contents.send).toHaveBeenCalledWith('enter-big-picture'))
    expect(contents.executeJavaScript).toHaveBeenCalledWith(expect.stringContaining('xmcl-tray-big-picture'), true)
    expect(window.show).toHaveBeenCalledOnce()
  })

  it('uses an already loaded launcher without recreating it', async () => {
    const { contents, controller } = setupTray(false, true)
    controller.app.platform.os = 'osx'
    contents.executeJavaScript.mockResolvedValue(false)
    await clickBigPicture()
    await vi.waitFor(() => expect(contents.executeJavaScript).toHaveBeenCalledWith(expect.stringContaining('xmcl-tray-big-picture'), true))
    expect(controller.activate).not.toHaveBeenCalled()
    expect(contents.send).not.toHaveBeenCalled()
  })

  it('reports a main-frame load failure instead of sending the event', async () => {
    const { contents, controller } = setupTray(true, false)
    await clickBigPicture()
    await vi.waitFor(() => expect(contents.listenerCount('did-fail-load')).toBe(1))
    contents.emit('did-fail-load', {}, -2, 'load failed', '', true)
    await vi.waitFor(() => expect(controller.logger.error).toHaveBeenCalledOnce())
    expect(contents.send).not.toHaveBeenCalled()
  })
})
