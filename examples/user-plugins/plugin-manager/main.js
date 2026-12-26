module.exports = {
  activate(ctx) {
    ctx.ipc.handle('version', () => ctx.app.version)
  },
}
