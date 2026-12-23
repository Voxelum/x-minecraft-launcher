import { UserException, xboxAccountReason, type XboxTokenFailure } from '@xmcl/runtime-api'
import { MicrosoftMinecraftXboxLoginError } from '@xmcl/user'

const timeoutCodes = new Set([
  'ETIMEDOUT', 'ESOCKETTIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT',
  'ERR_CONNECTION_TIMED_OUT', 'ERR_TIMED_OUT', 'CONNECTION_TIMED_OUT', 'TIMED_OUT',
])
const connectionCodes = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ECONNABORTED', 'EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE',
  'UND_ERR_SOCKET', 'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_RESET', 'ERR_CONNECTION_ABORTED', 'ERR_CONNECTION_CLOSED',
  'ERR_NAME_NOT_RESOLVED', 'ERR_INTERNET_DISCONNECTED', 'ERR_NETWORK_CHANGED', 'ERR_PROXY_CONNECTION_FAILED',
  'ERR_TUNNEL_CONNECTION_FAILED', 'ERR_ADDRESS_UNREACHABLE', 'ERR_FAILED', 'CONNECTION_RESET', 'CONNECTION_CLOSED',
  'NAME_NOT_RESOLVED', 'INTERNET_DISCONNECTED', 'PROXY_CONNECTION_FAILED', 'NETWORK_CHANGED', 'SOCKET_NOT_CONNECTED',
])

/** Flatten only allowlisted diagnostics. Neither raw causes nor response bodies belong in IPC. */
export function classifyXboxFailure(error: unknown): XboxTokenFailure {
  const result: XboxTokenFailure = { type: 'userExchangeXboxTokenFailed' }
  // Undici wraps network errors in TypeError('fetch failed'); Electron uses net::ERR_*.
  for (let depth = 0; depth < 5 && error && typeof error === 'object'; depth++) {
    const e = error as Record<string, unknown>
    const message = typeof e.message === 'string' ? e.message : ''
    // Older @xmcl/user versions only expose the status in a fixed message prefix.
    const legacy = /^Failed to (authenticate Xbox device|authenticate with xbox live|authorize with xbox live), status code: (\d{3})\b/i.exec(message)
    const stage = e.stage ?? legacy?.[1].toLowerCase()
    if (stage === 'user' || stage === 'authenticate with xbox live') result.stage = 'user'
    if (stage === 'device' || stage === 'authenticate xbox device') result.stage = 'device'
    if (stage === 'xsts' || stage === 'authorize with xbox live') result.stage = 'xsts'
    const status = e.status ?? e.statusCode ?? Number(legacy?.[2])
    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) result.status = status
    const xErr = typeof e.XErr === 'string' && /^\d{1,10}$/.test(e.XErr) ? Number(e.XErr) : e.XErr
    if (typeof xErr === 'number' && Number.isInteger(xErr) && xErr > 0 && xErr <= 0xffffffff && !(result.status && result.status >= 500)) {
      result.xErr = xErr
      result.reason = xboxAccountReason(xErr)
    }
    if (result.status || result.xErr) return result
    const code = /^(?:net::)?(ERR_[A-Z_]+)\b/.exec(message)?.[1] ?? (typeof e.code === 'string' ? e.code : '')
    if (timeoutCodes.has(code) || e.name === 'TimeoutError') {
      return { ...result, reason: 'TIMEOUT', networkCode: timeoutCodes.has(code) ? code : 'TIMED_OUT' }
    }
    if (connectionCodes.has(code)) return { ...result, reason: 'NETWORK_ERROR', networkCode: code }
    if (message === 'fetch failed') result.reason = 'NETWORK_ERROR'
    error = e.cause
  }
  return result
}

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
