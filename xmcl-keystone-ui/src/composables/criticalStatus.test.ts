import { Settings, type SharedState } from '@xmcl/runtime-api'
import { computed, shallowRef, triggerRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCriticalStatus } from './criticalStatus'

describe('useCriticalStatus', () => {
  afterEach(() => vi.unstubAllGlobals())

  function statusFor(settings: SharedState<Settings> | undefined) {
    vi.stubGlobal('computed', computed)
    const state = shallowRef(settings)
    return { state, ...useCriticalStatus(state) }
  }

  it('does not treat unloaded settings as a closed database', () => {
    expect(statusFor(undefined).databaseFailed.value).toBe(false)
  })

  it('does not warn while the resource database is still opening', () => {
    const settings = new Settings()
    expect(settings.databaseReady).toBeNull()
    expect(statusFor(settings as SharedState<Settings>).databaseFailed.value).toBe(false)
  })

  it('keeps pending readiness in JSON snapshots and tolerates a missing field', () => {
    const snapshot = JSON.parse(JSON.stringify(new Settings()))
    expect(snapshot.databaseReady).toBeNull()
    expect(statusFor(snapshot).databaseFailed.value).toBe(false)
    delete snapshot.databaseReady
    expect(statusFor(snapshot).databaseFailed.value).toBe(false)
  })

  it('still reports a closed database after a real open failure', () => {
    const settings = new Settings()
    settings.databaseReadySet(false)
    expect(statusFor(settings as SharedState<Settings>).databaseFailed.value).toBe(true)
  })

  it('tracks a successful start and a subsequent failure without recreating the status', () => {
    const settings = new Settings()
    const { state, databaseFailed } = statusFor(undefined)
    expect(databaseFailed.value).toBe(false)
    state.value = settings as SharedState<Settings>
    expect(databaseFailed.value).toBe(false)
    // syncableState applies incoming mutations in place and triggers the shallow ref.
    settings.databaseReadySet(true)
    triggerRef(state)
    expect(databaseFailed.value).toBe(false)
    settings.databaseReadySet(false)
    triggerRef(state)
    expect(databaseFailed.value).toBe(true)
  })
})
