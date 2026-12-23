import {
  XmclAccountServiceKey,
  XmclAccountState,
  type XmclAccountSnapshot,
  type XmclDedicatedStarterPackOrderOptions,
  type XmclOAuthProvider,
  type XmclTogetherHomeCheckoutOptions,
  type XmclAccountService as IXmclAccountService,
  type SharedState,
} from '@xmcl/runtime-api'
import { createHash, randomBytes } from 'crypto'
import { Inject, LauncherApp, LauncherAppKey } from '~/app'
import {
  resolveXmclApiEndpoints,
  resolveXmclApiEnvironment,
  XMCL_API_ENVIRONMENT_FLIGHT,
  type XmclApiEnvironment,
} from '~/app/xmclApiBaseUrl'
import { ExternalCredentialService } from '~/credential/ExternalCredentialService'
import { ExposeServiceKey, ServiceStateManager, Singleton, StatefulService } from '~/service'
import { kFlights } from '~/infra'
import { isExpectedMicrosoftOAuthError } from '~/user/accountSystems/MicrosoftAuthErrors'
import {
  MICROSOFT_GRAPH_USER_READ_SCOPE,
  MicrosoftOAuthClient,
} from '~/user/accountSystems/MicrosoftOAuthClient'
import {
  XmclAccountApi,
  XmclAccountApiError,
  XmclAccountSessionResponseError,
  type XmclAuthResult,
  type XmclSessionCredential,
  toSessionSummary,
} from './XmclAccountApi'
import {
  createXmclDpopProof,
  generateXmclDpopKey,
  restoreXmclDpopKey,
  serializeXmclDpopKey,
  type XmclDpopKey,
} from './XmclAccountDpop'
import { ProviderCredentialExchangeCache } from './ProviderCredentialExchangeCache'
import { isExpectedBrowserAuthorizationError, isExpectedXmclAccountApiError, XmclAccountException } from './XmclAccountErrors'

const MICROSOFT_LAUNCHER_CLIENT_ID = '1363d629-5b06-48a9-a5fb-c65de945f13e'
const SESSION_SERVICE = 'xmcl-xmcl-account'
const SESSION_ACCOUNT = 'current-session'
const DPOP_KEY_SERVICE = 'xmcl-xmcl-account'
const DPOP_KEY_ACCOUNT = 'dpop-device-key'

function sessionStorageAccount(environment: XmclApiEnvironment): string {
  return environment === 'staging' ? `${SESSION_ACCOUNT}-staging` : SESSION_ACCOUNT
}

function dpopKeyStorageAccount(environment: XmclApiEnvironment): string {
  return environment === 'staging' ? `${DPOP_KEY_ACCOUNT}-staging` : DPOP_KEY_ACCOUNT
}
const BROWSER_AUTH_TIMEOUT = 5 * 60 * 1000
const SESSION_REFRESH_SKEW = 5 * 60 * 1000
const BROWSER_AUTH_CALLBACK_PATH = '/commercial-auth'

interface StoredXmclSession {
  credential: XmclSessionCredential
  snapshot: XmclAccountSnapshot
  dpopPrivateJwk?: string
}

interface StoredXmclDpopKey {
  privateJwk: string
}

interface PendingBrowserAuthorization {
  resolve(code: string): void
  reject(error: Error): void
}

interface PendingMergeCredential {
  provider: Extract<XmclOAuthProvider, 'microsoft' | 'modrinth'>
  credential: string
  completedAt: string
}

export interface XmclSessionAuthorization {
  readonly accessToken: string
  readonly accountId: string
  readonly tokenType?: XmclSessionCredential['tokenType']
  readonly dpopProof?: string
}

export interface XmclSessionAuthorizationRequest {
  readonly method: string
  readonly url: string | URL
}

/**
 * Internal-only session accessor. A symbol prevents the generic renderer
 * service-call transport from resolving a method that returns token material.
 */
export const kXmclSessionAuthorization = Symbol('xmcl-session-authorization')

@ExposeServiceKey(XmclAccountServiceKey)
export class XmclAccountService
  extends StatefulService<XmclAccountState>
  implements IXmclAccountService
{
  private readonly api: XmclAccountApi
  private credential: XmclSessionCredential | undefined
  private dpopKey: XmclDpopKey | undefined
  private pendingMergeCredential: PendingMergeCredential | undefined
  private readonly exchangedProviderTransactions = new ProviderCredentialExchangeCache()
  private readonly pendingBrowserAuthorizations = new Map<string, PendingBrowserAuthorization>()
  private providerBootstrapQueue: Promise<void> = Promise.resolve()
  private refreshCredentialPromise: Promise<XmclSessionCredential> | undefined
  private sessionGeneration = 0
  private snapshotGeneration = 0
  private sessionMutationQueue: Promise<void> = Promise.resolve()

  // AbstractService permanently caches initializer rejection. Retry transient reads here.
  private restoration?: Promise<void>

  override async initialize(): Promise<void> {
    await super.initialize()
    this.restoration ??= this.restore().catch(() => {
      this.restoration = undefined
      throw new XmclAccountException('xmcl_session_storage_failed')
    })
    await this.restoration
  }

  async checkXmclAccountStorage(): Promise<string | undefined> {
    await this.checkSecureWrite()
    await this.initialize()
    return this.state.account?.accountId
  }

  private async checkSecureWrite() {
    try {
      await this.app.secretStorage.checkAvailability?.()
    } catch {
      throw new XmclAccountException('xmcl_secure_storage_unavailable')
    }
  }

  private readonly sessionStorage = this.protectedStorage(() => {
    throw new XmclAccountException('xmcl_session_storage_failed')
  })

  private protectedStorage(fail: () => never, failed = () => false) {
    return {
      get: async (service: string, account: string) => {
        if (failed()) return fail()
        try {
          return await this.app.secretStorage.get(service, account)
        } catch {
          return fail()
        }
      },
      put: async (service: string, account: string, value: string) => {
        if (failed()) return fail()
        try {
          await this.app.secretStorage.put(service, account, value, { requireEncryption: true })
        } catch {
          fail()
        }
      },
    }
  }

  constructor(
    @Inject(LauncherAppKey) app: LauncherApp,
    @Inject(ServiceStateManager) store: ServiceStateManager,
  ) {
    super(
      app,
      () => store.registerStatic(new XmclAccountState(), XmclAccountServiceKey),
    )
    this.api = new XmclAccountApi(
      (input, init) => app.fetch(input, init),
      async () => {
        const flights = await app.registry.get(kFlights)
        return resolveXmclApiEndpoints(
          flights.xmclApiBaseUrl,
          () =>
            app
              .getLogger('ApiBaseUrl')
              .warn('Ignoring invalid xmclApiUrl flight; using default XMCL API origins.'),
          flights[XMCL_API_ENVIRONMENT_FLIGHT],
        ).common
      },
      () => this.getDpopKey(),
      async () => {
        const flights = await app.registry.get(kFlights)
        return resolveXmclApiEndpoints(
          flights.xmclBillingApiBaseUrl ?? flights.xmclApiBaseUrl,
          () =>
            app
              .getLogger('BillingApiBaseUrl')
              .warn(
                'Ignoring invalid xmclBillingApiBaseUrl flight; using the default XMCL API origin.',
              ),
          flights[XMCL_API_ENVIRONMENT_FLIGHT],
        ).common
      },
    )

    app.protocol.registerHandler('xmcl', ({ request, response }) => {
      if (request.url.host !== 'launcher' || request.url.pathname !== BROWSER_AUTH_CALLBACK_PATH)
        return
      const state = request.url.searchParams.get('state') ?? ''
      const pending = this.pendingBrowserAuthorizations.get(state)
      if (!pending) {
        response.status = 400
        return
      }
      const error = request.url.searchParams.get('error')
      const code = request.url.searchParams.get('code')
      if (error || !code) {
        pending.reject(error && isExpectedBrowserAuthorizationError(error)
          ? new XmclAccountException(error)
          : new Error(error || 'authorization_callback_invalid'))
      } else {
        pending.resolve(code)
      }
      response.status = 200
      response.headers = { 'Content-Type': 'text/html' }
      response.body = app.controller.getLoginSuccessHTML()
    })
  }

  async getXmclAccountState(): Promise<SharedState<XmclAccountState>> {
    await this.initialize()
    return this.state
  }

  async [kXmclSessionAuthorization](
    request?: XmclSessionAuthorizationRequest,
  ): Promise<XmclSessionAuthorization | undefined> {
    await this.initialize()
    const credential = await this.getValidCredential()
    const accountId = this.state.account?.accountId
    if (!credential || !accountId) return undefined
    const dpopProof =
      credential.tokenType === 'DPoP' && request
        ? createXmclDpopProof(
            await this.getDpopKey(),
            request.method,
            request.url,
            credential.accessToken,
            this.api.getServerNow(),
          )
        : undefined
    return {
      accessToken: credential.accessToken,
      accountId,
      ...(credential.tokenType ? { tokenType: credential.tokenType } : {}),
      ...(dpopProof ? { dpopProof } : {}),
    }
  }

  @Singleton()
  async refreshAccount(): Promise<void> {
    await this.initialize()
    const credential = await this.requireValidCredential()
    const generation = this.sessionGeneration
    const snapshotGeneration = this.snapshotGeneration
    await this.applySnapshot(
      await this.api.getSnapshot(credential),
      credential,
      generation,
      snapshotGeneration,
    )
  }

  private getExternalCredentials(): Promise<ExternalCredentialService> {
    return this.app.registry.getOrCreate(ExternalCredentialService)
  }

  @Singleton()
  async authorizeMicrosoft(): Promise<void> {
    await this.checkXmclAccountStorage()
    let cacheFailed = false
    const onCacheFailure = (): never => {
      cacheFailed = true
      throw new XmclAccountException('xmcl_msal_storage_failed')
    }
    const storage = { ...this.protectedStorage(onCacheFailure, () => cacheFailed), onCacheFailure }
    const oauthClient = new MicrosoftOAuthClient(
      (...args) => this.app.fetch(...args),
      this.app.getLogger('XmclMicrosoftIdentity'),
      MICROSOFT_LAUNCHER_CLIENT_ID,
      async (url, redirectUri, signal, authAttemptId) => {
        const openMicrosoftLogin = this.app.controller.openMicrosoftLogin
        if (!openMicrosoftLogin) {
          throw new Error('interactive_microsoft_auth_not_supported')
        }
        return openMicrosoftLogin.call(this.app.controller, url, redirectUri, signal, authAttemptId)
      },
      async () => {
        const port = (await this.app.serverPort) ?? 25555
        return `http://localhost:${port}/auth`
      },
      () => {},
      storage,
      () => this.app.controller.getNativeWindowHandle?.(),
      (event) => this.app.emit('microsoft-auth-telemetry', event),
    )
    const { result } = await oauthClient.authenticate('', [MICROSOFT_GRAPH_USER_READ_SCOPE], {
      useNativeBroker: process.platform === 'win32',
    }).catch((error: unknown) => {
      if (cacheFailed) onCacheFailure()
      if (!(error instanceof Error) || !isExpectedMicrosoftOAuthError(error)) throw error
      const errorCode = 'errorCode' in error && typeof error.errorCode === 'string'
        ? error.errorCode : error.message
      throw new XmclAccountException(errorCode, error.message, { cause: error })
    })
    if (cacheFailed) onCacheFailure()
    await this.bootstrapCredential('microsoft', result.accessToken)
  }

  @Singleton()
  async authorizeModrinth(): Promise<void> {
    await this.checkXmclAccountStorage()
    const credential = await (await this.getExternalCredentials()).getValidAccessToken('modrinth')
    if (credential.status !== 'valid') return
    await this.bootstrapCredential('modrinth', credential.accessToken)
  }

  @Singleton((provider) => provider)
  async authorizeProvider(
    provider: Extract<XmclOAuthProvider, 'google' | 'discord'>,
  ): Promise<void> {
    await this.checkXmclAccountStorage()
    const verifier = toBase64Url(randomBytes(32))
    const state = toBase64Url(randomBytes(32))
    const codeChallenge = toBase64Url(createHash('sha256').update(verifier).digest())
    const redirectUri = `http://127.0.0.1:${await this.app.serverPort}${BROWSER_AUTH_CALLBACK_PATH}`
    const credential = this.credential ? await this.requireValidCredential() : undefined
    const expectedSessionId = credential?.sessionId
    const authorization = await (
      await this.api
    ).beginBrowserAuthorization(
      provider,
      {
        state,
        redirectUri,
        codeChallenge,
      },
      credential,
    )
    const code = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingBrowserAuthorizations.delete(state)
        reject(new XmclAccountException('authorization_timeout'))
      }, BROWSER_AUTH_TIMEOUT)
      this.pendingBrowserAuthorizations.set(state, {
        resolve: (value) => {
          clearTimeout(timer)
          this.pendingBrowserAuthorizations.delete(state)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          this.pendingBrowserAuthorizations.delete(state)
          reject(error)
        },
      })
      this.app.shell.openInBrowser(authorization.authorizationUrl)
    })

    const exchangeCredential = this.credential ? await this.requireValidCredential() : undefined
    if (exchangeCredential?.sessionId !== expectedSessionId) {
      throw new XmclAccountException('xmcl_account_session_changed')
    }
    const generation = this.sessionGeneration
    const result = await (
      await this.api
    ).exchangeBrowser(
      {
        provider,
        transactionId: authorization.transactionId,
        code,
        state,
        codeVerifier: verifier,
        redirectUri,
      },
      exchangeCredential,
    )
    await this.applyAuthResult(result, generation)
  }

  @Singleton()
  async prepareMerge(): Promise<void> {
    await this.initialize()
    if (!this.pendingMergeCredential) {
      throw new XmclAccountException('xmcl_account_merge_reauthentication_required')
    }
    const preview = await (
      await this.api
    ).prepareMerge(await this.requireValidCredential(), this.pendingMergeCredential)
    this.state.mergePrepared(preview)
  }

  @Singleton()
  async confirmMerge(): Promise<void> {
    await this.initialize()
    const mergeId = this.state.mergePreview?.mergeId
    if (!mergeId) throw new XmclAccountException('xmcl_account_merge_not_prepared')
    const taskId = await this.api.confirmMerge(await this.requireValidCredential(), mergeId)
    this.state.mergeQueued(taskId)
  }

  @Singleton()
  async refreshSession(): Promise<void> {
    await this.initialize()
    const next = await this.rotateSessionCredential()
    const generation = this.sessionGeneration
    const snapshotGeneration = this.snapshotGeneration
    try {
      await this.applySnapshot(
        await this.api.getSnapshot(next),
        next,
        generation,
        snapshotGeneration,
      )
    } catch (error) {
      this.logUnexpectedBackendFailure(error)
      this.warn('XMCL session refreshed; account snapshot refresh will retry later.')
    }
  }

  @Singleton()
  async revokeSession(allDevices = false): Promise<void> {
    await this.initialize()
    const credential = await this.requireValidCredential()
    await this.api.revokeSession(credential, allDevices)
    await this.clearSession(credential.sessionId)
  }

  @Singleton()
  async getTogetherOverview() {
    await this.initialize()
    return this.api.getTogetherOverview(await this.requireValidCredential())
  }

  @Singleton()
  async claimTogetherTrial() {
    await this.initialize()
    return this.api.claimTogetherTrial(await this.requireValidCredential())
  }

  @Singleton((amountMinor) => amountMinor)
  async createTogetherOrder(amountMinor: number) {
    await this.initialize()
    return this.api.createTogetherOrder(await this.requireValidCredential(), amountMinor)
  }

  @Singleton()
  async createTogetherHomeCheckout(options: XmclTogetherHomeCheckoutOptions) {
    await this.initialize()
    return this.api.createTogetherHomeCheckout(await this.requireValidCredential(), options)
  }

  @Singleton()
  async createDedicatedStarterPackOrder(options: XmclDedicatedStarterPackOrderOptions) {
    await this.initialize()
    return this.api.createDedicatedStarterPackOrder(await this.requireValidCredential(), options)
  }

  @Singleton((orderId) => orderId)
  async getTogetherOrder(orderId: string) {
    await this.initialize()
    return this.api.getTogetherOrder(await this.requireValidCredential(), orderId)
  }

  @Singleton()
  async subscribeTogether() {
    await this.initialize()
    return this.api.subscribeTogether(await this.requireValidCredential())
  }

  @Singleton()
  async cancelTogether() {
    await this.initialize()
    return this.api.cancelTogether(await this.requireValidCredential())
  }

  @Singleton()
  async reactivateTogether() {
    await this.initialize()
    return this.api.reactivateTogether(await this.requireValidCredential())
  }

  private async bootstrapCredential(
    provider: Extract<XmclOAuthProvider, 'microsoft' | 'modrinth'>,
    providerCredential: string,
  ) {
    return this.enqueueProviderBootstrap(async () => {
      if (this.exchangedProviderTransactions.has(provider, providerCredential)) return

      let generation = this.sessionGeneration
      try {
        const currentCredential = await this.getValidCredential()
        generation = this.sessionGeneration
        const result = await (
          await this.api
        ).launcherExchange(provider, providerCredential, currentCredential)
        await this.applyAuthResult(result, generation)
        this.exchangedProviderTransactions.remember(provider, providerCredential)
      } catch (error) {
        if (error instanceof XmclAccountApiError && error.code === 'identity_conflict') {
          if (generation !== this.sessionGeneration) {
            throw new XmclAccountException('xmcl_account_session_changed')
          }
          this.exchangedProviderTransactions.remember(provider, providerCredential)
          this.pendingMergeCredential = {
            provider,
            credential: providerCredential,
            completedAt: new Date().toISOString(),
          }
          this.state.identityConflict({ provider, mergeId: error.mergeId })
          return
        }
        this.recordError(error)
        throw error
      }
    })
  }

  private enqueueProviderBootstrap(work: () => Promise<void>) {
    const queued = this.providerBootstrapQueue.then(work, work)
    this.providerBootstrapQueue = queued.catch(() => {})
    return queued
  }

  private async applyAuthResult(
    result: XmclAuthResult,
    expectedGeneration = this.sessionGeneration,
  ) {
    const snapshot: XmclAccountSnapshot = {
      account: result.account,
      identities: result.identities ?? this.state.identities,
      session: toSessionSummary(result.session),
    }
    const applied = await this.applySnapshot(snapshot, result.session, expectedGeneration)
    if (!applied) throw new XmclAccountException('xmcl_account_session_changed')
    if (result.identities === undefined) {
      const generation = this.sessionGeneration
      const snapshotGeneration = this.snapshotGeneration
      try {
        await this.applySnapshot(
          await this.api.getSnapshot(result.session),
          result.session,
          generation,
          snapshotGeneration,
        )
      } catch (error) {
        this.logUnexpectedBackendFailure(error)
        this.warn('XMCL authentication succeeded; account identities will refresh later.')
      }
    }
  }

  private async getValidCredential(): Promise<XmclSessionCredential | undefined> {
    const credential = this.credential
    if (!credential) return undefined
    if (credential.tokenType === 'DPoP') {
      await this.api.synchronizeDpopClock()
    }
    const expiresAt = Date.parse(credential.expiresAt)
    const now = credential.tokenType === 'DPoP' ? this.api.getServerNow() : Date.now()
    if (Number.isFinite(expiresAt) && expiresAt > now + SESSION_REFRESH_SKEW) {
      return credential
    }
    try {
      return await this.rotateSessionCredential()
    } catch (error) {
      if (isTerminalSessionRefreshError(error)) {
        return undefined
      }
      this.logUnexpectedBackendFailure(error)
      const fallback = this.credential
      const fallbackExpiresAt = fallback ? Date.parse(fallback.expiresAt) : Number.NaN
      if (fallback && Number.isFinite(fallbackExpiresAt) && fallbackExpiresAt > now) {
        this.warn(
          'XMCL session refresh failed; the current access token will be used until expiry.',
        )
        return fallback
      }
      if (error instanceof XmclAccountException && error.code === 'xmcl_secure_storage_unavailable') throw error
      this.warn('XMCL session refresh failed and the current access token is expired.')
      return undefined
    }
  }

  private async rotateSessionCredential(): Promise<XmclSessionCredential> {
    if (this.refreshCredentialPromise) return this.refreshCredentialPromise
    const operation = (async () => {
      const current = this.requireCredential()
      if (current.tokenType === 'DPoP') {
        await this.api.synchronizeDpopClock()
      }
      const generation = this.sessionGeneration
      let next: XmclSessionCredential
      try {
        if (!current.refreshToken) throw new XmclAccountException('xmcl_account_refresh_token_missing')
        // A readable legacy session does not imply encrypted writes are available.
        await this.checkSecureWrite()
        if (current !== this.credential) throw new XmclAccountException('xmcl_account_session_changed')
        next = await this.api.refreshSession(current)
      } catch (error) {
        if (
          isTerminalSessionRefreshError(error) ||
          error instanceof XmclAccountSessionResponseError
        ) {
          await this.clearSession(current.sessionId)
        }
        throw error
      }
      // Rotation is committed server-side before this resolves. Persist first
      // so no later account read can leave the consumed token on disk.
      const applied = await this.applySnapshot(
        this.currentSnapshot(next),
        next,
        generation,
        undefined,
        true,
      )
      if (!applied) throw new XmclAccountException('xmcl_account_session_changed')
      return next
    })()
    this.refreshCredentialPromise = operation
    try {
      return await operation
    } finally {
      if (this.refreshCredentialPromise === operation) {
        this.refreshCredentialPromise = undefined
      }
    }
  }

  private applySnapshot(
    snapshot: XmclAccountSnapshot,
    credential: XmclSessionCredential,
    expectedGeneration?: number,
    expectedSnapshotGeneration?: number,
    retainCredentialOnPersistenceFailure = false,
  ) {
    return this.enqueueSessionMutation(async () => {
      if (expectedGeneration !== undefined && expectedGeneration !== this.sessionGeneration)
        return false
      if (
        expectedSnapshotGeneration !== undefined &&
        expectedSnapshotGeneration !== this.snapshotGeneration
      )
        return false
      if (credential.tokenType === 'DPoP' && !this.dpopKey) {
        await this.getDpopKey()
      }
      const stored: StoredXmclSession = {
        credential,
        snapshot,
      }
      const credentialChanged =
        this.credential?.sessionId !== credential.sessionId ||
        this.credential.accessToken !== credential.accessToken ||
        this.credential.refreshToken !== credential.refreshToken
      try {
        await this.sessionStorage.put(
          SESSION_SERVICE,
          await this.getSessionStorageAccount(),
          JSON.stringify(stored),
        )
      } catch (error) {
        if (retainCredentialOnPersistenceFailure) {
          this.credential = credential
          this.state.snapshot(snapshot)
          if (credentialChanged) this.sessionGeneration += 1
          this.snapshotGeneration += 1
        }
        throw error
      }
      this.credential = credential
      this.state.snapshot(snapshot)
      if (credentialChanged) this.sessionGeneration += 1
      this.snapshotGeneration += 1
      return true
    })
  }

  private currentSnapshot(credential: XmclSessionCredential): XmclAccountSnapshot {
    return {
      account: this.state.account,
      identities: this.state.identities,
      session: toSessionSummary(credential),
      backupStoragePolicy: this.state.backupStoragePolicy,
    }
  }

  private async getActiveApiEnvironment(): Promise<XmclApiEnvironment> {
    // A transient registry failure must never redirect a staging session into a production slot.
    if (process.env.XMCL_API_ENV === 'staging') return 'staging'
    const flights = await this.app.registry.get(kFlights)
    return resolveXmclApiEnvironment(flights?.[XMCL_API_ENVIRONMENT_FLIGHT])
  }

  private async getSessionStorageAccount(): Promise<string> {
    return sessionStorageAccount(await this.getActiveApiEnvironment())
  }

  private async getDpopKeyStorageAccount(): Promise<string> {
    return dpopKeyStorageAccount(await this.getActiveApiEnvironment())
  }

  private async restore() {
    const raw = await this.sessionStorage.get(
      SESSION_SERVICE,
      await this.getSessionStorageAccount(),
    )
    if (!raw) return
    try {
      const stored = JSON.parse(raw) as StoredXmclSession
      if (!isStoredSession(stored)) {
        await this.clearSession()
        return
      }
      const restoredDpopKey = await this.loadDpopKey(stored)
      if (stored.credential.tokenType === 'DPoP' && !restoredDpopKey) {
        await this.clearSession()
        return
      }
      await this.enqueueSessionMutation(async () => {
        this.dpopKey = restoredDpopKey
        this.credential = stored.credential
        this.state.snapshot(stored.snapshot)
        this.sessionGeneration += 1
        this.snapshotGeneration += 1
      })
    } catch (error) {
      if (error instanceof XmclAccountException) throw error
      await this.clearSession()
    }
  }

  private requireCredential() {
    if (!this.credential) throw new XmclAccountException('xmcl_account_session_missing')
    return this.credential
  }

  private async getDpopKey(): Promise<XmclDpopKey> {
    if (this.dpopKey) return this.dpopKey
    const storedKey = await this.readDpopKey()
    if (storedKey) {
      this.dpopKey = storedKey
      return storedKey
    }
    const raw = await this.sessionStorage.get(
      SESSION_SERVICE,
      await this.getSessionStorageAccount(),
    )
    if (raw) {
      try {
        const stored = JSON.parse(raw) as StoredXmclSession
        const embeddedKey = stored.dpopPrivateJwk
          ? restoreXmclDpopKey(stored.dpopPrivateJwk)
          : undefined
        if (embeddedKey) {
          await this.persistDpopKey(embeddedKey)
          await this.removeEmbeddedDpopKey(stored)
          this.dpopKey = embeddedKey
          return embeddedKey
        }
      } catch (error) {
        if (error instanceof XmclAccountException) throw error
        // Generate a new key when secure storage contains a legacy session.
      }
    }
    const key = generateXmclDpopKey()
    await this.persistDpopKey(key)
    this.dpopKey = key
    return this.dpopKey
  }

  private async loadDpopKey(stored: StoredXmclSession): Promise<XmclDpopKey | undefined> {
    const dedicatedKey = await this.readDpopKey()
    if (dedicatedKey) {
      await this.removeEmbeddedDpopKey(stored)
      return dedicatedKey
    }
    const embeddedKey = stored.dpopPrivateJwk
      ? restoreXmclDpopKey(stored.dpopPrivateJwk)
      : undefined
    if (embeddedKey) {
      await this.persistDpopKey(embeddedKey)
      await this.removeEmbeddedDpopKey(stored)
    }
    return embeddedKey
  }

  private async readDpopKey(): Promise<XmclDpopKey | undefined> {
    const raw = await this.sessionStorage.get(
      DPOP_KEY_SERVICE,
      await this.getDpopKeyStorageAccount(),
    )
    if (!raw) return undefined
    try {
      const stored = JSON.parse(raw) as StoredXmclDpopKey
      return typeof stored.privateJwk === 'string'
        ? restoreXmclDpopKey(stored.privateJwk)
        : undefined
    } catch {
      return undefined
    }
  }

  private async persistDpopKey(key: XmclDpopKey) {
    const stored: StoredXmclDpopKey = { privateJwk: serializeXmclDpopKey(key) }
    return this.sessionStorage.put(
      DPOP_KEY_SERVICE,
      await this.getDpopKeyStorageAccount(),
      JSON.stringify(stored),
    )
  }

  private async removeEmbeddedDpopKey(stored: StoredXmclSession) {
    if (!stored.dpopPrivateJwk) return
    const { dpopPrivateJwk: _, ...withoutDpopPrivateJwk } = stored
    await this.sessionStorage.put(
      SESSION_SERVICE,
      await this.getSessionStorageAccount(),
      JSON.stringify(withoutDpopPrivateJwk),
    )
  }

  private async requireValidCredential() {
    const credential = await this.getValidCredential()
    if (!credential) throw new XmclAccountException('xmcl_account_session_missing')
    return credential
  }

  private clearSession(expectedSessionId?: string) {
    return this.enqueueSessionMutation(async () => {
      if (expectedSessionId && this.credential?.sessionId !== expectedSessionId) return false
      this.credential = undefined
      this.pendingMergeCredential = undefined
      this.exchangedProviderTransactions.clear()
      this.state.guest()
      this.sessionGeneration += 1
      this.snapshotGeneration += 1
      try {
        await this.app.secretStorage.put(
          SESSION_SERVICE,
          await this.getSessionStorageAccount(),
          '',
        )
      } catch {
        this.warn('XMCL session cleared in memory, but secure storage cleanup failed.')
      }
      return true
    })
  }

  private enqueueSessionMutation<T>(mutation: () => Promise<T>): Promise<T> {
    const result = this.sessionMutationQueue.then(mutation, mutation)
    this.sessionMutationQueue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  private logUnexpectedBackendFailure(error: unknown) {
    if (error instanceof XmclAccountApiError && error.status >= 500 &&
        !isExpectedXmclAccountApiError(error.status, error.code)) {
      // Keep the original backend error observable, even when retaining a
      // working snapshot or returning a user-facing missing-session error.
      this.error(error)
    }
  }

  private recordError(error: unknown) {
    const code =
      error instanceof XmclAccountApiError
        ? error.code
        : error instanceof Error
          ? error.message
          : 'xmcl_account_request_failed'
    this.state.operationError({
      code,
      message: 'XMCL account request failed',
    })
  }
}

function toBase64Url(value: Buffer) {
  return value.toString('base64url')
}

function isStoredSession(value: StoredXmclSession): value is StoredXmclSession {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof value.credential?.sessionId === 'string' &&
    typeof value.credential?.accountId === 'string' &&
    typeof value.credential?.accessToken === 'string' &&
    Array.isArray(value.credential?.scopes) &&
    typeof value.credential?.issuedAt === 'string' &&
    typeof value.credential?.expiresAt === 'string' &&
    (value.credential?.tokenType === undefined ||
      value.credential?.tokenType === 'DPoP' ||
      value.credential?.tokenType === 'Bearer') &&
    (value.dpopPrivateJwk === undefined || typeof value.dpopPrivateJwk === 'string') &&
    typeof value.snapshot === 'object' &&
    Array.isArray(value.snapshot?.identities)
  )
}

function isTerminalSessionRefreshError(error: unknown) {
  return (
    (error instanceof XmclAccountApiError &&
      [
        'invalid_refresh_token',
        'refresh_token_expired',
        'refresh_token_replayed',
        'session_revoked',
        'invalid_dpop_proof',
      ].includes(error.code)) ||
    (error instanceof Error && error.message === 'xmcl_account_refresh_token_missing')
  )
}
