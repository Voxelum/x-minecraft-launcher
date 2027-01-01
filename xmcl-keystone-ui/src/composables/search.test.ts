import { ref } from 'vue'
import { describe, expect, it } from 'vitest'
import type { RuntimeVersions } from '@xmcl/instance'
import { useSearchModel } from './search'

function makeRuntime(): RuntimeVersions {
  return { minecraft: '1.20.1' } as RuntimeVersions
}

describe('useSearchModel modrinth environment default', () => {
  it('defaults the Modrinth market filter to server-side mods on dedicated servers', () => {
    const instanceType = ref<'clientInstance' | 'serverInstance' | undefined>('clientInstance')
    const model = useSearchModel(ref(makeRuntime()), () => instanceType.value)
    expect(model.modrinthEnvironmentEffective.value).toBe('')

    // Switching the selected instance to a dedicated server applies the
    // default without touching the user-facing (URL-synced) ref.
    instanceType.value = 'serverInstance'
    expect(model.modrinthEnvironment.value).toBe('')
    expect(model.modrinthEnvironmentEffective.value).toBe('server')
  })

  it('keeps an explicit user choice over the server default', () => {
    const model = useSearchModel(ref(makeRuntime()), () => 'serverInstance')
    model.modrinthEnvironment.value = 'client'
    expect(model.modrinthEnvironmentEffective.value).toBe('client')
    model.modrinthEnvironment.value = ''
    expect(model.modrinthEnvironmentEffective.value).toBe('server')
  })

  it('keeps an explicit "all" choice over the server default', () => {
    const model = useSearchModel(ref(makeRuntime()), () => 'serverInstance')
    model.modrinthEnvironment.value = 'all'
    expect(model.modrinthEnvironmentEffective.value).toBe('')
    model.modrinthEnvironment.value = 'client'
    expect(model.modrinthEnvironmentEffective.value).toBe('client')
    model.modrinthEnvironment.value = 'all'
    expect(model.modrinthEnvironmentEffective.value).toBe('')
  })
  it('stays unfiltered on client instances without an explicit choice', () => {
    const model = useSearchModel(ref(makeRuntime()), () => 'clientInstance')
    expect(model.modrinthEnvironmentEffective.value).toBe('')
  })

  it('stays unfiltered when no instance type is provided', () => {
    const model = useSearchModel(ref(makeRuntime()))
    expect(model.modrinthEnvironmentEffective.value).toBe('')
  })
})