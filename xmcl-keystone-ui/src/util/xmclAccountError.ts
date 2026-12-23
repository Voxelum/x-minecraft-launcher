function storageKey(code: unknown) {
  switch (code) {
    case 'xmcl_secure_storage_unavailable': return 'xmclAccount.storageUnavailable'
    case 'xmcl_msal_storage_failed': return 'xmclAccount.microsoftCacheFailed'
    case 'xmcl_session_storage_failed': return 'xmclAccount.sessionStorageFailed'
  }
}

export function storageErrorKey(error: unknown) {
  if (typeof error === 'string') return storageKey(error)
  if (!error || typeof error !== 'object') return undefined
  const { exception, code, message } = error as { exception?: { code?: unknown }; code?: unknown; message?: unknown }
  return storageKey(exception?.code) ?? storageKey(code) ?? storageKey(message)
}

export function accountErrorKey(...errors: unknown[]) {
  for (const error of errors) {
    const key = storageErrorKey(error)
    if (key) return key
  }
  return errors.some(Boolean) ? 'xmclAccount.requestFailed' : undefined
}
