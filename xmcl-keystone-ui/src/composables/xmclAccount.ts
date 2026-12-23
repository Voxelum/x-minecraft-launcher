import {
  XmclAccountServiceKey,
  XmclAccountState,
  type XmclOAuthProvider,
} from '@xmcl/runtime-api'
import type { InjectionKey } from 'vue'
import { accountErrorKey } from '@/util/xmclAccountError'
import { useService } from './service'
import { useState } from './syncableState'

export const kXmclAccount: InjectionKey<ReturnType<typeof useXmclAccount>> = Symbol('XmclAccount')

export function useXmclAccount() {
  const service = useService(XmclAccountServiceKey)
  const subscriptionAttempt = shallowRef(0)
  const {
    state,
    isValidating,
    error: stateError,
  } = useState(
    () => {
      // Let useState's watchEffect own cleanup on an explicit reconnect.
      void subscriptionAttempt.value
      return service.getXmclAccountState()
    },
    class extends XmclAccountState {
      override snapshot(snapshot: Parameters<XmclAccountState['snapshot']>[0]) {
        super.snapshot(snapshot)
      }

      override identityConflict(conflict: Parameters<XmclAccountState['identityConflict']>[0]) {
        super.identityConflict(conflict)
      }

      override operationError(error: Parameters<XmclAccountState['operationError']>[0]) {
        super.operationError(error)
      }

      override mergePrepared(preview: Parameters<XmclAccountState['mergePrepared']>[0]) {
        super.mergePrepared(preview)
      }

      override mergeQueued(taskId: string) {
        super.mergeQueued(taskId)
      }

      override clearError() {
        super.clearError()
      }

      override guest() {
        super.guest()
      }
    },
  )
  const actionError = shallowRef<Error>()
  const busy = shallowRef(false)

  const loginPending = shallowRef(false)
  const error = computed(() => accountErrorKey(actionError.value, state.value?.error, stateError.value))

  async function login(action: () => Promise<void>) {
    if (busy.value) return
    loginPending.value = true
    try {
      await run(action)
    } finally {
      loginPending.value = false
    }
  }

  async function run(action: () => Promise<void>) {
    if (busy.value) return
    busy.value = true
    actionError.value = undefined
    try {
      await action()
      if (!state.value) subscriptionAttempt.value++
    } catch (error) {
      actionError.value = error as Error
    } finally {
      busy.value = false
    }
  }

  const account = computed(() => state.value?.account)
  const identities = computed(() => state.value?.identities ?? [])
  const session = computed(() => state.value?.session)
  const conflict = computed(() => state.value?.conflict)
  const mergePreview = computed(() => state.value?.mergePreview)
  const mergeTaskId = computed(() => state.value?.mergeTaskId)
  const sessionExpired = computed(() => {
    const expiresAt = session.value?.expiresAt
    return !!expiresAt && Date.parse(expiresAt) <= Date.now()
  })

  return {
    account,
    identities,
    session,
    conflict,
    mergePreview,
    mergeTaskId,
    sessionExpired,
    busy,
    isValidating,
    error,
    loginPending,
    storageFailed: computed(() => !!error.value && error.value !== 'xmclAccount.requestFailed'),
    authorizeMicrosoft: () => login(service.authorizeMicrosoft),
    authorizeModrinth: (authenticate: () => Promise<void>) => login(async () => {
      await service.checkXmclAccountStorage()
      await authenticate()
      await service.authorizeModrinth()
    }),
    authorizeProvider: (provider: Extract<XmclOAuthProvider, 'google' | 'discord'>) =>
      login(() => service.authorizeProvider(provider)),
    prepareMerge: () => run(service.prepareMerge),
    confirmMerge: () => run(service.confirmMerge),
    refreshAccount: () => run(service.refreshAccount),
    refreshSession: () => run(service.refreshSession),
    revokeSession: (allDevices = false) => run(() => service.revokeSession(allDevices)),
  }
}
