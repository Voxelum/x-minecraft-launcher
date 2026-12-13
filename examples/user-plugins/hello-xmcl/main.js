/**
 * The optional main-process part of the plugin.
 *
 * This runs in the Electron main process with normal Node.js privileges (it
 * can `require('fs')`, Electron APIs, etc.), exactly like a launcher
 * extension. It is plain JavaScript: edit the file, save, and the launcher
 * reloads it.
 */
module.exports = {
  activate(ctx) {
    ctx.logger.log(`hello-xmcl main activated on ${ctx.app.platform.os} (launcher ${ctx.app.version})`)

    // Callable from the renderer with `ctx.ipc.invoke('ping', '...')`.
    ctx.ipc.handle('ping', (from) => `pong from the main process (${from || 'renderer'})`)

    // Every launcher main-process event is available, e.g. app boot, service
    // calls, install progress, etc.
    ctx.on('app-booted', (manifest) => {
      ctx.logger.log(`hello-xmcl: ${manifest.name} booted`)
    })
  },

  deactivate() {
    // Called before a hot reload or when the plugin is disabled.
  },
}
