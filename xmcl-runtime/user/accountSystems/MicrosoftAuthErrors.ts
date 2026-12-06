import { UserException } from '@xmcl/runtime-api'
import { MicrosoftMinecraftXboxLoginError } from '@xmcl/user'

export function isAccountSuspendedError(error: unknown): error is MicrosoftMinecraftXboxLoginError {
  if (!(error instanceof MicrosoftMinecraftXboxLoginError) || error.status !== 403) return false
  try {
    return JSON.parse(error.body)?.details?.reason === 'ACCOUNT_SUSPENDED'
  } catch {
    return false
  }
}

export function isUserCanceledError(error: unknown) {
  const candidate = error as { errorCode?: unknown; message?: unknown } | undefined
  return candidate?.errorCode === 'user_canceled' || candidate?.errorCode === 'user_cancelled' ||
    (typeof candidate?.message === 'string' &&
      (/\buser_cancel(?:led|ed)\b/.test(candidate.message) ||
        candidate.message === 'Microsoft authorization window was closed.'))
}

export function isNetworkError(error: unknown) {
  const candidate = error as { errorCode?: unknown; message?: unknown } | undefined
  return candidate?.errorCode === 'network_error' ||
    (typeof candidate?.message === 'string' && /\bnetwork_error\b/.test(candidate.message))
}

const oauthFailureCodes = /\b(?:access_denied|authorization_declined|authorization_timeout|consent_required|device_code_expired|endpoints_resolution_error|expired_token|interaction_required|invalid_grant|invalid_request|login_required|network_error|server_error|user_cancel(?:led|ed))\b/i
const consentDeniedMessage = /^The user has denied access to the scope requested by the client application\.?$/i
const oauthErrorNames = new Set([
  'MicrosoftOLoginMicrosoftError', 'AuthError', 'ClientAuthError', 'ServerError',
  'ClientConfigurationError', 'InteractionRequiredAuthError',
])

export function isExpectedMicrosoftOAuthError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  if (error.name === 'MicrosoftOAuthAccountMismatch' || error.name === 'MicrosoftOAuthSlientFailed' ||
      error.name === 'AuthCodeTimeoutError') return true
  if (error.message === 'Microsoft authorization window was closed.' || consentDeniedMessage.test(error.message)) return true
  const code = (error as Error & { errorCode?: unknown }).errorCode
  // MSAL may put the OAuth status only in the message after post_request_failed.
  return (typeof code === 'string' && oauthFailureCodes.test(code)) ||
    (oauthErrorNames.has(error.name) && (oauthFailureCodes.test(error.message) ||
      (error.name === 'ClientAuthError' && /\bNetwork request failed\b/i.test(error.message))))
}

export function toMicrosoftTokenException(error: unknown, message = 'Failed to acquire Microsoft access token') {
  if (error instanceof Error && error.name === 'MicrosoftOAuthAccountMismatch') {
    return new UserException({ type: 'userMicrosoftAccountMismatch' }, error.message, { cause: error })
  }
  return new UserException({
    type: 'userAcquireMicrosoftTokenFailed',
    reason: isUserCanceledError(error) ? 'USER_CANCELED' : isNetworkError(error) ? 'NETWORK_ERROR' : undefined,
  }, message, { cause: error })
}

/** Electron's loadURL rejection can race the close event and embeds the OAuth URL. */
export function normalizeMicrosoftWebViewLoadError(error: Error) {
  const code = 'code' in error && typeof error.code === 'string' ? error.code : ''
  if (code === 'ERR_ABORTED') {
    return Object.assign(new Error('Microsoft authorization page was interrupted.'), { errorCode: 'user_canceled' })
  }
  if (/^ERR_(?:(?:CONNECTION_|NETWORK_|INTERNET_|PROXY_|QUIC_)[A-Z0-9_]+|FAILED|NAME_NOT_RESOLVED|TIMED_OUT)$/.test(code)) {
    return Object.assign(new Error(`Microsoft authorization page could not be loaded (${code}).`), { errorCode: 'network_error' })
  }
  return error
}
