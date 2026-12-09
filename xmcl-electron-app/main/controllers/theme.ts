import { ElectronController } from '@/ElectronController'
import { ControllerPlugin } from './plugin'
import { nativeTheme } from 'electron'
import { kSettings } from '@xmcl/runtime/settings'

export const themePlugin: ControllerPlugin = function (this: ElectronController) {
  const logger = this.app.getLogger('theme')
  this.app.waitEngineReady().then(async () => {
    const settings = await this.app.registry.get(kSettings)
    const setTheme = (theme: string) => {
      if (theme === 'dark' || theme === 'light' || theme === 'system') {
        nativeTheme.themeSource = theme
      } else {
        logger.warn(`Cannot set theme source to unexpected value ${theme}. Use dark as default.`)
        nativeTheme.themeSource = 'dark'
      }
    }
    settings.subscribe('config', (config) => { if (config.theme !== undefined) setTheme(config.theme) })
      .subscribe('themeSet', setTheme)
    setTheme(settings.theme)
  })
}
