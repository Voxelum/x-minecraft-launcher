import { LauncherAppPlugin } from '~/app'
import { UserPluginHost } from './UserPluginHost'

/**
 * Load user-installed plugins from `<appData>/plugins`.
 *
 * This plugin only wires the host into the launcher IPC and lifecycle. All
 * scanning/loading logic lives in `UserPluginHost` so it can be unit tested
 * without an Electron app.
 */
export const pluginUserPlugins: LauncherAppPlugin = (app) => {
  const host = new UserPluginHost(app)
  app.registry.register(UserPluginHost, host)
  const logger = app.getLogger('UserPlugins')
  void host.initialize().catch((e) => {
    logger.warn(e instanceof Error ? e : String(e))
  })

  app.controller.handle('user-plugin:list', async () => {
    await host.initialize()
    return host.list()
  })
  app.controller.handle('user-plugin:read-renderer', async (_event, id: string) => {
    await host.initialize()
    return host.readRenderer(id)
  })
  app.controller.handle('user-plugin:reload', async () => {
    await host.initialize()
    return host.reload()
  })
  app.controller.handle('user-plugin:set-enabled', async (_event, id: string, enabled: boolean) => {
    await host.initialize()
    return host.setEnabled(id, enabled)
  })
  app.controller.handle('user-plugin:open-directory', async () => {
    await host.openDirectory()
  })
  app.controller.handle('user-plugin:invoke', async (_event, id: string, channel: string, ...payload: any[]) => {
    await host.initialize()
    return host.invoke(id, channel, ...payload)
  })
  app.controller.handle('user-plugin:send', async (_event, id: string, channel: string, ...payload: any[]) => {
    await host.initialize()
    return host.send(id, channel, ...payload)
  })
  app.controller.handle('user-plugin:report-error', (_event, id: string, message: string) => {
    host.reportError(id, message)
  })
  app.controller.handle('user-plugin:log', (_event, id: string, level: 'log' | 'warn' | 'error', message: string) => {
    host.logFromRenderer(id, level, message)
  })

  app.registryDisposer(() => host.dispose())
}
