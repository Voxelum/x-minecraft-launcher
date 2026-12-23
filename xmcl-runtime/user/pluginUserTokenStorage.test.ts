import { AUTHORITY_DEV, AUTHORITY_MICROSOFT, normalizeUserId, type UserProfile } from '@xmcl/runtime-api'
import { expect, it, vi } from 'vitest'
import { pluginUserTokenStorage } from './pluginUserTokenStorage'
import type { UserTokenStorage } from './userTokenStore'

it('keeps offline placeholders independent of a locked keychain without bypassing online storage', async () => {
  const locked = new Error('secure_storage_unavailable')
  const secretStorage = { get: vi.fn().mockRejectedValue(locked), put: vi.fn().mockRejectedValue(locked) }
  const create = async () => {
    const register = vi.fn()
    await pluginUserTokenStorage({ registry: { register }, secretStorage } as any, {} as any)
    return register.mock.calls[0][1] as UserTokenStorage
  }
  const offline = { authority: AUTHORITY_DEV, id: 'OFFLINE' } as UserProfile
  const store = await create()
  await store.put(offline, 'placeholder')
  expect(await store.get(offline)).toBe('placeholder')
  const restarted = await create()
  const restored = { ...offline, id: normalizeUserId(offline.id, offline.authority) }
  expect(await restarted.get(restored)).toMatch(/^[a-f0-9]{32}$/)
  expect(secretStorage.get).not.toHaveBeenCalled()
  expect(secretStorage.put).not.toHaveBeenCalled()
  const online = { ...offline, authority: AUTHORITY_MICROSOFT }
  await expect(store.get(online)).rejects.toBe(locked)
  await expect(store.put(online, 'sample')).rejects.toBe(locked)
})
