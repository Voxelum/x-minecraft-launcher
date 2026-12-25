import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  calls: [] as string[],
  relaunch: vi.fn(),
  spawn: vi.fn(),
  unref: vi.fn(),
}))
vi.mock('electron', () => ({
  app: {
    relaunch: mocks.relaunch,
    releaseSingleInstanceLock: () => mocks.calls.push('release'),
    exit: () => mocks.calls.push('exit'),
  },
}))
vi.mock('child_process', () => ({ spawn: mocks.spawn }))
import { relaunch } from './relaunch'

describe('relaunch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.calls.length = 0
    mocks.relaunch.mockImplementation(() => { mocks.calls.push('relaunch') })
    mocks.spawn.mockImplementation(() => {
      mocks.calls.push('spawn')
      return { unref: mocks.unref }
    })
  })
  afterEach(() => vi.unstubAllEnvs())

  it('starts the AppImage file instead of the binary in its temporary mount', () => {
    vi.stubEnv('APPIMAGE', '/opt/my apps/xmcl.AppImage')
    relaunch(['--migrate', '/data/xmcl'])
    expect(mocks.spawn).toHaveBeenCalledWith('/opt/my apps/xmcl.AppImage', ['--migrate', '/data/xmcl'], {
      detached: true,
      stdio: 'ignore',
    })
    expect(mocks.unref).toHaveBeenCalledOnce()
    expect(mocks.calls).toEqual(['release', 'spawn', 'exit'])
  })

  it('keeps the current arguments of an AppImage when none are given', () => {
    vi.stubEnv('APPIMAGE', '/opt/xmcl.AppImage')
    relaunch()
    expect(mocks.spawn.mock.calls[0][1]).toEqual(process.argv.slice(1))
  })

  it('uses the Electron relaunch outside of an AppImage', () => {
    vi.stubEnv('APPIMAGE', '')
    relaunch(['--migrate', '/data/xmcl'])
    expect(mocks.relaunch).toHaveBeenCalledWith({ args: ['--migrate', '/data/xmcl'] })
    expect(mocks.spawn).not.toHaveBeenCalled()
    expect(mocks.calls).toEqual(['relaunch', 'exit'])
  })
})
