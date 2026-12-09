import { describe, expect, it, vi } from 'vitest'
import { AUTHORITY_MICROSOFT, UserException } from '@xmcl/runtime-api'
import { AnyError } from '@xmcl/utils'
import { MicrosoftAccountSystem } from './MicrosoftAccountSystem'
import { MicrosoftMinecraftXboxLoginError, SetSkinError } from '@xmcl/user'
import { isAccountSuspendedError, isNetworkError, isUserCanceledError, isExpectedMicrosoftOAuthError, normalizeMicrosoftWebViewLoadError } from './MicrosoftAuthErrors'
import { toSkinUploadException } from './SkinUploadErrors'

describe('isAccountSuspendedError', () => {
  it('recognizes the permanent account suspension response', () => {
    const error = new MicrosoftMinecraftXboxLoginError(
      403,
      JSON.stringify({ details: { reason: 'ACCOUNT_SUSPENDED' } }),
    )

    expect(isAccountSuspendedError(error)).toBe(true)
  })

  it('does not classify unrelated login failures as suspension', () => {
    expect(isAccountSuspendedError(new MicrosoftMinecraftXboxLoginError(403, '{"details":{"reason":"OTHER"}}'))).toBe(false)
    expect(isAccountSuspendedError(new MicrosoftMinecraftXboxLoginError(429, '{"details":{"reason":"ACCOUNT_SUSPENDED"}}'))).toBe(false)
  })
})

describe('isUserCanceledError', () => {
  it('recognizes both MSAL cancellation spellings', () => {
    expect(isUserCanceledError(new Error('user_canceled: account picker closed'))).toBe(true)
    expect(isUserCanceledError(new Error('user_cancelled: authorization closed'))).toBe(true)
    expect(isUserCanceledError(new Error('Microsoft authorization window was closed.'))).toBe(true)
  })

  it('does not classify unrelated authentication errors as cancellation', () => {
    expect(isUserCanceledError(new Error('network_error: request failed'))).toBe(false)
  })
})

describe('isNetworkError', () => {
  it('recognizes MSAL network_error results', () => {
    expect(isNetworkError({ errorCode: 'network_error' })).toBe(true)
    expect(isNetworkError(new Error('network_error: token endpoint unreachable'))).toBe(true)
  })

  it('does not classify user cancellation as a network error', () => {
    expect(isNetworkError(new Error('user_canceled: account picker closed'))).toBe(false)
  })
})

describe('toSkinUploadException', () => {
  it.each([
    ['Invalid image data', 'INVALID_IMAGE'],
    ['Content Type [text/plain] not allowed', 'REQUEST_REJECTED'],
  ] as const)('wraps %s as a typed %s skin failure', (message, reason) => {
    expect(toSkinUploadException(
      new SetSkinError(`Fail to set skin ${message}`, { errorMessage: message }),
    )).toMatchObject({
      exception: {
        type: 'userSetSkinFailed',
        reason,
      },
    })
  })

  it('keeps the failure compatible with the telemetry exception filter', () => {
    expect(toSkinUploadException(
      new SetSkinError('Fail to set skin Banned skin image', { errorMessage: 'Banned skin image' }),
    )?.name).toBe('UserException')
  })
})

function createMicrosoftAccountSystem(error: Error) {
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const oauth = { authenticate: vi.fn().mockRejectedValue(error) }
  const account = new MicrosoftAccountSystem(logger, {} as any, {} as any, vi.fn(), oauth as any, { platform: { os: 'linux' } } as any)
  return { account, logger }
}

describe('MicrosoftAccountSystem OAuth failures', () => {
  it.each([
    new Error('The user has denied access to the scope requested by the client application.'),
    ...['invalid_request', 'expired_token', 'invalid_grant', 'authorization_declined'].map((code) => new AnyError('AuthError', `post_request_failed: ${code}`)),
    Object.assign(new Error('Localized consent denial'), { errorCode: 'access_denied' }),
    new AnyError('ClientAuthError', 'user_canceled: picker closed'),
  ])('warns and throws a known user exception for %s', async (failure) => {
    const { account, logger } = createMicrosoftAccountSystem(failure)
    const login = account.login({ authority: AUTHORITY_MICROSOFT, username: 'test@example.invalid' }, new AbortController().signal)
    await expect(login).rejects.toBeInstanceOf(UserException)
    await expect(login).rejects.toMatchObject({ exception: { type: 'userAcquireMicrosoftTokenFailed' }, cause: failure })
    expect(logger.warn).toHaveBeenCalledWith('Expected Microsoft login failure', failure)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('tells the user to choose the correct account after a mismatch', async () => {
    const error = new AnyError('MicrosoftOAuthAccountMismatch', 'Microsoft authentication returned a different account.')
    const { account, logger } = createMicrosoftAccountSystem(error)
    await expect(account.login({ authority: AUTHORITY_MICROSOFT, username: 'test@example.invalid' }, new AbortController().signal)).rejects.toMatchObject({
      message: error.message, exception: { type: 'userMicrosoftAccountMismatch' },
    })
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('still error-logs an unexpected launcher failure', async () => {
    const error = new TypeError('unexpected client failure')
    const { account, logger } = createMicrosoftAccountSystem(error)
    await expect(account.login({ authority: AUTHORITY_MICROSOFT, username: 'test@example.invalid' }, new AbortController().signal)).rejects.toBeInstanceOf(UserException)
    expect(logger.error).toHaveBeenCalledWith(error)
  })
})


describe('Electron Microsoft WebView load failures', () => {
  it.each([
    ['ERR_ABORTED', 'user_canceled'],
    ['ERR_FAILED', 'network_error'],
    ['ERR_CONNECTION_RESET', 'network_error'],
  ])('keeps %s expected without logging or serializing the OAuth URL', (code, errorCode) => {
    const raw = Object.assign(new Error(`${code} loading 'https://example.invalid/oauth?state=oauth-state'`), { code })
    const error = normalizeMicrosoftWebViewLoadError(raw)
    expect(error).toMatchObject({ errorCode })
    expect(isExpectedMicrosoftOAuthError(error)).toBe(true)
    expect(error.stack).not.toContain('oauth-state')
    expect(error.cause).toBeUndefined()
  })

  it('still exposes malformed navigation', () => {
    const error = Object.assign(new Error('Invalid navigation URL'), { code: 'ERR_INVALID_URL' })
    expect(normalizeMicrosoftWebViewLoadError(error)).toBe(error)
    expect(isExpectedMicrosoftOAuthError(error)).toBe(false)
  })
})
