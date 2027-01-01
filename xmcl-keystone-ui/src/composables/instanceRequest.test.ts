import { describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { useInstanceRequest } from './instanceRequest'
import { useServerControlState } from './serverControlState'

function deferred() {
  let resolve!: (value: string) => void
  let reject!: (error: Error) => void
  const promise = new Promise<string>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

describe('instance-bound requests', () => {
  it('discards a delayed A download after A → B → A and after unmount', async () => {
    const scope = effectScope()
    const path = ref('A')
    const request = scope.run(() => useInstanceRequest(path))!
    const show = vi.fn()
    const first = deferred()
    const download = request.run(() => first.promise, show)
    path.value = 'B'
    expect(request.pending.value).toBe(false)
    path.value = 'A'
    first.resolve('old.zip')
    await download
    const late = request.run(async () => 'late.mrpack', show)
    scope.stop()
    await late
    expect(show).not.toHaveBeenCalled()
  })

  it('keeps the newest preview, ignoring stale errors, busy resets and out-of-order successes', async () => {
    const scope = effectScope()
    const preview = scope.run(() => useInstanceRequest())!
    const accept = vi.fn()
    const fail = vi.fn()
    const older = deferred()
    const failing = deferred()
    const latest = deferred()
    const old = preview.run(() => older.promise, accept, fail)
    preview.invalidate()
    const error = preview.run(() => failing.promise, accept, fail)
    const current = preview.run(() => latest.promise, accept, fail)
    failing.reject(new Error('stale'))
    await error
    expect(fail).not.toHaveBeenCalled()
    expect(preview.pending.value).toBe(true)
    latest.resolve('B')
    await current
    older.resolve('A')
    await old
    expect(accept.mock.calls).toEqual([['B']])
    expect(preview.pending.value).toBe(false)
    scope.stop()
  })

  it('finishes installation on A without launching or clearing the busy state of B', async () => {
    const scope = effectScope()
    const path = ref('A')
    const instance = ref({ instanceType: 'serverInstance', creationDate: 1 })
    const controls = scope.run(() => useServerControlState(path, instance))!
    const launch = vi.fn()
    const prepared = deferred()
    const finishA = controls.beginInstall()
    const current = controls.captureServer()
    const install = prepared.promise.then(() => {
      if (current()) launch(path.value)
    }).finally(finishA)
    path.value = 'B'
    const finishB = controls.beginInstall()
    prepared.resolve('A')
    await install
    expect(launch).not.toHaveBeenCalled()
    expect(controls.serverInstalling.value).toBe(true)
    finishB()
    path.value = 'A'
    expect(controls.serverInstalling.value).toBe(false)
    expect(current()).toBe(false)
    const next = controls.captureServer()
    expect(next()).toBe(true)
    instance.value.creationDate++
    expect(next()).toBe(false)
    scope.stop()
  })
})
