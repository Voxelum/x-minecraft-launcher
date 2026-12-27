import { Settings, type SharedState } from '@xmcl/runtime-api'
import { computed, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCriticalStatus } from './criticalStatus'

describe('useCriticalStatus', () => {
  afterEach(() => vi.unstubAllGlobals())

  function statusFor(settings: SharedState<Settings> | undefined) {
    vi.stubGlobal('computed', computed)
    return useCriticalStatus(shallowRef(settings))
  }

  it('does not treat unloaded settings as a closed database', () => {
    expect(statusFor(undefined).isOpened.value).toBe(true)
  })

  it('does not warn while the resource database is still opening', () => {
    const settings = new Settings()
    expect(settings.databaseReady).toBeUndefined()
    expect(statusFor(settings as SharedState<Settings>).isOpened.value).toBe(true)
  })

  it('does not warn after a JSON settings snapshot omits a pending databaseReady', () => {
    const snapshot = JSON.parse(JSON.stringify(new Settings())) as SharedState<Settings>
    expect(snapshot.databaseReady).toBeUndefined()
    expect(statusFor(snapshot).isOpened.value).toBe(true)
  })

  it('still reports a closed database after a real open failure', () => {
    const settings = new Settings()
    settings.databaseReadySet(false)
    expect(statusFor(settings as SharedState<Settings>).isOpened.value).toBe(false)
  })

  it('reports the database as opened after a successful start', () => {
    const settings = new Settings()
    settings.databaseReadySet(true)
    expect(statusFor(settings as SharedState<Settings>).isOpened.value).toBe(true)
  })
})
