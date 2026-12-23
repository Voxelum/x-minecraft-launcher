import { computed, effectScope, nextTick, shallowRef } from 'vue'
import { expect, it, vi } from 'vitest'
import { useXmclAccount } from './xmclAccount'

const service = vi.hoisted(() => ({
  getXmclAccountState: vi.fn(),
  checkXmclAccountStorage: vi.fn(),
  authorizeMicrosoft: vi.fn(),
  authorizeProvider: vi.fn(),
  authorizeModrinth: vi.fn(),
  prepareMerge: vi.fn(),
}))
vi.mock('./service', () => ({ useService: () => service }))
vi.mock('@xmcl/runtime-api', () => ({ XmclAccountState: class {}, XmclAccountServiceKey: 'fake' }))

it('preflights Modrinth before OAuth and reconnects a failed subscription without replaying login', async () => {
  vi.stubGlobal('document', new EventTarget())
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('shallowRef', shallowRef)
  const scope = effectScope()
  const state = { account: { id: 'fake' }, subscribe: vi.fn(), subscribeAll: vi.fn(), unsubscribe: vi.fn(), unsubscribeAll: vi.fn(), unref: vi.fn() }
  const failure = { code: 'xmcl_session_storage_failed' }
  service.getXmclAccountState.mockRejectedValueOnce(failure).mockResolvedValueOnce(state)
  service.checkXmclAccountStorage.mockRejectedValueOnce(failure)
  const authenticate = vi.fn()
  try {
    const account = scope.run(useXmclAccount)!
    await nextTick()
    expect(account.storageFailed.value).toBe(true)
    await account.authorizeModrinth(authenticate)
    expect(authenticate).not.toHaveBeenCalled()
    expect(service.authorizeModrinth).not.toHaveBeenCalled()
    const login = account.authorizeModrinth(authenticate)
    expect(account.loginPending.value).toBe(true)
    await login
    await nextTick()
    expect(authenticate).toHaveBeenCalledOnce()
    expect(service.authorizeModrinth).toHaveBeenCalledOnce()
    expect(service.getXmclAccountState).toHaveBeenCalledTimes(2)
    expect(state.subscribeAll).toHaveBeenCalledOnce()
    expect(account.account.value).toEqual(state.account)
    expect(account.error.value).toBeUndefined()
    service.prepareMerge.mockRejectedValueOnce(new Error('fake'))
    await account.prepareMerge()
    expect(account.error.value).toBe('xmclAccount.requestFailed')
    expect(account.storageFailed.value).toBe(false)
    expect(account.loginPending.value).toBe(false)
  } finally {
    scope.stop()
    vi.unstubAllGlobals()
  }
  expect(state.unref).toHaveBeenCalledOnce()
})

it.each(['microsoft', 'modrinth', 'google', 'discord'] as const)(
  'reconnects instead of linking %s until explicitly requested', async (provider) => {
    vi.clearAllMocks()
    vi.stubGlobal('document', new EventTarget())
    vi.stubGlobal('window', new EventTarget())
    vi.stubGlobal('computed', computed)
    vi.stubGlobal('shallowRef', shallowRef)
    const scope = effectScope()
    const state = {
      account: { accountId: 'existing' }, subscribe: vi.fn(), subscribeAll: vi.fn(),
      unsubscribe: vi.fn(), unsubscribeAll: vi.fn(), unref: vi.fn(),
    }
    service.getXmclAccountState.mockRejectedValueOnce({ code: 'xmcl_session_storage_failed' }).mockResolvedValueOnce(state)
    service.checkXmclAccountStorage.mockResolvedValueOnce('existing').mockResolvedValueOnce('existing')
    const authenticate = vi.fn()
    try {
      const account = scope.run(useXmclAccount)!
      const authorize = (id?: string) => provider === 'microsoft' ? account.authorizeMicrosoft(id)
        : provider === 'modrinth' ? account.authorizeModrinth(authenticate, id)
          : account.authorizeProvider(provider, id)
      await nextTick()
      await authorize()
      await nextTick()
      expect(authenticate).not.toHaveBeenCalled()
      expect(service.authorizeMicrosoft).not.toHaveBeenCalled()
      expect(service.authorizeModrinth).not.toHaveBeenCalled()
      expect(service.authorizeProvider).not.toHaveBeenCalled()
      expect(account.account.value).toEqual(state.account)
      expect(account.error.value).toBeUndefined()
      expect(state.subscribeAll).toHaveBeenCalledOnce()
      await authorize(account.account.value?.accountId)
      if (provider === 'microsoft') expect(service.authorizeMicrosoft).toHaveBeenCalledOnce()
      else if (provider === 'modrinth') {
        expect(authenticate).toHaveBeenCalledOnce()
        expect(service.authorizeModrinth).toHaveBeenCalledOnce()
      } else expect(service.authorizeProvider).toHaveBeenCalledWith(provider)
    } finally {
      scope.stop()
      vi.unstubAllGlobals()
    }
  },
)
