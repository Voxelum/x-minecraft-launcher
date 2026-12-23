import { computed, effectScope, nextTick, shallowRef } from 'vue'
import { expect, it, vi } from 'vitest'
import { useXmclAccount } from './xmclAccount'

const service = vi.hoisted(() => ({
  getXmclAccountState: vi.fn(),
  checkXmclAccountStorage: vi.fn(),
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
