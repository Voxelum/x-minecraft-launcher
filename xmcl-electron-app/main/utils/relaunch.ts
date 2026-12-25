import { spawn } from 'child_process'
import { app } from 'electron'

/**
 * Exit and start the launcher again, with `args` if they are given.
 *
 * `app.relaunch` starts `process.execPath` once this process is gone. For an AppImage that path is
 * inside its temporary mount, which is removed on exit, so nothing would start. Start the AppImage
 * file itself instead.
 */
export function relaunch(args?: string[]) {
  const appImage = process.env.APPIMAGE
  if (appImage) {
    // The new process must not find this one still holding the lock, or it would quit
    app.releaseSingleInstanceLock()
    spawn(appImage, args ?? process.argv.slice(1), { detached: true, stdio: 'ignore' }).unref()
  } else {
    app.relaunch({ args })
  }
  app.exit(0)
}
