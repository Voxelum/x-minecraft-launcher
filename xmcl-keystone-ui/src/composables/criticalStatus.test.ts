import { expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { Settings } from '../../../xmcl-runtime-api/src/entities/setting'
import { useCriticalStatus } from './criticalStatus'

it('only warns after an explicit database failure', () => {
  vi.stubGlobal('computed', computed)
  try {
    const settings = ref<Settings>()
    const { databaseFailed } = useCriticalStatus(settings as Parameters<typeof useCriticalStatus>[0])
    expect.soft(databaseFailed.value).toBe(false)
    settings.value = new Settings()
    expect.soft(databaseFailed.value).toBe(false)
    settings.value.databaseReadySet(true)
    expect(databaseFailed.value).toBe(false)
    settings.value.databaseReadySet(false)
    expect(databaseFailed.value).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})
