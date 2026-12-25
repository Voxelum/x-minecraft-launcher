import { ElectronController } from '@/ElectronController'
import { darkTray, lightTray } from '../utils/icons'
import { BaseService } from '@xmcl/runtime/app'
import { app, contentTracing, dialog, Menu, Tray, nativeTheme, nativeImage, MenuItemConstructorOptions, shell } from 'electron'
import { join } from 'path'
import { ControllerPlugin } from './plugin'
import { kSettings } from '@xmcl/runtime/settings'

export const trayPlugin: ControllerPlugin = function (this: ElectronController) {
  const { t } = this.i18n
  let isTracing = false
  const toggleTracing = async () => {
    if (!isTracing) {
      try {
        await contentTracing.startRecording({
          included_categories: ['*'],
        })
        isTracing = true
      } catch (e) {
        dialog.showErrorBox('Content tracing', `Failed to start recording: ${(e as Error).message}`)
      }
    } else {
      const out = join(app.getPath('logs'), `trace-${Date.now()}.json`)
      try {
        const file = await contentTracing.stopRecording(out)
        isTracing = false
        shell.showItemInFolder(file)
      } catch (e) {
        isTracing = false
        dialog.showErrorBox('Content tracing', `Failed to stop recording: ${(e as Error).message}`)
      }
    }
    this.tray?.setContextMenu(createMenu())
  }
  // nativeTheme.addListener('updated', () => {
  //   if (nativeTheme.shouldUseDarkColors) {

  //   } else {

  //   }
  // })
  let checkUpdate: (() => void) | undefined
  let openingWindow: Promise<void> | undefined
  const createMenu = () => {
    const app = this.app
    const onBrowseAppClicked = () => {
      if (this.browserRef && !this.browserRef.isDestroyed()) {
        this.browserRef.show()
      } else {
        this.createBrowseWindow()
      }
    }
    const diagnose = () => {
      this.openDevTools()
    }
    const showLogs = () => {
      // shell.openPath(this.app.logManager.getLogRoot())
    }
    const options: MenuItemConstructorOptions[] = [
      {
        type: 'normal',
        label: t('checkUpdate'),
        click: () => {
          checkUpdate?.()
        },
        enabled: !!checkUpdate,
      },
      {
        label: t('multiplayer'),
        type: 'normal',
        click: () => {
          this.openMultiplayer()
        },
      },
      {
        label: t('makeDesktopShortcut'),
        type: 'normal',
        click: () => {
          this.app.registry.get(BaseService).then(service => service.makeDesktopShortcut())
        },
      },
      // {
      //   label: t('browseApps'),
      //   type: 'normal',
      //   click: onBrowseAppClicked,
      // },
      { type: 'separator' },
      // {
      //   label: t('showLogsFolder'),
      //   type: 'normal',
      //   click: showLogs,
      // },
      {
        label: t('showDiagnosis'),
        type: 'normal',
        click: () => {
          diagnose()
        },
        role: 'toggleDevTools',
      },
      {
        label: isTracing ? 'Stop CPU trace' : 'Start CPU trace',
        type: 'normal',
        click: () => {
          toggleTracing()
        },
      },
      {
        label: t('relaunch'),
        type: 'normal',
        click() {
          app.relaunch()
        },
      },
      {
        label: t('quit'),
        type: 'normal',
        click() {
          app.quit()
        },
      },
    ]
    const show = async () => {
      this.app.deferredWindowOpen = false
      let window = this.mainWin
      if ((!window || window.isDestroyed()) && this.activatedManifest) {
        openingWindow ??= this.activate(this.activatedManifest).finally(() => { openingWindow = undefined })
        await openingWindow
        window = this.mainWin
      }
      if (!window || window.isDestroyed()) {
        return undefined
      }
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
      if (this.maximized && !window.isFullScreen?.()) {
        window.maximize()
      }
      return window
    }
    options.unshift({
      label: t('showLauncher'),
      type: 'normal',
      click: () => {
        show().catch(e => {
          this.logger.error(e)
          dialog.showErrorBox(t('showLauncher'), String(e))
        })
      },
    }, {
      label: t('enterBigPicture'),
      type: 'normal',
      click: () => {
        const open = async () => {
          const window = await show()
          if (!window || window.isDestroyed()) return
          const contents = window.webContents
          if (contents.isLoadingMainFrame()) {
            await new Promise<void>((resolve, reject) => {
              const cleanup = () => {
                contents.removeListener('did-finish-load', loaded)
                contents.removeListener('did-fail-load', failed)
                contents.removeListener('destroyed', destroyed)
              }
              const loaded = () => { cleanup(); resolve() }
              const failed = (_event: Electron.Event, code: number, description: string, _url: string, isMainFrame: boolean) => {
                if (!isMainFrame) return
                cleanup()
                reject(new Error(`Failed to load launcher (${code}): ${description}`))
              }
              const destroyed = () => { cleanup(); reject(new Error('Launcher window closed before loading')) }
              contents.once('did-finish-load', loaded)
              contents.on('did-fail-load', failed)
              contents.once('destroyed', destroyed)
            })
          }
          if (window.isDestroyed() || contents.isDestroyed?.()) return
          contents.send('enter-big-picture')
          try {
            await contents.executeJavaScript('!location.search.includes("bootstrap") && !document.fullscreenElement ? document.documentElement.requestFullscreen() : undefined', true)
          } catch (e) {
            this.logger.warn(e as Error)
          }
        }
        open().catch(e => {
          this.logger.error(e)
          dialog.showErrorBox(t('enterBigPicture'), String(e))
        })
      },
    })
    return Menu.buildFromTemplate(options)
  }

  const getTrayImage = (dark: string, light: string) => {
    const path = nativeTheme.shouldUseDarkColors ? dark : light
    if (this.app.platform.os === 'osx') {
      const icon = nativeImage.createFromPath(path)
      return icon.resize({ width: 20, height: 20 })
    }
    return path
  }

  this.app.waitEngineReady().then(async () => {
    const tray = new Tray(getTrayImage(darkTray, lightTray))
    this.tray = tray

    this.app.registry.get(BaseService).then(service => {
      checkUpdate = () => service.checkUpdate()
      tray.setContextMenu(createMenu())
    })
    this.app.registry.get(kSettings).then(state => {
      state.subscribe('config', () => {
        tray.setToolTip(t('title'))
        tray.setContextMenu(createMenu())
      }).subscribe('localeSet', () => {
        tray.setToolTip(t('title'))
        tray.setContextMenu(createMenu())
      })
    })

    if (this.app.platform.os === 'windows') {
      tray.on('double-click', () => {
        const window = this.mainWin
        if (window && !window.isDestroyed()) {
          if (window.isVisible()) {
            window.focus()
          } else {
            window.show()
            if (this.maximized) {
              window.maximize()
            }
          }
        } else {
          this.requireFocus()
        }
      })
    }

    tray.setToolTip(t('title'))
    tray.setContextMenu(createMenu())

    if (app.dock) {
      app.on('activate', () => {
        if (this.mainWin && !this.mainWin.isDestroyed()) {
          this.mainWin?.show()
        } else if (this.activatedManifest) {
          this.app.deferredWindowOpen = false
          this.activate(this.activatedManifest, false)
        }
      })
    }
    app.on('before-quit', () => {
      this.tray?.destroy()
    })
  })

  this.app.on('app-booted', (man) => {
    this.tray?.setImage(getTrayImage(man.iconSets.darkTrayIcon, man.iconSets.trayIcon))
  })
}
