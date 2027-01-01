import { ElectronController } from '@/ElectronController'
import { app, BrowserWindow, clipboard, dialog, FindInPageOptions, ipcMain, nativeImage, screen, systemPreferences } from 'electron'
import { ControllerPlugin } from './plugin'
import { platform } from 'os'
import { writeFile } from 'fs-extra'
import { isNiri } from '@/utils/niri'
import { isMonitorSelectionSupported } from '@/utils/moveWindowToMonitor'

export enum Operation {
  Minimize = 0,
  Maximize = 1,
  Hide = 2,
  Show = 3,
  Close = 4,
}

/**
 * Grace period for the running-server quit confirmation: if the renderer
 * never answers `confirm-close-request` in time (still mounting, frozen),
 * the window closes anyway so the user is not trapped.
 */
const CLOSE_CONFIRM_GRACE_MS = 5_000

export const windowController: ControllerPlugin = function (this: ElectronController) {
  const currentPlatform = platform()

  app.on('browser-window-created', (_, win: BrowserWindow) => {
    // Wrap webContents.send with destroyed-guards. Without these, fullscreen /
    // maximize events fired after the window starts closing throw
    // "Object has been destroyed" (telemetry: BrowserWindow.<anonymous>
    // / WebContents._.send buckets on 0.56.7).
    const safeSend = (channel: string, ...args: unknown[]) => {
      if (win.isDestroyed()) return
      const wc = win.webContents
      if (!wc || wc.isDestroyed()) return
      try {
        wc.send(channel, ...args)
      } catch {
        // window torn down mid-send — drop quietly
      }
    }
    win.on('maximize', () => {
      safeSend('maximize', win.isDestroyed() ? false : win.isMaximized())
    })
    win.on('enter-full-screen', () => {
      safeSend('maximize', win.isDestroyed() ? false : win.fullScreen)
    })
    win.on('leave-full-screen', () => {
      safeSend('maximize', win.isDestroyed() ? false : win.fullScreen)
    })
    win.on('minimize', () => {
      safeSend('minimize', win.isDestroyed() ? false : win.isMaximized())
    })
    win.on('close', (event) => {
      // Dedicated servers are detached processes: quitting the launcher
      // orphans them, and a relaunched launcher can no longer manage them
      // (the process registry is in-memory). Ask the renderer whether one is
      // still running before letting the main window close, unless the user
      // already confirmed.
      if (win !== this.mainWin || this.parking || this.closeConfirmed) return
      const wc = win.webContents
      if (!wc || wc.isDestroyed()) return
      try {
        wc.send('confirm-close-request')
      } catch {
        // Renderer unreachable mid-teardown; let the window close.
        return
      }
      event.preventDefault()
      clearTimeout(this.closeConfirmTimer)
      this.closeConfirmTimer = setTimeout(() => {
        this.closeConfirmed = true
        if (!win.isDestroyed()) win.close()
      }, CLOSE_CONFIRM_GRACE_MS)
    })
  })
  ipcMain.handle('focus', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (window) {
      window.show()
    }
  })
  ipcMain.handle('write-clipboard', (_, text: string) => {
    clipboard.writeText(text)
  })
  ipcMain.handle('read-clipboard', () => {
    return clipboard.readText()
  })
  ipcMain.handle('dialog:showOpenDialog', (event, ...args) => {
    return dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, args[0])
  })
  ipcMain.handle('dialog:showSaveDialog', (event, ...args) => {
    return dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender)!, args[0])
  })
  ipcMain.handle('find-in-page', (event, text: string, options: FindInPageOptions) => {
    event.sender.findInPage(text, options)
  })
  ipcMain.handle('stop-find-in-page', (event) => {
    event.sender.stopFindInPage('clearSelection')
  })
  ipcMain.handle('start-profiling', (event) => {
    event.sender.debugger.sendCommand('Profiler.enable')
    event.sender.debugger.sendCommand('Network.enable')
  })
  ipcMain.handle('stop-profiling', async (event) => {
    const data = await event.sender.debugger.sendCommand('Profiler.stop').then(r => r.profile).catch(() => null)

    if (data) {
      const fileName = `profile-${Date.now()}.cpuprofile`
      dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender)!, {
        defaultPath: fileName,
      }).then(({ filePath: path }) => {
        if (path && data) {
          writeFile(path, JSON.stringify(data)).catch((e) => {
            this.logger.error(e)
          })
        }
      })
    }
  })
  ipcMain.handle('isMaximized', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    return window?.isMaximized()
  })
  ipcMain.handle('flash-frame', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (window) {
      window.flashFrame(true)
      window.once('focus', () => {
        window.flashFrame(false)
      })
    }
  })
  ipcMain.handle('write-clipboard-image', async (event, imageUrl: string) => {
    const img = await event.sender.session.fetch(imageUrl).then(res => res.arrayBuffer())
    const url = new URL(imageUrl)
    let fileName = ''
    if (url.host === 'launcher' && url.pathname.startsWith('/media/')) {
      fileName = url.pathname.replace('/media/', '')
    }
    clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(img)))
  })
  ipcMain.handle('query-audio-permission', async () => {
    if (currentPlatform === 'darwin') {
      await app.whenReady()
      return systemPreferences.askForMediaAccess('microphone')
    }
    return true
  })
  ipcMain.handle('get-monitors', () => {
    if (!isMonitorSelectionSupported(currentPlatform)) return []
    const primary = screen.getPrimaryDisplay()
    return screen.getAllDisplays().map(display => ({
      id: String(display.id),
      label: display.label,
      width: display.size.width,
      height: display.size.height,
      primary: display.id === primary.id,
    }))
  })
  ipcMain.handle('set-translucent', (_, enable: boolean) => {
    this.setWindowTranslucent(enable)
  })
  ipcMain.on('confirm-close-response', (event, confirmed: boolean) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed() || win !== this.mainWin) return
    clearTimeout(this.closeConfirmTimer)
    if (!confirmed) return
    this.closeConfirmed = true
    win.close()
  })
  ipcMain.handle('control', (event, operation: Operation) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (window) {
      switch (operation) {
        case Operation.Maximize:
          if (window.maximizable) {
            if (currentPlatform === 'darwin') {
              window.fullScreen = !window.fullScreen
            } else {
              if (!window.isMaximized()) {
                window.maximize()
              } else {
                window.unmaximize()
              }
            }
            return true
          }
          return false
        case Operation.Minimize:
          if (window.minimizable) {
            // On Niri compositor, minimize can cause freezes/crashes.
            // Skip the minimize action in this case.
            if (isNiri) {
              return false
            }
            window.minimize()
            return true
          }
          return false
        case Operation.Hide:
          if (window.isVisible()) {
            window.hide()
            return true
          }
          return false
        case Operation.Show:
          if (!window.isVisible()) {
            window.show()
            return true
          }
          return false
        case Operation.Close:
          if (this.parking) {
            window.hide()
          } else {
            window.close()
          }
          return true
      }
    }
    return false
  })
}
