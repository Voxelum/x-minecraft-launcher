import { type ChildProcess, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { prepareCache } from './AotCache'

const run = promisify(execFile)
const limits = { timeout: 5000, windowsHide: true, maxBuffer: 4194304 }

// Only close an unambiguous window owned by the training JVM.
async function closeWindow(pid: number) {
  if (process.platform === 'win32') {
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'if (!(Get-Process -Id ' + pid + ').CloseMainWindow()) { exit 1 }'], limits)
    return
  }
  if (process.platform === 'darwin') {
    await run('/usr/bin/osascript', ['-e', 'tell application "System Events" to click (first button whose subrole is "AXCloseButton") of front window of (first process whose unix id is ' + pid + ')'], limits)
    return
  }
  throw Error('manual')
}

type Cache = Awaited<ReturnType<typeof prepareCache>>
export class AotTraining {
  cache?: Cache
  child?: ChildProcess
  private reason = ''
  private timer?: ReturnType<typeof setTimeout>
  private closing = false
  private forceAllowed = false
  private finished = false

  constructor(private notify: (phase: string) => void, private release: () => void, private killClient: (child: ChildProcess, force: boolean) => void, private requestClose = closeWindow) {}

  check() {
    if (this.reason) throw Error(this.reason)
  }

  async finish(status: string) {
    if (this.finished) return
    this.finished = true
    clearTimeout(this.timer)
    try {
      await this.cache?.cleanup?.()
    } catch {
      status = 'cleanup'
    } finally {
      this.release()
      this.notify(status)
    }
  }

  async cancel(force = false, reason = 'cancelled') {
    if (this.finished || (force && !this.forceAllowed)) return
    if (this.reason === reason && !force) return
    this.reason = reason
    if (reason === 'timeout') return this.close()
    this.stopChild(force)
  }

  private stopChild(force: boolean) {
    const child = this.child
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
    this.notify('cancelling')
    this.waitForExit(10000)
    try {
      this.killClient(child, force)
    } catch {
      clearTimeout(this.timer)
      this.forceAllowed = true
      this.notify('stuck')
    }
  }

  private waitForExit(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.forceAllowed = true
      this.notify('stuck')
    }, ms)
  }

  private async close() {
    const pid = this.child?.pid
    if (!pid || this.finished || this.reason === 'cancelled') return
    this.closing = true
    this.waitForExit(120000)
    try {
      await this.requestClose(pid)
    } catch {
      if (!this.finished && !this.child?.killed) {
        this.notify('manual')
      }
    }
  }

  watch(child: ChildProcess) {
    this.child = child
    if (!this.reason) this.notify('loading')
    let stable = false
    let reloading = false
    let crashed = false
    const timeout = () => void this.cancel(false, 'timeout')
    this.timer = setTimeout(timeout, 600000)
    // PrintCompilation emits the dotted method name only when compiled.
    // Its startup banner uses slashes and must never start the countdown.
    for (const stream of [child.stdout, child.stderr]) {
      let tail = ''
      stream?.on('data', (data: Buffer) => {
        const lines = (tail + data.toString()).split(/\r?\n/)
        tail = (lines.pop() ?? '').slice(-4096)
        for (const line of lines) {
          if (line.includes('#@!@# Game crashed!')) crashed = true
          if (this.closing || this.reason) continue
          if (line.includes('Reloading ResourceManager:')) {
            reloading = true
            stable = false
            clearTimeout(this.timer)
            this.timer = setTimeout(timeout, 600000)
          }
          if (reloading && !stable && this.cache?.menuLog?.test(line)) {
            stable = true
            this.notify('waiting')
            clearTimeout(this.timer)
            this.timer = setTimeout(() => void this.close(), 20000)
          }
        }
      })
    }
    child.once('close', async (code, signal) => {
      clearTimeout(this.timer)
      if (this.reason) return this.finish(this.reason)
      if (signal || code !== 0 || crashed) return this.finish('crash')
      if (!stable || !this.closing) return this.finish('interrupted')
      if (!this.cache?.assemble || !this.cache.publish) return this.finish('generationFailed')
      this.forceAllowed = false
      this.notify('generating')
      this.waitForExit(180000)
      try {
        const builder = this.child = this.cache.assemble()
        let errors = ''
        builder.stdout?.resume()
        builder.stderr?.on('data', b => { errors = (errors + b).slice(-4096) })
        const ok = await new Promise<boolean>(resolve => {
          builder.once('error', () => resolve(false))
          builder.once('close', (code, signal) => resolve(!signal && code === 0))
        })
        clearTimeout(this.timer)
        if (this.reason) return this.finish(this.reason)
        if (!ok) return this.finish(/No space left|disk full/i.test(errors) ? 'space' : 'generationFailed')
        this.notify('hashing')
        await this.cache.publish(() => this.check())
        await this.finish('complete')
      } catch (e) {
        await this.finish(this.reason || ((e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'space' : 'verify'))
      }
    })
    // Cancellation can arrive while the launcher is awaiting the spawned child.
    if (this.reason === 'cancelled') this.stopChild(false)
  }
}
