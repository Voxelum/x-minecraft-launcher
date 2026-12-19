import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import {
  useDedicatedPollingSuspended,
  findServiceIdForInstance,
  getUnassignedDedicatedServices,
  removeDedicatedServerBinding,
  resolveBoundInstance,
  resolveInstanceBoundService,
  setDedicatedServerBinding,
} from './dedicatedServerBindings'

describe('dedicatedServerBindings', () => {
  it('keeps desktop reconciliation running until a Big Picture panel takes over', async () => {
    const desktop = useDedicatedPollingSuspended(false, ref(true))
    const panel = effectScope()
    const transitions = ref(false)
    const foreground = panel.run(() => useDedicatedPollingSuspended(true, transitions))!
    expect(desktop.value).toBe(false)
    transitions.value = true
    await nextTick()
    expect(foreground.value).toBe(false)
    expect(desktop.value).toBe(true)
    panel.stop()
    expect(desktop.value).toBe(false)
  })

  it('binds serviceId to instancePath with 1:1 uniqueness', () => {
    let map = setDedicatedServerBinding({}, 'dsvc_1', '/instances/alpha')
    expect(map).toEqual({ dsvc_1: '/instances/alpha' })

    // Rebinding another service to the same instance replaces the old binding
    map = setDedicatedServerBinding(map, 'dsvc_2', '/instances/alpha')
    expect(map).toEqual({ dsvc_2: '/instances/alpha' })
    expect(findServiceIdForInstance(map, '/instances/alpha')).toBe('dsvc_2')

    // Rebinding the same service to a new instance updates cleanly
    map = setDedicatedServerBinding(map, 'dsvc_2', '/instances/beta')
    expect(map).toEqual({ dsvc_2: '/instances/beta' })
    expect(findServiceIdForInstance(map, '/instances/alpha')).toBeUndefined()
    expect(findServiceIdForInstance(map, '/instances/beta')).toBe('dsvc_2')
  })

  it('unbinds serviceId and handles missing/deleted instances gracefully', () => {
    const map = setDedicatedServerBinding({}, 'dsvc_1', '/instances/alpha')
    const instances = [
      { path: '/instances/alpha', name: 'Alpha' },
      { path: '/instances/beta', name: 'Beta' },
    ]

    expect(resolveBoundInstance(map, 'dsvc_1', instances)).toEqual({
      path: '/instances/alpha',
      name: 'Alpha',
    })
    // Gracefully returns undefined if instance was deleted or renamed
    expect(resolveBoundInstance(map, 'dsvc_1', [{ path: '/instances/beta', name: 'Beta' }])).toBeUndefined()

    const afterUnbind = removeDedicatedServerBinding(map, 'dsvc_1')
    expect(afterUnbind).toEqual({})
    expect(resolveBoundInstance(afterUnbind, 'dsvc_1', instances)).toBeUndefined()
  })

  it('resolves only explicitly bound active services without cross-instance fallback', () => {
    const services = [
      { serviceId: 'dsvc_1', status: 'active' },
      { serviceId: 'dsvc_2', status: 'cancelled' },
    ]
    const bindings = {
      dsvc_1: '/instances/alpha',
      dsvc_2: '/instances/gamma',
    }

    expect(resolveInstanceBoundService(services, bindings, '/instances/alpha')).toEqual(services[0])
    // Unbound instance must NOT inherit dsvc_1 even if it is the only active server
    expect(resolveInstanceBoundService(services, bindings, '/instances/beta')).toBeUndefined()
    expect(resolveInstanceBoundService([services[0]], {}, '/instances/beta')).toBeUndefined()
    // Non-active bound service returns undefined
    expect(resolveInstanceBoundService(services, bindings, '/instances/gamma')).toBeUndefined()
  })

  it('lists only active services not bound to any live instance', () => {
    const services = [
      { serviceId: 'dsvc_live_bound', status: 'active' },
      { serviceId: 'dsvc_unbound', status: 'active' },
      { serviceId: 'dsvc_deleted_instance', status: 'active' },
      { serviceId: 'dsvc_cancelled', status: 'cancelled' },
    ]
    const bindings = {
      dsvc_live_bound: '/instances/alpha',
      dsvc_deleted_instance: '/instances/removed',
    }
    const instances = [
      { path: '/instances/alpha' },
      { path: '/instances/beta' },
    ]

    expect(getUnassignedDedicatedServices(services, bindings, instances)).toEqual([
      { serviceId: 'dsvc_unbound', status: 'active' },
      { serviceId: 'dsvc_deleted_instance', status: 'active' },
    ])
  })
})
