import { EventEmitter } from 'events'
import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  nativeTheme: { themeSource: 'system' },
}))

vi.mock('electron', () => ({ nativeTheme: mocks.nativeTheme }))
vi.mock('@xmcl/runtime/settings', () => ({ kSettings: Symbol('settings') }))

import { themePlugin } from './theme'

function setupTheme(theme: string) {
  class Settings extends EventEmitter {
    theme = theme

    subscribe(event: string, callback: (...args: unknown[]) => void) {
      this.on(event, callback)
      return this
    }
  }
  const settings = new Settings()
  const warn = vi.fn()
  Reflect.apply(themePlugin, {
    app: {
      getLogger: () => ({ warn }),
      waitEngineReady: async () => {},
      registry: { get: async () => settings },
    },
  }, [])
  return { settings, warn }
}

describe('native theme synchronization', () => {
  it('updates the native theme after startup when settings change', async () => {
    const { settings } = setupTheme('light')
    await vi.waitFor(() => expect(mocks.nativeTheme.themeSource).toBe('light'))

    settings.emit('themeSet', 'system')
    expect(mocks.nativeTheme.themeSource).toBe('system')
    settings.emit('themeSet', 'dark')
    expect(mocks.nativeTheme.themeSource).toBe('dark')
    settings.emit('config', { theme: 'light' })
    expect(mocks.nativeTheme.themeSource).toBe('light')
  })

  it('falls back to dark and warns for an invalid theme', async () => {
    const { warn } = setupTheme('invalid')
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce())
    expect(mocks.nativeTheme.themeSource).toBe('dark')
  })
})
