import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProviderCredentialExchangeCache } from './ProviderCredentialExchangeCache'
import { XmclAccountApiError, XmclAccountSessionResponseError } from './XmclAccountApi'
import { generateXmclDpopKey, serializeXmclDpopKey } from './XmclAccountDpop'
import { XmclAccountException } from './XmclAccountErrors'
import { getSerializedError } from '~/infra/errors/error_serialize'

const oauth = vi.hoisted(() => ({
  authenticate: vi.fn(),
  constructorArgs: [] as unknown[][],
}))

vi.mock('~/app', () => ({
  Inject: () => () => {},
  LauncherApp: class {},
  LauncherAppKey: Symbol('LauncherAppKey'),
}))

vi.mock('~/service', () => ({
  ExposeServiceKey: () => () => {},
  ServiceStateManager: class {},
  Singleton: () => () => {},
  StatefulService: class {
    app: any
    state: any
    private initializer?: () => Promise<void>

    constructor(app: any, createState: () => any, initializer?: () => Promise<void>) {
      this.app = app
      this.state = createState()
      this.initializer = initializer
    }

    async initialize() {
      await this.initializer?.()
    }

    warn(message: string) {
      this.app.getLogger().warn(message)
    }

    error(error: Error) {
      this.app.getLogger().error(error)
    }
  },
}))

vi.mock('~/user/accountSystems/MicrosoftOAuthClient', () => ({
  MICROSOFT_GRAPH_USER_READ_SCOPE: 'User.Read',
  MicrosoftOAuthClient: class {
    constructor(...args: unknown[]) {
      oauth.constructorArgs.push(args)
    }

    authenticate = oauth.authenticate
  },
}))

const { XmclAccountService, kXmclSessionAuthorization } = await import('./XmclAccountService')

function createXmclService(stubBootstrapCredential = true) {
  const nativeWindowHandle = Buffer.from('native-window')
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const app = {
    controller: {
      getNativeWindowHandle: vi.fn(() => nativeWindowHandle),
      openMicrosoftLogin: vi.fn(),
      getLoginSuccessHTML: () => 'OK',
    },
    serverPort: Promise.resolve(25555),
    shell: { openInBrowser: vi.fn() },
    emit: vi.fn(),
    fetch: vi.fn(),
    getLogger: vi.fn(() => logger),
    protocol: { registerHandler: vi.fn() },
    registry: {
      get: vi.fn(),
    },
    secretStorage: { get: vi.fn().mockResolvedValue(''), put: vi.fn() },
  }
  const store = { registerStatic: vi.fn((state) => state) }
  const service = new XmclAccountService(app as any, store as any)
  if (stubBootstrapCredential) {
    vi.spyOn(service as any, 'bootstrapCredential').mockResolvedValue(undefined)
  }
  return { app, logger, nativeWindowHandle, service }
}

it('registers the server-approved browser OAuth callback path', () => {
  const { app } = createXmclService()
  const handler = app.protocol.registerHandler.mock.calls[0]?.[1]
  const response: Record<string, unknown> = {}

  handler({
    request: {
      url: new URL('xmcl://launcher/commercial-auth?state=unknown'),
    },
    response,
  })

  expect(response.status).toBe(400)
})

function createAuthResult(provider: 'microsoft' | 'modrinth', accountId: string) {
  return {
    account: { accountId, status: 'active' as const, createdAt: '2026-07-23T00:00:00.000Z' },
    identities: [
      {
        provider,
        linkedBy: 'launcher_bootstrap' as const,
        linkedAt: '2026-07-23T00:00:00.000Z',
      },
    ],
    session: {
      sessionId: `${provider}-session`,
      accountId,
      accessToken: `${provider}-access-token`,
      scopes: [],
      issuedAt: '2026-07-23T00:00:00.000Z',
      expiresAt: new Date(Date.now() + 60 * 60 * 1_000).toISOString(),
    },
  }
}

afterEach(() => {
  oauth.authenticate.mockReset()
  oauth.constructorArgs.length = 0
  vi.restoreAllMocks()
})

describe('ProviderCredentialExchangeCache', () => {
  it('permits re-exchange of the same Microsoft or Modrinth credential after sign-out', () => {
    const cache = new ProviderCredentialExchangeCache()

    cache.remember('microsoft', 'microsoft-credential')
    cache.remember('modrinth', 'modrinth-credential')
    expect(cache.has('microsoft', 'microsoft-credential')).toBe(true)
    expect(cache.has('modrinth', 'modrinth-credential')).toBe(true)

    cache.clear()

    expect(cache.has('microsoft', 'microsoft-credential')).toBe(false)
    expect(cache.has('modrinth', 'modrinth-credential')).toBe(false)
  })
})

describe('XmclAccountService authentication', () => {
  const originalPlatform = process.platform

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
  })

  it('blocks OAuth before storage is available', async () => {
    const { service, app } = createXmclService()
    Object.assign(app.secretStorage, { checkAvailability: vi.fn().mockRejectedValue(new Error('private')) })
    await expect(service.authorizeMicrosoft()).rejects.toMatchObject({ code: 'xmcl_secure_storage_unavailable' })
    await expect(service.authorizeProvider('google')).rejects.toMatchObject({ code: 'xmcl_secure_storage_unavailable' })
    await expect(service.authorizeModrinth()).rejects.toMatchObject({ code: 'xmcl_secure_storage_unavailable' })
    expect(app.secretStorage.get).not.toHaveBeenCalled()
  })

  it('does not publish a new account when a successful exchange cannot be saved', async () => {
    const { service, app } = createXmclService(false)
    const exchange = vi.spyOn((service as any).api, 'launcherExchange').mockResolvedValue(createAuthResult('microsoft', 'sample'))
    oauth.authenticate.mockResolvedValue({ result: { accessToken: 'sample' } })
    app.secretStorage.put.mockRejectedValueOnce(new Error('private'))
    await expect(service.authorizeMicrosoft()).rejects.toMatchObject({ code: 'xmcl_session_storage_failed' })
    expect(exchange).toHaveBeenCalledTimes(1)
    expect(app.secretStorage.put.mock.calls[0][3]).toEqual({ requireEncryption: true })
    expect((service as any).credential).toBeUndefined()
    expect(service.state.account).toBeUndefined()
    expect(service.state.error?.code).toBe('xmcl_session_storage_failed')
  })

  it('keeps QA storage in staging when flights cannot load', async () => {
    vi.stubEnv('XMCL_API_ENV', 'staging')
    try {
      const { service, app } = createXmclService()
      app.registry.get.mockRejectedValue(new Error('offline'))
      await service.initialize()
      expect(app.secretStorage.get).toHaveBeenCalledExactlyOnceWith('xmcl-xmcl-account', 'current-session-staging')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('retries restore without clearing storage or caching an unsaved key', async () => {
    const { service, app } = createXmclService()
    app.secretStorage.get.mockRejectedValueOnce(new Error('private'))
    await expect(service.initialize()).rejects.toMatchObject({ code: 'xmcl_session_storage_failed' })
    expect(app.secretStorage.put).not.toHaveBeenCalled()
    await service.initialize()
    app.secretStorage.put.mockRejectedValueOnce(new Error('private'))
    await expect((service as any).getDpopKey()).rejects.toMatchObject({ code: 'xmcl_session_storage_failed' })
    expect((service as any).dpopKey).toBeUndefined()
  })

  it('blocks cache overwrite and exchange after a swallowed MSAL read error', async () => {
    const { service, app } = createXmclService()
    oauth.authenticate.mockImplementationOnce(async () => {
      const storage = oauth.constructorArgs.at(-1)![6] as any
      app.secretStorage.get.mockRejectedValueOnce(new Error('private'))
      await storage.get('fake', 'fake').catch(() => {})
      await storage.put('fake', 'fake', 'fake').catch(() => {})
      return { result: { accessToken: 'fake' } }
    })
    await expect(service.authorizeMicrosoft()).rejects.toMatchObject({ code: 'xmcl_msal_storage_failed' })
    expect(app.secretStorage.put).not.toHaveBeenCalled()
    expect((service as any).bootstrapCredential).not.toHaveBeenCalled()
  })

  it('authorizes the XMCL Microsoft identity interactively without a game account login', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    oauth.authenticate.mockResolvedValue({ result: { accessToken: 'microsoft-graph-token' } })
    const { service } = createXmclService()
    const bootstrapCredential = vi.mocked((service as any).bootstrapCredential)

    await service.authorizeMicrosoft()

    expect(oauth.authenticate).toHaveBeenCalledWith('', ['User.Read'], {
      useNativeBroker: true,
    })
    expect(bootstrapCredential).toHaveBeenCalledWith('microsoft', 'microsoft-graph-token')
  })

  it.each([
    Object.assign(new Error('user_canceled: picker closed'), { name: 'ClientAuthError', errorCode: 'user_canceled' }),
    new Error('Microsoft authorization window was closed.'),
    Object.assign(new Error('OAuth consent denied'), { errorCode: 'access_denied' }),
    Object.assign(new Error('Different account selected'), { name: 'MicrosoftOAuthAccountMismatch' }),
  ])('preserves the message and classifies cancellation or denial: %s', async (failure) => {
    oauth.authenticate.mockRejectedValue(failure)
    const { service } = createXmclService()
    const error = await service.authorizeMicrosoft().catch((failure) => failure)
    expect(error).toBeInstanceOf(XmclAccountException)
    expect(error.cause).toBe(failure)
    await expect(getSerializedError(error, {})).resolves.toMatchObject({ message: failure.message, code: error.code })
    expect((service as any).bootstrapCredential).not.toHaveBeenCalled()
  })

  it('does not hide unknown Microsoft OAuth errors', async () => {
    const failure = new TypeError('malformed result')
    oauth.authenticate.mockRejectedValue(failure)
    await expect(createXmclService().service.authorizeMicrosoft()).rejects.toBe(failure)
  })

  it('reports missing Together credentials as a typed, compatible session error', async () => {
    const { app, service } = createXmclService()
    const overview = service.getTogetherOverview()
    await expect(overview).rejects.toBeInstanceOf(XmclAccountException)
    await expect(overview).rejects.toMatchObject({
      message: 'xmcl_account_session_missing',
      code: 'xmcl_account_session_missing',
      exception: { type: 'xmclAccount', code: 'xmcl_account_session_missing' },
    })
    expect(app.fetch).not.toHaveBeenCalled()
  })

  it('preserves the provider-denied callback code and message', async () => {
    const { app, service } = createXmclService()
    const begin = vi.spyOn((service as any).api, 'beginBrowserAuthorization').mockResolvedValue({ authorizationUrl: 'https://provider.example.invalid' })
    const authorization = service.authorizeProvider('google')
    const rejection = expect(authorization).rejects.toMatchObject({
      name: 'XmclAccountException', code: 'access_denied', message: 'access_denied',
    })
    await vi.waitFor(() => expect(app.shell.openInBrowser).toHaveBeenCalledOnce())
    const { state } = begin.mock.calls[0][1] as { state: string }
    const callback = app.protocol.registerHandler.mock.calls[0]?.[1]
    callback({ request: { url: new URL(`xmcl://launcher/commercial-auth?state=${state}&error=access_denied`) }, response: {} })
    await rejection
  })

  it('classifies the browser authorization timeout without relabeling it as a backend failure', async () => {
    vi.useFakeTimers()
    try {
      const { app, service } = createXmclService()
      vi.spyOn((service as any).api, 'beginBrowserAuthorization').mockResolvedValue({ authorizationUrl: 'https://provider.example.invalid' })
      const rejection = expect(service.authorizeProvider('discord')).rejects.toMatchObject({
        name: 'XmclAccountException', code: 'authorization_timeout', message: 'authorization_timeout',
      })
      await vi.advanceTimersByTimeAsync(0)
      expect(app.shell.openInBrowser).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
      await rejection
    } finally {
      vi.useRealTimers()
    }
  })

  it('persists the rotated credential when the subsequent account snapshot fails', async () => {
    const { app, logger, service } = createXmclService()
    const previous = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'old-access-token',
      refreshToken: 'old-refresh-token',
      scopes: ['account:read'],
      issuedAt: '2026-07-23T00:00:00.000Z',
      expiresAt: '2026-07-23T00:15:00.000Z',
    }
    const rotated = {
      ...previous,
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
      issuedAt: '2026-07-23T00:15:00.000Z',
      expiresAt: '2026-07-23T00:30:00.000Z',
    }
    ;(service as any).credential = previous
    ;(service as any).state.snapshot({
      account: {
        accountId: previous.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: previous,
    })
    const api = (service as any).api
    api.refreshSession = vi.fn().mockResolvedValue(rotated)
    api.getSnapshot = vi.fn().mockRejectedValue(new Error('snapshot unavailable'))

    await expect(service.refreshSession()).resolves.toBeUndefined()

    const persisted = JSON.parse(app.secretStorage.put.mock.calls.at(-1)?.[2] ?? '{}')
    expect(persisted.credential.refreshToken).toBe('new-refresh-token')
    expect((service as any).credential.refreshToken).toBe('new-refresh-token')
    expect(logger.warn).toHaveBeenCalledWith(
      'XMCL session refreshed; account snapshot refresh will retry later.',
    )
  })
})

describe('XmclAccountService automatic session refresh', () => {
  it('keeps an unexpected XMCL backend 500 visible while reporting an expired session to the renderer', async () => {
    const { logger, service } = createXmclService()
    const failure = new XmclAccountApiError(500, 'internal_error', 'request-1')
    const credential = createAuthResult('microsoft', 'account-1').session
    ;(service as any).credential = { ...credential, refreshToken: 'refresh-token', expiresAt: new Date(Date.now() - 1000).toISOString() }
    vi.spyOn((service as any).api, 'refreshSession').mockRejectedValue(failure)
    await expect(service.getTogetherOverview()).rejects.toMatchObject({ code: 'xmcl_account_session_missing' })
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(failure)
  })

  it('single-flights refresh before expiry and returns the rotated access token', async () => {
    const { app, service } = createXmclService()
    const previous = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'old-access-token',
      refreshToken: 'old-refresh-token',
      scopes: ['account:read'],
      issuedAt: new Date(Date.now() - 60 * 60 * 1_000).toISOString(),
      expiresAt: new Date(Date.now() + 60 * 1_000).toISOString(),
    }
    const rotated = {
      ...previous,
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1_000).toISOString(),
    }
    ;(service as any).credential = previous
    ;(service as any).state.snapshot({
      account: {
        accountId: previous.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: previous,
    })
    let resolveRefresh!: (credential: typeof rotated) => void
    const refresh = new Promise<typeof rotated>((resolve) => {
      resolveRefresh = resolve
    })
    const api = (service as any).api
    api.refreshSession = vi.fn(() => refresh)

    const first = (service as any)[kXmclSessionAuthorization]()
    const second = (service as any)[kXmclSessionAuthorization]()
    await vi.waitFor(() => expect(api.refreshSession).toHaveBeenCalledTimes(1))
    resolveRefresh(rotated)

    await expect(first).resolves.toEqual({
      accessToken: 'new-access-token',
      accountId: 'account-1',
    })
    await expect(second).resolves.toEqual({
      accessToken: 'new-access-token',
      accountId: 'account-1',
    })
    expect(api.refreshSession).toHaveBeenCalledWith(previous)
    const persisted = JSON.parse(app.secretStorage.put.mock.calls.at(-1)?.[2] ?? '{}')
    expect(persisted.credential.refreshToken).toBe('new-refresh-token')
  })

  it('does not refresh a token outside the expiry window', async () => {
    const { service } = createXmclService()
    const credential = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'current-access-token',
      refreshToken: 'current-refresh-token',
      scopes: ['account:read'],
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 10 * 60 * 1_000).toISOString(),
    }
    ;(service as any).credential = credential
    ;(service as any).state.snapshot({
      account: {
        accountId: credential.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: credential,
    })
    const api = (service as any).api
    api.refreshSession = vi.fn()

    await expect((service as any)[kXmclSessionAuthorization]()).resolves.toEqual({
      accessToken: 'current-access-token',
      accountId: 'account-1',
    })
    expect(api.refreshSession).not.toHaveBeenCalled()
  })

  it('uses synchronized server time for signaling DPoP proofs', async () => {
    const { service } = createXmclService()
    const serverNow = Date.now() - 5 * 60_000
    const credential = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'current-access-token',
      refreshToken: 'current-refresh-token',
      tokenType: 'DPoP' as const,
      scopes: ['account:read'],
      issuedAt: new Date(serverNow - 60 * 60_000).toISOString(),
      expiresAt: new Date(serverNow + 10 * 60_000).toISOString(),
    }
    ;(service as any).credential = credential
    ;(service as any).dpopKey = generateXmclDpopKey()
    ;(service as any).state.snapshot({
      account: {
        accountId: credential.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: credential,
    })
    const api = (service as any).api
    api.synchronizeDpopClock = vi.fn().mockResolvedValue(undefined)
    api.getServerNow = vi.fn(() => serverNow)

    const authorization = await (service as any)[kXmclSessionAuthorization]({
      method: 'POST',
      url: 'https://signaling.xmcl.app/v1/rtc/official',
    })

    const payload = JSON.parse(
      Buffer.from(authorization.dpopProof.split('.')[1], 'base64url').toString(),
    )
    expect(payload.iat).toBe(Math.floor(serverNow / 1_000))
  })

  it('synchronizes the DPoP clock before a forced session refresh', async () => {
    const { service } = createXmclService()
    const current = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'current-access-token',
      refreshToken: 'current-refresh-token',
      tokenType: 'DPoP' as const,
      scopes: ['account:read'],
      issuedAt: new Date(Date.now() - 60 * 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    }
    const rotated = {
      ...current,
      accessToken: 'rotated-access-token',
      refreshToken: 'rotated-refresh-token',
    }
    ;(service as any).credential = current
    ;(service as any).state.snapshot({
      account: {
        accountId: current.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: current,
    })
    const api = (service as any).api
    api.synchronizeDpopClock = vi.fn().mockResolvedValue(undefined)
    api.refreshSession = vi.fn().mockResolvedValue(rotated)
    api.getSnapshot = vi.fn().mockRejectedValue(new Error('snapshot unavailable'))

    await service.refreshSession()

    expect(api.synchronizeDpopClock).toHaveBeenCalledBefore(api.refreshSession)
  })

  it('does not let a delayed account read restore a rotated credential', async () => {
    const { app, service } = createXmclService()
    const previous = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'old-access-token',
      refreshToken: 'old-refresh-token',
      scopes: ['account:read'],
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1_000).toISOString(),
    }
    const rotated = {
      ...previous,
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
    }
    const oldSnapshot = {
      account: {
        accountId: previous.accountId,
        status: 'active' as const,
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: previous,
    }
    ;(service as any).credential = previous
    ;(service as any).state.snapshot(oldSnapshot)
    let resolveSnapshot!: (snapshot: typeof oldSnapshot) => void
    const delayedSnapshot = new Promise<typeof oldSnapshot>((resolve) => {
      resolveSnapshot = resolve
    })
    const api = (service as any).api
    api.getSnapshot = vi.fn(() => delayedSnapshot)

    const refreshAccount = service.refreshAccount()
    await vi.waitFor(() => expect(api.getSnapshot).toHaveBeenCalledTimes(1))
    await (service as any).applySnapshot({ ...oldSnapshot, session: rotated }, rotated)
    resolveSnapshot(oldSnapshot)
    await refreshAccount

    expect((service as any).credential.accessToken).toBe('new-access-token')
    const persisted = JSON.parse(app.secretStorage.put.mock.calls.at(-1)?.[2] ?? '{}')
    expect(persisted.credential.refreshToken).toBe('new-refresh-token')
  })

  it('clears an expired session when manual refresh is terminal', async () => {
    const { app, service } = createXmclService()
    const expired = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'expired-access-token',
      refreshToken: 'expired-refresh-token',
      scopes: ['account:read'],
      issuedAt: '2026-07-23T00:00:00.000Z',
      expiresAt: '2026-07-23T00:01:00.000Z',
    }
    ;(service as any).credential = expired
    ;(service as any).state.snapshot({
      account: {
        accountId: expired.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: expired,
    })
    ;(service as any).api.refreshSession = vi
      .fn()
      .mockRejectedValue(new XmclAccountApiError(401, 'refresh_token_expired'))

    await expect(service.refreshSession()).rejects.toMatchObject({
      code: 'refresh_token_expired',
    })
    expect((service as any).credential).toBeUndefined()
    expect((service as any).state.account).toBeUndefined()
    expect(app.secretStorage.put).toHaveBeenLastCalledWith(
      'xmcl-xmcl-account',
      'current-session',
      '',
    )
  })

  it('clears a DPoP session when its proof remains invalid after clock synchronization', async () => {
    const { app, service } = createXmclService()
    const expiring = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'invalid-dpop-access-token',
      refreshToken: 'invalid-dpop-refresh-token',
      tokenType: 'DPoP' as const,
      scopes: ['account:read'],
      issuedAt: new Date(Date.now() - 60 * 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }
    ;(service as any).credential = expiring
    ;(service as any).state.snapshot({
      account: {
        accountId: expiring.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: expiring,
    })
    ;(service as any).api.synchronizeDpopClock = vi.fn().mockResolvedValue(undefined)
    ;(service as any).api.getServerNow = vi.fn(() => Date.now())
    ;(service as any).api.refreshSession = vi
      .fn()
      .mockRejectedValue(new XmclAccountApiError(401, 'invalid_dpop_proof'))

    await expect((service as any)[kXmclSessionAuthorization]()).resolves.toBeUndefined()

    expect((service as any).credential).toBeUndefined()
    expect((service as any).state.account).toBeUndefined()
    expect(app.secretStorage.put).toHaveBeenLastCalledWith(
      'xmcl-xmcl-account',
      'current-session',
      '',
    )
  })

  it('clears a rotated session when the successful refresh response is invalid', async () => {
    const { app, service } = createXmclService()
    const previous = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'old-access-token',
      refreshToken: 'old-refresh-token',
      scopes: ['account:read'],
      issuedAt: new Date(Date.now() - 60 * 60 * 1_000).toISOString(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1_000).toISOString(),
    }
    ;(service as any).credential = previous
    ;(service as any).state.snapshot({
      account: {
        accountId: previous.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: previous,
    })
    ;(service as any).api.refreshSession = vi
      .fn()
      .mockRejectedValue(new XmclAccountSessionResponseError())

    await expect(service.refreshSession()).rejects.toBeInstanceOf(XmclAccountSessionResponseError)
    expect((service as any).credential).toBeUndefined()
    expect((service as any).state.account).toBeUndefined()
    expect(app.secretStorage.put).toHaveBeenLastCalledWith(
      'xmcl-xmcl-account',
      'current-session',
      '',
    )
  })

  it('restores a readable session but blocks rotation without secure writes', async () => {
    const { app, service } = createXmclService()
    const auth = createAuthResult('modrinth', 'account-1')
    const credential = { ...auth.session, refreshToken: 'old', expiresAt: new Date(0).toISOString() }
    app.secretStorage.get.mockRejectedValueOnce(new Error('read')).mockResolvedValueOnce(
      JSON.stringify({ credential, snapshot: { ...auth, session: credential } }),
    )
    await expect(service.getXmclAccountState()).rejects.toMatchObject({ code: 'xmcl_session_storage_failed' })
    await expect(service.checkXmclAccountStorage()).resolves.toBe('account-1')
    Object.assign(app.secretStorage, { checkAvailability: vi.fn().mockRejectedValue(new Error('unavailable')) })
    const refresh = vi.spyOn((service as any).api, 'refreshSession').mockRejectedValue(new Error('unexpected'))
    await expect(service.refreshSession()).rejects.toMatchObject({ code: 'xmcl_secure_storage_unavailable' })
    await expect((service as any)[kXmclSessionAuthorization]()).rejects.toMatchObject({ code: 'xmcl_secure_storage_unavailable' })
    expect(refresh).not.toHaveBeenCalled()
    expect((service as any).credential.refreshToken).toBe('old')
  })

  it('retains a rotated credential in memory when secure persistence fails', async () => {
    const { app, service } = createXmclService()
    const previous = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'old-access-token',
      refreshToken: 'old-refresh-token',
      scopes: ['account:read'],
      issuedAt: new Date(Date.now() - 60 * 60 * 1_000).toISOString(),
      expiresAt: new Date(Date.now() + 60 * 1_000).toISOString(),
    }
    const rotated = {
      ...previous,
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1_000).toISOString(),
    }
    ;(service as any).credential = previous
    ;(service as any).state.snapshot({
      account: {
        accountId: previous.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: previous,
    })
    ;(service as any).api.refreshSession = vi.fn().mockResolvedValue(rotated)
    app.secretStorage.put.mockRejectedValueOnce(new Error('secure storage unavailable'))

    await expect((service as any)[kXmclSessionAuthorization]()).resolves.toEqual({
      accessToken: 'new-access-token',
      accountId: 'account-1',
    })
    expect((service as any).credential.refreshToken).toBe('new-refresh-token')
    expect((service as any).api.refreshSession).toHaveBeenCalledTimes(1)
  })

  it('clears terminal session state even when secure storage cleanup fails', async () => {
    const { app, logger, service } = createXmclService()
    const expired = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'expired-access-token',
      refreshToken: 'expired-refresh-token',
      scopes: ['account:read'],
      issuedAt: '2026-07-23T00:00:00.000Z',
      expiresAt: '2026-07-23T00:01:00.000Z',
    }
    ;(service as any).credential = expired
    ;(service as any).state.snapshot({
      account: {
        accountId: expired.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: expired,
    })
    ;(service as any).api.refreshSession = vi
      .fn()
      .mockRejectedValue(new XmclAccountApiError(401, 'session_revoked'))
    app.secretStorage.put.mockRejectedValueOnce(new Error('secure storage unavailable'))

    await expect((service as any)[kXmclSessionAuthorization]()).resolves.toBeUndefined()
    expect((service as any).credential).toBeUndefined()
    expect((service as any).state.account).toBeUndefined()
    expect(logger.warn).toHaveBeenCalledWith(
      'XMCL session cleared in memory, but secure storage cleanup failed.',
    )
  })
})

describe('XmclAccountService provider bootstrap queue', () => {
  it('refreshes the complete identity list when an auth response omits it', async () => {
    const { service } = createXmclService(false)
    const result = {
      ...createAuthResult('modrinth', 'account-1'),
      identities: undefined,
    }
    const api = (service as any).api
    api.launcherExchange = vi.fn().mockResolvedValue(result)
    api.getSnapshot = vi.fn().mockResolvedValue({
      account: result.account,
      identities: [
        {
          provider: 'microsoft',
          linkedBy: 'launcher_bootstrap',
          linkedAt: '2026-07-23T00:00:00.000Z',
        },
        {
          provider: 'modrinth',
          linkedBy: 'launcher_link',
          linkedAt: '2026-07-23T00:01:00.000Z',
        },
        {
          provider: 'google',
          linkedBy: 'web_link',
          linkedAt: '2026-07-23T00:02:00.000Z',
        },
        {
          provider: 'discord',
          linkedBy: 'web_link',
          linkedAt: '2026-07-23T00:03:00.000Z',
        },
      ],
      session: result.session,
    })

    await (service as any).bootstrapCredential('modrinth', 'modrinth-credential')

    expect(api.getSnapshot).toHaveBeenCalledWith(result.session)
    expect((service as any).state.identities.map((identity: any) => identity.provider)).toEqual([
      'microsoft',
      'modrinth',
      'google',
      'discord',
    ])
  })

  it('keeps a successful session when the post-auth identity refresh fails', async () => {
    const { logger, service } = createXmclService(false)
    const result = {
      ...createAuthResult('microsoft', 'account-1'),
      identities: undefined,
    }
    const api = (service as any).api
    api.launcherExchange = vi.fn().mockResolvedValue(result)
    api.getSnapshot = vi.fn().mockRejectedValue(new Error('snapshot unavailable'))

    await expect(
      (service as any).bootstrapCredential('microsoft', 'microsoft-credential'),
    ).resolves.toBeUndefined()

    expect((service as any).credential).toBe(result.session)
    expect(logger.warn).toHaveBeenCalledWith(
      'XMCL authentication succeeded; account identities will refresh later.',
    )
  })

  it('does not cache a provider credential when its delayed exchange becomes stale', async () => {
    const { service } = createXmclService(false)
    const result = createAuthResult('microsoft', 'account-1')
    let resolveExchange!: (value: typeof result) => void
    const delayedExchange = new Promise<typeof result>((resolve) => {
      resolveExchange = resolve
    })
    const launcherExchange = vi
      .fn()
      .mockImplementationOnce(() => delayedExchange)
      .mockResolvedValueOnce(result)
    ;(service as any).api.launcherExchange = launcherExchange
    const bootstrapCredential = (service as any).bootstrapCredential.bind(service)

    const stale = bootstrapCredential('microsoft', 'microsoft-credential')
    await vi.waitFor(() => expect(launcherExchange).toHaveBeenCalledTimes(1))
    await (service as any).clearSession()
    resolveExchange(result)
    await expect(stale).rejects.toThrow('xmcl_account_session_changed')

    await expect(bootstrapCredential('microsoft', 'microsoft-credential')).resolves.toBeUndefined()
    expect(launcherExchange).toHaveBeenCalledTimes(2)
  })

  it('ignores a delayed identity conflict after the session changes', async () => {
    const { service } = createXmclService(false)
    let rejectExchange!: (error: Error) => void
    const delayedExchange = new Promise<never>((_resolve, reject) => {
      rejectExchange = reject
    })
    ;(service as any).api.launcherExchange = vi.fn(() => delayedExchange)
    const bootstrapCredential = (service as any).bootstrapCredential.bind(service)

    const stale = bootstrapCredential('microsoft', 'microsoft-credential')
    await vi.waitFor(() => expect((service as any).api.launcherExchange).toHaveBeenCalledTimes(1))
    await (service as any).clearSession()
    rejectExchange(new XmclAccountApiError(409, 'identity_conflict', undefined, 'merge-1'))

    await expect(stale).rejects.toThrow('xmcl_account_session_changed')
    expect((service as any).pendingMergeCredential).toBeUndefined()
    expect((service as any).state.conflict).toBeUndefined()
  })

  it('serializes concurrent exchanges and links the second provider with the first session', async () => {
    const { app, service } = createXmclService(false)
    const firstResult = createAuthResult('microsoft', 'account-1')
    const secondResult = createAuthResult('modrinth', 'account-1')
    const events: string[] = []
    let resolveFirstExchange!: (result: typeof firstResult) => void
    const firstExchange = new Promise<typeof firstResult>((resolve) => {
      resolveFirstExchange = resolve
    })
    let activeExchanges = 0
    let maxActiveExchanges = 0
    const launcherExchange = vi.fn(
      async (
        provider: 'microsoft' | 'modrinth',
        _providerCredential: string,
        credential: unknown,
      ) => {
        activeExchanges += 1
        maxActiveExchanges = Math.max(maxActiveExchanges, activeExchanges)
        events.push(`exchange:${provider}`)
        try {
          if (provider === 'microsoft') return await firstExchange
          expect(credential).toBe(firstResult.session)
          return secondResult
        } finally {
          activeExchanges -= 1
        }
      },
    )
    const api = (service as any).api
    api.launcherExchange = launcherExchange
    app.secretStorage.put.mockImplementation(async () => {
      events.push('stored')
    })

    const bootstrapCredential = (service as any).bootstrapCredential.bind(service)
    const microsoft = bootstrapCredential('microsoft', 'microsoft-credential')
    const modrinth = bootstrapCredential('modrinth', 'modrinth-credential')

    await vi.waitFor(() => expect(launcherExchange).toHaveBeenCalledTimes(1))
    expect(launcherExchange.mock.calls[0]?.[2]).toBeUndefined()
    resolveFirstExchange(firstResult)

    await Promise.all([microsoft, modrinth])

    expect(maxActiveExchanges).toBe(1)
    expect(launcherExchange.mock.calls.map((call) => call[0])).toEqual(['microsoft', 'modrinth'])
    expect(launcherExchange.mock.calls[1]?.[2]).toBe(firstResult.session)
    expect(events).toEqual(['exchange:microsoft', 'stored', 'exchange:modrinth', 'stored'])
  })

  it('continues queued provider exchanges after a failed exchange', async () => {
    const { service } = createXmclService(false)
    const launcherExchange = vi
      .fn()
      .mockRejectedValueOnce(new Error('first exchange failed'))
      .mockResolvedValueOnce(createAuthResult('modrinth', 'account-1'))
    const api = (service as any).api
    api.launcherExchange = launcherExchange
    const bootstrapCredential = (service as any).bootstrapCredential.bind(service)

    const failed = bootstrapCredential('microsoft', 'microsoft-credential')
    const recovered = bootstrapCredential('modrinth', 'modrinth-credential')

    await expect(failed).rejects.toThrow('first exchange failed')
    await expect(recovered).resolves.toBeUndefined()
    expect(launcherExchange.mock.calls.map((call) => call[0])).toEqual(['microsoft', 'modrinth'])
    expect(launcherExchange.mock.calls[1]?.[2]).toBeUndefined()
  })

  it('does not send an expired XMCL credential during provider re-bootstrap', async () => {
    const { service } = createXmclService(false)
    const expired = {
      sessionId: 'expired-session',
      accountId: 'account-1',
      accessToken: 'expired-access-token',
      refreshToken: 'expired-refresh-token',
      scopes: ['account:read'],
      issuedAt: '2026-07-23T00:00:00.000Z',
      expiresAt: '2026-07-23T00:01:00.000Z',
    }
    ;(service as any).credential = expired
    const launcherExchange = vi.fn().mockResolvedValue(createAuthResult('microsoft', 'account-1'))
    ;(service as any).api.launcherExchange = launcherExchange

    await (service as any).bootstrapCredential('microsoft', 'fresh-provider-credential')

    expect(launcherExchange).toHaveBeenCalledWith(
      'microsoft',
      'fresh-provider-credential',
      undefined,
    )
  })
})

describe('XmclAccountService DPoP device key lifecycle', () => {
  it('migrates an embedded device key into dedicated secret storage', async () => {
    const { app, service } = createXmclService()
    const key = generateXmclDpopKey()
    const auth = createAuthResult('modrinth', 'account-1')
    const session = { ...auth.session, tokenType: 'DPoP' as const }
    const stored = {
      credential: session,
      snapshot: {
        account: auth.account,
        identities: auth.identities,
        session,
      },
      dpopPrivateJwk: serializeXmclDpopKey(key),
    }
    app.secretStorage.get.mockImplementation(async (_service: string, account: string) =>
      account === 'current-session' ? JSON.stringify(stored) : '',
    )

    await service.getXmclAccountState()

    expect(app.secretStorage.put).toHaveBeenCalledWith(
      'xmcl-xmcl-account',
      'dpop-device-key',
      JSON.stringify({ privateJwk: serializeXmclDpopKey(key) }),
      { requireEncryption: true },
    )
    const migratedSession = app.secretStorage.put.mock.calls.find(
      (call) => call[1] === 'current-session',
    )?.[2]
    expect(JSON.parse(migratedSession ?? '{}')).not.toHaveProperty('dpopPrivateJwk')
  })

  it('keeps the cached device key across sign-out', async () => {
    const { service } = createXmclService()
    const key = await (service as any).getDpopKey()
    const credential = {
      sessionId: 'session-1',
      accountId: 'account-1',
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      tokenType: 'DPoP' as const,
      scopes: [],
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1_000).toISOString(),
    }
    ;(service as any).credential = credential
    ;(service as any).state.snapshot({
      account: {
        accountId: credential.accountId,
        status: 'active',
        createdAt: '2026-07-23T00:00:00.000Z',
      },
      identities: [],
      session: credential,
    })
    ;(service as any).api.synchronizeDpopClock = vi.fn().mockResolvedValue(undefined)
    ;(service as any).api.getServerNow = vi.fn(() => Date.now())
    ;(service as any).api.revokeSession = vi.fn()

    await service.revokeSession()

    expect((service as any).dpopKey).toBe(key)
  })

  it('isolates session and DPoP key storage slots when running in staging', async () => {
    const { service, app } = createXmclService()
    app.registry.get.mockResolvedValue({ xmclApiEnvironment: 'staging' })
    const key = generateXmclDpopKey()
    const credential = {
      sessionId: 'staging-session-1',
      accountId: 'staging-account-1',
      accessToken: 'staging-access',
      refreshToken: 'staging-refresh',
      tokenType: 'DPoP' as const,
      scopes: [],
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1_000).toISOString(),
    }
    app.secretStorage.get.mockImplementation(async (_service: string, account: string) => {
      if (account === 'dpop-device-key-staging') {
        return JSON.stringify({ privateJwk: serializeXmclDpopKey(key) })
      }
      if (account === 'current-session-staging') {
        return JSON.stringify({
          credential,
          snapshot: {
            account: {
              accountId: credential.accountId,
              status: 'active',
              createdAt: '2026-07-23T00:00:00.000Z',
            },
            identities: [],
            session: credential,
          },
        })
      }
      return ''
    })

    const state = await service.getXmclAccountState()

    expect(state.account?.accountId).toBe('staging-account-1')
    expect(app.secretStorage.get).toHaveBeenCalledWith(
      'xmcl-xmcl-account',
      'current-session-staging',
    )
    expect(app.secretStorage.get).toHaveBeenCalledWith(
      'xmcl-xmcl-account',
      'dpop-device-key-staging',
    )
    expect(app.secretStorage.get).not.toHaveBeenCalledWith(
      'xmcl-xmcl-account',
      'current-session',
    )
  })
})
