import { Exception } from '@xmcl/runtime-api'

export class XmclAccountException extends Exception<{ type: 'xmclAccount'; code: string }> {
  constructor(readonly code: string, message = code, options?: ErrorOptions) {
    super({ type: 'xmclAccount', code }, message, options)
  }
}

export const isExpectedBrowserAuthorizationError = (code: string) =>
  /^(?:access_denied|authorization_declined|user_cancel(?:led|ed)|authorization_timeout|provider_rejected)$/.test(code)

const expectedApiCodes = new Set([
  'access_denied',
  'authorization_declined',
  'authorization_timeout',
  'identity_conflict',
  'insufficient_balance',
  'invalid_refresh_token',
  'oauth_transaction_replayed',
  'provider_rejected',
  'refresh_token_expired',
  'refresh_token_replayed',
  'session_revoked',
  'user_canceled',
  'user_cancelled',
  'xmcl_api_rate_limited',
  'xmcl_account_session_missing',
])

/** A first-party error requires a known business code, not just an HTTP status. */
export function isExpectedXmclAccountApiError(status: number, code: string) {
  return (status >= 400 && status < 500 && expectedApiCodes.has(code)) ||
    // A provider can reject an exchange upstream as well as deny user consent.
    (status === 502 && code === 'provider_rejected')
}
