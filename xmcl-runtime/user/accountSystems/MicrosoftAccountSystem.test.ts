import { describe, expect, it, vi } from 'vitest'
import { AUTHORITY_DEV, AUTHORITY_MICROSOFT, UserException, isDemoUserProfile } from '@xmcl/runtime-api'
import { AnyError } from '@xmcl/utils'
import { getSerializedError } from '~/infra/errors/error_serialize'
import { MicrosoftAccountSystem } from './MicrosoftAccountSystem'
import { MicrosoftMinecraftXboxLoginError, MojangError, ProfileNotFoundError, SetSkinError } from '@xmcl/user'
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

function createMicrosoftFlowSystem(options: {
  getProfile: ReturnType<typeof vi.fn>
  checkGameOwnership?: ReturnType<typeof vi.fn>
  fetch?: ReturnType<typeof vi.fn>
}) {
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const oauth = {
    authenticate: vi.fn().mockResolvedValue({
      result: { accessToken: 'ms-oauth-token', account: { username: 'demo@example.invalid' } },
      extra: undefined,
    }),
  }
  const authenticator = {
    acquireXBoxToken: vi.fn().mockResolvedValue({
      minecraftXstsResponse: {
        Token: 'mc-xsts-token',
        DisplayClaims: { xui: [{ uhs: 'uhs-1', xid: 'xid-1' }] },
      },
      liveXstsResponse: undefined,
    }),
    loginMinecraftWithXBox: vi.fn().mockResolvedValue({
      access_token: 'mc-access-token',
      username: 'mc-user-id',
      expires_in: 86400,
    }),
  }
  const mojangClient = {
    checkGameOwnership: options.checkGameOwnership ?? vi.fn().mockResolvedValue({ items: [] }),
    getProfile: options.getProfile,
  }
  const tokenStorage = {
    get: vi.fn().mockResolvedValue('mc-access-token'),
    put: vi.fn().mockResolvedValue(undefined),
  }
  const app = {
    platform: { os: 'linux' },
    fetch: options.fetch ?? vi.fn().mockResolvedValue({ ok: true, status: 204 }),
    emit: vi.fn(),
  }
  const account = new MicrosoftAccountSystem(
    logger,
    authenticator as any,
    mojangClient as any,
    vi.fn().mockResolvedValue(tokenStorage),
    oauth as any,
    app as any,
  )
  return { account, logger, tokenStorage, app, mojangClient, authenticator }
}

describe('Xbox token exchange diagnostics', () => {
  it('does not serialize malformed XSTS response data or continue login', async () => {
    const { account, authenticator } = createMicrosoftFlowSystem({ getProfile: vi.fn() })
    authenticator.acquireXBoxToken.mockResolvedValueOnce({ minecraftXstsResponse: { Token: 'private-token', DisplayClaims: { xui: [] } } })
    const error = await account.login({ authority: AUTHORITY_MICROSOFT, username: '' }, new AbortController().signal).catch(e => e)
    const ipc = await getSerializedError(error, {})
    expect(ipc).toMatchObject({ exception: { type: 'userExchangeXboxTokenFailed', reason: 'BAD_XSTS' } })
    expect(JSON.stringify(ipc)).not.toContain('private-token')
    expect(authenticator.loginMinecraftWithXBox).not.toHaveBeenCalled()
  })

  it.each([
    [{ stage: 'device', cause: { code: 'ETIMEDOUT' } }, { stage: 'device', reason: 'TIMEOUT', networkCode: 'ETIMEDOUT' }],
    [new Error('Failed to authenticate Xbox device, status code: 503: private-body'), { stage: 'device', status: 503 }],
    [new Error('Failed to authenticate with xbox live, status code: 502: private-body'), { stage: 'user', status: 502 }],
    [{ statusCode: 504, stage: 'xsts', XErr: 2148916233 }, { status: 504, stage: 'xsts' }],
    [new TypeError('fetch failed', { cause: { code: 'UND_ERR_HEADERS_TIMEOUT' } }), { reason: 'TIMEOUT', networkCode: 'UND_ERR_HEADERS_TIMEOUT' }],
    [new Error('net::ERR_CONNECTION_RESET'), { reason: 'NETWORK_ERROR', networkCode: 'ERR_CONNECTION_RESET' }],
    [{ cause: { code: 'ECONNREFUSED' } }, { reason: 'NETWORK_ERROR', networkCode: 'ECONNREFUSED' }],
    [{ XErr: '2148916233', Message: 'private-body', Redirect: 'private-url' }, { xErr: 2148916233, reason: 'NO_XBOX_PROFILE' }],
    [{ XErr: 2148916238 }, { xErr: 2148916238, reason: 'CHILD_ACCOUNT' }],
    [{ XErr: 2148916999, Message: 'private-body' }, { xErr: 2148916999 }],
    [{ XErr: '2148916233private', code: 'private-code', status: 900, message: 'private-body status code: 503' }, {}],
  ] as const)('serializes only safe Xbox diagnostics (#%#)', async (failure, expected) => {
    const { account, authenticator, logger, app } = createMicrosoftFlowSystem({ getProfile: vi.fn() })
    authenticator.acquireXBoxToken.mockRejectedValueOnce(failure)
    const error = await account.login({ authority: AUTHORITY_MICROSOFT, username: '' }, new AbortController().signal).catch(e => e)
    expect(error).toBeInstanceOf(UserException)
    const ipc = await getSerializedError(error, {})
    expect(ipc).toHaveProperty('exception', { type: 'userExchangeXboxTokenFailed', ...expected })
    expect(ipc).not.toHaveProperty('cause')
    expect(JSON.stringify([ipc, logger.warn.mock.calls, app.emit.mock.calls])).not.toContain('private')
    expect(logger.error).not.toHaveBeenCalled()
  })
})

describe('MicrosoftAccountSystem demo account login and refresh', () => {
  it('logs in as a demo account when Minecraft profile is not found', async () => {
    const { account, logger, tokenStorage } = createMicrosoftFlowSystem({
      getProfile: vi.fn().mockRejectedValue(new ProfileNotFoundError({ error: 'NOT_FOUND', errorMessage: 'The server has not found anything matching the request URI' })),
    })

    const profile = await account.login(
      { authority: AUTHORITY_MICROSOFT, username: 'demo@example.invalid' },
      new AbortController().signal,
    )

    expect(profile.authority).toBe(AUTHORITY_MICROSOFT)
    expect(profile.username).toBe('demo@example.invalid')
    expect(profile.profiles).toEqual({})
    expect(profile.selectedProfile).toBe('')
    expect(isDemoUserProfile(profile)).toBe(true)
    expect(tokenStorage.put).toHaveBeenCalledWith(profile, 'mc-access-token')
    expect(logger.warn).toHaveBeenCalledWith(
      'Microsoft account has no Minecraft game profile; logging in as demo mode',
      expect.any(ProfileNotFoundError),
    )
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('still fails login on non-NOT_FOUND profile fetch errors', async () => {
    const serverError = new MojangError({ error: 'INTERNAL_SERVER_ERROR', errorMessage: 'Service unavailable' })
    const { account } = createMicrosoftFlowSystem({
      getProfile: vi.fn().mockRejectedValue(serverError),
    })

    await expect(account.login(
      { authority: AUTHORITY_MICROSOFT, username: 'demo@example.invalid' },
      new AbortController().signal,
    )).rejects.toMatchObject({
      exception: {
        type: 'fetchMinecraftProfileFailed',
        error: 'INTERNAL_SERVER_ERROR',
      },
    })
  })

  it('skips sessionserver join validation when refreshing a valid demo account', async () => {
    const fetch = vi.fn()
    const getProfile = vi.fn()
    const { account } = createMicrosoftFlowSystem({ getProfile, fetch })

    const demoUser = {
      id: 'https://mc-user-id@api.minecraftservices.com/authentication/login_with_xbox',
      username: 'demo@example.invalid',
      invalidated: false,
      authority: AUTHORITY_MICROSOFT,
      expiredAt: Date.now() + 3600_000,
      profiles: {},
      selectedProfile: '',
    }

    const refreshed = await account.refresh(demoUser, new AbortController().signal, { validate: true })
    expect(fetch).not.toHaveBeenCalled()
    expect(getProfile).not.toHaveBeenCalled()
    expect(isDemoUserProfile(refreshed)).toBe(true)
  })

  it('upgrades a demo account to a full profile when force-refreshed after purchase', async () => {
    const { account } = createMicrosoftFlowSystem({
      getProfile: vi.fn().mockResolvedValue({
        id: '1234567890abcdef',
        name: 'NewPlayer',
        skins: [{ state: 'ACTIVE', url: 'https://textures.minecraft.net/skin.png', variant: 'CLASSIC' }],
        capes: [],
      }),
    })

    const demoUser = {
      id: 'https://mc-user-id@api.minecraftservices.com/authentication/login_with_xbox',
      username: 'demo@example.invalid',
      invalidated: false,
      authority: AUTHORITY_MICROSOFT,
      expiredAt: Date.now() + 3600_000,
      profiles: {},
      selectedProfile: '',
    }

    const refreshed = await account.refresh(demoUser, new AbortController().signal, { force: true })
    expect(refreshed.selectedProfile).toBe('1234567890abcdef')
    expect(refreshed.profiles['1234567890abcdef']?.name).toBe('NewPlayer')
    expect(isDemoUserProfile(refreshed)).toBe(false)
  })
})

describe('isDemoUserProfile', () => {
  it('classifies empty user and profileless Microsoft user as demo, but not full Microsoft or offline users', () => {
    expect(isDemoUserProfile({
      id: '',
      username: '',
      authority: '',
      selectedProfile: '',
      profiles: {},
    })).toBe(true)

    expect(isDemoUserProfile({
      id: 'ms-id',
      username: 'demo@example.invalid',
      authority: AUTHORITY_MICROSOFT,
      selectedProfile: '',
      profiles: {},
    })).toBe(true)

    expect(isDemoUserProfile({
      id: 'ms-id',
      username: 'paid@example.invalid',
      authority: AUTHORITY_MICROSOFT,
      selectedProfile: 'uuid-1',
      profiles: {
        'uuid-1': { id: 'uuid-1', name: 'PaidPlayer', textures: { SKIN: { url: '' } } },
      },
    })).toBe(false)

    expect(isDemoUserProfile({
      id: 'offline-id',
      username: 'OfflinePlayer',
      authority: AUTHORITY_DEV,
      selectedProfile: '',
      profiles: {},
    })).toBe(false)
  })
})
