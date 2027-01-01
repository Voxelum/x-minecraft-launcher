import type {
  XmclAccount,
  XmclAccountIdentity,
  XmclAccountSnapshot,
  XmclBackupStoragePolicy,
  XmclDedicatedStarterPackOrderOptions,
  XmclMergePreview,
  XmclOAuthProvider,
  XmclSessionSummary,
  XmclTogetherAllowance,
  XmclTogetherAllowances,
  XmclTogetherAllowanceSource,
  XmclTogetherBalance,
  XmclTogetherCheckoutMode,
  XmclTogetherHomeCheckoutOptions,
  XmclTogetherOffer,
  XmclTogetherOrder,
  XmclTogetherOrderFulfillment,
  XmclTogetherOverview,
  XmclTogetherPassOption,
  XmclTogetherSubscription,
  XmclTogetherTrial,
} from '@xmcl/runtime-api'
import {
  createXmclDpopProof,
  generateXmclDpopKey,
  XmclDpopClock,
  type XmclDpopKey,
} from './XmclAccountDpop'

export const M1_LOCAL_CONTRACT_VERSION = 'm1-local-proposal-2026-07-22+shared-v1'
export const XMCL_SHARED_CONTRACT_VERSION = 'shared/v1'

export interface XmclSessionCredential extends XmclSessionSummary {
  accessToken: string
  refreshToken?: string
  tokenType?: 'DPoP' | 'Bearer'
}

export interface XmclAuthResult {
  account: XmclAccount
  identities?: Array<XmclAccountIdentity & { subject?: string }>
  session: XmclSessionCredential
  bindingDisposition?: 'created' | 'restored' | 'linked'
}

export interface XmclBrowserExchange {
  provider: Extract<XmclOAuthProvider, 'google' | 'discord'>
  transactionId: string
  code: string
  state: string
  codeVerifier: string
  redirectUri: string
}

export interface XmclBrowserAuthorization {
  transactionId: string
  authorizationUrl: string
  expiresAt: string
}

interface ApiErrorBody {
  error?: string
  message?: string
  requestId?: string
  details?: {
    mergeId?: string
  }
}

export class XmclAccountApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly requestId?: string,
    readonly mergeId?: string,
  ) {
    super(code)
    this.name = 'XmclAccountApiError'
  }
}

export class XmclAccountSessionResponseError extends TypeError {
  constructor() {
    super('Invalid xmcl session refresh response')
    this.name = 'XmclAccountSessionResponseError'
  }
}

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>
type BaseUrlProvider = string | (() => Promise<string>)

export class XmclAccountApi {
  private dpopKeyPromise: Promise<XmclDpopKey> | undefined
  private readonly dpopClock = new XmclDpopClock()
  private dpopClockSyncPromise: Promise<void> | undefined

  constructor(
    private readonly fetch: FetchLike,
    private readonly baseUrl: BaseUrlProvider = 'https://api.xmcl.app',
    private readonly dpopKeyProvider: () => Promise<XmclDpopKey> | XmclDpopKey = () =>
      generateXmclDpopKey(),
    private readonly togetherBaseUrl: BaseUrlProvider = baseUrl,
    private readonly supportsTrial: boolean | (() => Promise<boolean>) = false,
  ) {}

  async synchronizeDpopClock(): Promise<void> {
    if (this.dpopClock.synchronized) return
    if (this.dpopClockSyncPromise) return this.dpopClockSyncPromise
    const operation = (async () => {
      const baseUrl = typeof this.baseUrl === 'function' ? await this.baseUrl() : this.baseUrl
      const startedAt = performance.now()
      const response = await this.fetch(new URL('/', baseUrl), {
        method: 'HEAD',
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      })
      if (!this.dpopClock.observe(response.headers.get('date'), startedAt)) {
        throw new Error('xmcl_account_server_time_unavailable')
      }
    })()
    this.dpopClockSyncPromise = operation
    try {
      await operation
    } finally {
      if (this.dpopClockSyncPromise === operation) {
        this.dpopClockSyncPromise = undefined
      }
    }
  }

  getServerNow() {
    return this.dpopClock.now()
  }

  private getDpopKey() {
    if (!this.dpopKeyPromise) {
      const pending = Promise.resolve().then(() => this.dpopKeyProvider())
      this.dpopKeyPromise = pending
      void pending.catch(() => {
        if (this.dpopKeyPromise === pending) this.dpopKeyPromise = undefined
      })
    }
    return this.dpopKeyPromise
  }

  async beginBrowserAuthorization(
    provider: Extract<XmclOAuthProvider, 'google' | 'discord'>,
    request: {
      state: string
      redirectUri: string
      codeChallenge: string
    },
    credential?: XmclSessionCredential,
  ): Promise<XmclBrowserAuthorization> {
    const path = credential
      ? `/v1/account/identities/${provider}/authorize`
      : `/v1/auth/${provider}/authorize?${new URLSearchParams({
          state: request.state,
          redirectUri: request.redirectUri,
          codeChallenge: request.codeChallenge,
        })}`
    const body = await this.request<unknown>(
      path,
      credential ? { method: 'POST', body: JSON.stringify(request) } : { method: 'GET' },
      credential,
      credential ? crypto.randomUUID() : undefined,
    )
    if (
      !isRecord(body) ||
      typeof body.transactionId !== 'string' ||
      typeof body.authorizationUrl !== 'string' ||
      typeof body.expiresAt !== 'string'
    ) {
      throw new TypeError('Invalid xmcl authorization response')
    }
    return {
      transactionId: body.transactionId,
      authorizationUrl: body.authorizationUrl,
      expiresAt: body.expiresAt,
    }
  }

  async launcherExchange(
    provider: Extract<XmclOAuthProvider, 'microsoft' | 'modrinth'>,
    providerCredential: string,
    currentCredential?: XmclSessionCredential,
  ): Promise<XmclAuthResult> {
    const body = await this.request<unknown>(
      `/v1/auth/${provider}/launcher-exchange`,
      {
        method: 'POST',
        body: JSON.stringify({
          loginTransactionId: crypto.randomUUID(),
          completedAt: new Date().toISOString(),
          credential: providerCredential,
          dpopJwk: (await this.getDpopKey()).publicJwk,
        }),
      },
      currentCredential,
      crypto.randomUUID(),
    )
    return parseAuthResult(body)
  }

  async exchangeBrowser(
    request: XmclBrowserExchange,
    currentCredential?: XmclSessionCredential,
  ): Promise<XmclAuthResult> {
    const linking = currentCredential !== undefined
    const body = await this.request<unknown>(
      linking
        ? `/v1/account/identities/${request.provider}/complete`
        : `/v1/auth/${request.provider}/exchange`,
      {
        method: 'POST',
        body: JSON.stringify({
          transactionId: request.transactionId,
          code: request.code,
          state: request.state,
          codeVerifier: request.codeVerifier,
          dpopJwk: (await this.getDpopKey()).publicJwk,
        }),
      },
      currentCredential,
      crypto.randomUUID(),
    )
    if (linking) {
      const snapshot = await this.getSnapshot(currentCredential)
      if (!snapshot.account) throw new TypeError('Missing XMCL account after identity link')
      return {
        account: snapshot.account,
        identities: snapshot.identities,
        session: currentCredential,
        bindingDisposition:
          isRecord(body) && isBindingDisposition(body.bindingDisposition)
            ? body.bindingDisposition
            : undefined,
      }
    }
    return parseAuthResult(body)
  }

  async getSnapshot(credential: XmclSessionCredential): Promise<XmclAccountSnapshot> {
    const [accountBody, identitiesBody, backupStoragePolicy] = await Promise.all([
      this.request<unknown>('/v1/account', { method: 'GET' }, credential),
      this.request<unknown>('/v1/account/identities', { method: 'GET' }, credential),
      this.getBackupStoragePolicy(credential).catch(() => undefined),
    ])
    const account = parseAccount(accountBody)
    const identities = parseIdentities(identitiesBody)
    return {
      account,
      identities,
      session: toSessionSummary(credential),
      backupStoragePolicy,
    }
  }

  /** Consumes the published D1/D4 shared v1 policy, never M6 accounting. */
  async getBackupStoragePolicy(
    credential: XmclSessionCredential,
  ): Promise<XmclBackupStoragePolicy> {
    return parseBackupStoragePolicy(
      await this.request<unknown>('/v1/backup-storage-policy', { method: 'GET' }, credential),
    )
  }

  async refreshSession(credential: XmclSessionCredential): Promise<XmclSessionCredential> {
    const body = await this.request<unknown>(
      '/v1/sessions/refresh',
      {
        method: 'POST',
        body: JSON.stringify({
          sessionId: credential.sessionId,
          refreshToken: credential.refreshToken,
        }),
      },
      credential,
      crypto.randomUUID(),
    )
    if (!isRecord(body)) throw new XmclAccountSessionResponseError()
    try {
      return parseSession(body.session)
    } catch (error) {
      if (error instanceof TypeError) throw new XmclAccountSessionResponseError()
      throw error
    }
  }

  async prepareMerge(
    credential: XmclSessionCredential,
    target: {
      provider: Extract<XmclOAuthProvider, 'microsoft' | 'modrinth'>
      credential: string
      completedAt: string
    },
  ): Promise<XmclMergePreview> {
    const body = await this.request<unknown>(
      '/v1/account/merge/prepare',
      {
        method: 'POST',
        body: JSON.stringify(target),
      },
      credential,
      crypto.randomUUID(),
    )
    if (
      !isRecord(body) ||
      typeof body.mergeId !== 'string' ||
      !Array.isArray(body.resources) ||
      !body.resources.every(
        (resource) =>
          isRecord(resource) &&
          typeof resource.type === 'string' &&
          (resource.count === undefined || typeof resource.count === 'number'),
      ) ||
      (body.expiresAt !== undefined && typeof body.expiresAt !== 'string')
    ) {
      throw new TypeError('Invalid xmcl merge preview response')
    }
    return {
      mergeId: body.mergeId,
      resources: body.resources.map((resource) => ({
        type: resource.type,
        count: resource.count,
      })),
      expiresAt: body.expiresAt,
    }
  }

  async confirmMerge(credential: XmclSessionCredential, mergeId: string): Promise<string> {
    const body = await this.request<unknown>(
      '/v1/account/merge/confirm',
      {
        method: 'POST',
        body: JSON.stringify({ mergeId, confirmed: true }),
      },
      credential,
      crypto.randomUUID(),
    )
    if (!isRecord(body) || typeof body.taskId !== 'string') {
      throw new TypeError('Invalid xmcl merge task response')
    }
    return body.taskId
  }

  async revokeSession(credential: XmclSessionCredential, allDevices: boolean): Promise<void> {
    await this.request(
      '/v1/sessions/revoke',
      {
        method: 'POST',
        body: JSON.stringify({
          sessionId: credential.sessionId,
          all: allDevices,
        }),
      },
      credential,
      crypto.randomUUID(),
    )
  }

  private readonly overviewReads = new WeakMap<
    XmclSessionCredential,
    {
      base: string
      pending?: Promise<XmclTogetherOverview>
    }
  >()

  async getTogetherOverview(credential: XmclSessionCredential): Promise<XmclTogetherOverview> {
    const base =
      typeof this.togetherBaseUrl === 'function'
        ? await this.togetherBaseUrl()
        : this.togetherBaseUrl
    let read = this.overviewReads.get(credential)
    if (!read || read.base !== base) {
      read = { base }
      this.overviewReads.set(credential, read)
    }
    if (read.pending) return read.pending
    read.pending = this.fetchOverview(credential, read)
    try {
      return await read.pending
    } finally {
      delete read.pending
    }
  }

  private async fetchOverview(credential: XmclSessionCredential, read: { base: string }) {
    const enabled =
      typeof this.supportsTrial === 'function' ? await this.supportsTrial() : this.supportsTrial
    const unavailable = {
      status: 'unavailable',
      durationSeconds: 604_800,
      turnEgressBytes: 1_000_000_000,
    }
    const [offer, trial, subscription, allowances, balance] = await Promise.all([
      this.request<unknown>(
        '/v1/xmcl-plus/offer',
        { method: 'GET' },
        credential,
        undefined,
        read.base,
      ),
      !enabled
        ? unavailable
        : this.request<unknown>(
            '/v1/xmcl-plus/trial',
            { method: 'GET' },
            credential,
            undefined,
            read.base,
          ).catch((error) => {
            if (error instanceof XmclAccountApiError && error.status === 404) {
              return unavailable
            }
            throw error
          }),
      this.request<unknown>(
        '/v1/xmcl-plus/status',
        { method: 'GET' },
        credential,
        undefined,
        read.base,
      ),
      this.request<unknown>(
        '/v1/xmcl-plus/allowances',
        { method: 'GET' },
        credential,
        undefined,
        read.base,
      ),
      this.request<unknown>(
        '/v1/billing/balance',
        { method: 'GET' },
        credential,
        undefined,
        read.base,
      ),
    ])
    return {
      offer: parseTogetherOffer(offer),
      trial: parseTogetherTrial(trial),
      subscription: subscription === null ? null : parseTogetherSubscription(subscription),
      allowances: parseTogetherAllowances(allowances),
      balance: parseTogetherBalance(balance),
    }
  }

  async claimTogetherTrial(credential: XmclSessionCredential): Promise<XmclTogetherTrial> {
    return parseTogetherTrial(
      await this.request<unknown>(
        '/v1/xmcl-plus/trial',
        { method: 'POST' },
        credential,
        crypto.randomUUID(),
        this.togetherBaseUrl,
      ),
    )
  }

  async createTogetherOrder(
    credential: XmclSessionCredential,
    amountMinor: number,
  ): Promise<XmclTogetherOrder> {
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new RangeError('Together top-up amount must be a positive safe integer')
    }
    return parseTogetherOrder(
      await this.request<unknown>(
        '/v1/billing/waffo/orders',
        {
          method: 'POST',
          body: JSON.stringify({ amountMinor }),
        },
        credential,
        crypto.randomUUID(),
        this.togetherBaseUrl,
      ),
    )
  }

  async createTogetherHomeCheckout(
    credential: XmclSessionCredential,
    options: XmclTogetherHomeCheckoutOptions,
  ): Promise<XmclTogetherOrder> {
    if (options.mode !== 'subscription' && options.mode !== 'pass') {
      throw new RangeError('Together Home checkout mode must be subscription or pass')
    }
    return parseTogetherOrder(
      await this.request<unknown>(
        '/v1/billing/waffo/together-home/checkout',
        {
          method: 'POST',
          body: JSON.stringify({
            mode: options.mode,
            ...(options.months !== undefined ? { months: options.months } : {}),
            ...(options.language ? { language: options.language } : {}),
            ...(options.successUrl ? { successUrl: options.successUrl } : {}),
          }),
        },
        credential,
        crypto.randomUUID(),
        this.togetherBaseUrl,
      ),
    )
  }

  async createDedicatedStarterPackOrder(
    credential: XmclSessionCredential,
    options: XmclDedicatedStarterPackOrderOptions,
  ): Promise<XmclTogetherOrder> {
    if (!options.offerId) {
      throw new RangeError('Dedicated starter pack offerId is required')
    }
    return parseTogetherOrder(
      await this.request<unknown>(
        '/v1/billing/waffo/dedicated/starter-pack',
        {
          method: 'POST',
          body: JSON.stringify({
            offerId: options.offerId,
            offerVersion: String(options.offerVersion),
            ...(options.name?.trim() ? { name: options.name.trim() } : {}),
            ...(options.subdomain?.trim() ? { subdomain: options.subdomain.trim() } : {}),
            ...(options.runtimeTopUpMinor !== undefined
              ? { runtimeTopUpMinor: options.runtimeTopUpMinor }
              : {}),
            ...(options.language ? { language: options.language } : {}),
            ...(options.successUrl ? { successUrl: options.successUrl } : {}),
          }),
        },
        credential,
        crypto.randomUUID(),
        this.togetherBaseUrl,
      ),
    )
  }

  async getTogetherOrder(
    credential: XmclSessionCredential,
    orderId: string,
  ): Promise<XmclTogetherOrder> {
    if (!orderId) throw new RangeError('Together order id is required')
    return parseTogetherOrder(
      await this.request<unknown>(
        `/v1/billing/orders/${encodeURIComponent(orderId)}`,
        { method: 'GET' },
        credential,
        undefined,
        this.togetherBaseUrl,
      ),
    )
  }

  async subscribeTogether(credential: XmclSessionCredential): Promise<XmclTogetherSubscription> {
    return parseTogetherSubscription(
      await this.request<unknown>(
        '/v1/xmcl-plus/subscribe',
        { method: 'POST' },
        credential,
        crypto.randomUUID(),
        this.togetherBaseUrl,
      ),
    )
  }

  async cancelTogether(credential: XmclSessionCredential): Promise<XmclTogetherSubscription> {
    return parseTogetherSubscription(
      await this.request<unknown>(
        '/v1/xmcl-plus/cancel',
        { method: 'POST' },
        credential,
        crypto.randomUUID(),
        this.togetherBaseUrl,
      ),
    )
  }

  async reactivateTogether(credential: XmclSessionCredential): Promise<XmclTogetherSubscription> {
    return parseTogetherSubscription(
      await this.request<unknown>(
        '/v1/xmcl-plus/reactivate',
        { method: 'POST' },
        credential,
        crypto.randomUUID(),
        this.togetherBaseUrl,
      ),
    )
  }

  private async request<T = unknown>(
    path: string,
    init: RequestInit,
    credential?: XmclSessionCredential,
    idempotencyKey?: string,
    baseUrlProvider: BaseUrlProvider = this.baseUrl,
  ): Promise<T> {
    const headers = new Headers(init.headers)
    headers.set('Accept', 'application/json')
    if (init.body) headers.set('Content-Type', 'application/json')
    const baseUrl =
      typeof baseUrlProvider === 'function' ? await baseUrlProvider() : baseUrlProvider
    const url = new URL(path, baseUrl)
    if (credential) {
      const tokenType = credential.tokenType === 'DPoP' ? 'DPoP' : 'Bearer'
      headers.set('Authorization', `${tokenType} ${credential.accessToken}`)
      if (tokenType === 'DPoP') {
        headers.set(
          'DPoP',
          createXmclDpopProof(
            await this.getDpopKey(),
            init.method ?? 'GET',
            url,
            url.pathname === '/v1/sessions/refresh' ? undefined : credential.accessToken,
            this.dpopClock.now(),
          ),
        )
      }
    }
    if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey)

    const startedAt = performance.now()
    const response = await this.fetch(url, {
      ...init,
      headers,
    })
    this.dpopClock.observe(response.headers.get('date'), startedAt)
    if (!response.ok) {
      const text = await response.text()
      let body: ApiErrorBody = {}
      try {
        body = JSON.parse(text) as ApiErrorBody
      } catch {
        // Infrastructure errors such as Cloudflare 1027 are plain text.
      }
      const cloudflareCode = /^error code:\s*(\d+)\s*$/i.exec(text)?.[1]
      const fallbackCode =
        response.status === 429 && cloudflareCode === '1027'
          ? 'xmcl_api_plan_limit_exceeded'
          : response.status === 429
            ? 'xmcl_api_rate_limited'
            : response.status >= 500
              ? 'xmcl_api_unavailable'
              : 'xmcl_account_request_failed'
      throw new XmclAccountApiError(
        response.status,
        typeof body.error === 'string' ? body.error : fallbackCode,
        typeof body.requestId === 'string' ? body.requestId : undefined,
        typeof body.details?.mergeId === 'string' ? body.details.mergeId : undefined,
      )
    }
    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  }
}

export function toSessionSummary(session: XmclSessionCredential): XmclSessionSummary {
  return {
    sessionId: session.sessionId,
    accountId: session.accountId,
    scopes: [...session.scopes],
    issuedAt: session.issuedAt,
    expiresAt: session.expiresAt,
  }
}

function parseAuthResult(value: unknown): XmclAuthResult {
  if (!isRecord(value)) throw new TypeError('Invalid xmcl auth response')
  return {
    account: parseAccount(value.account),
    identities: value.identities === undefined ? undefined : parseIdentities(value.identities),
    session: parseSession(value.session),
    bindingDisposition: isBindingDisposition(value.bindingDisposition)
      ? value.bindingDisposition
      : undefined,
  }
}

function parseAccount(value: unknown): XmclAccount {
  if (
    !isRecord(value) ||
    typeof value.accountId !== 'string' ||
    !isAccountStatus(value.status) ||
    typeof value.createdAt !== 'string'
  ) {
    throw new TypeError('Invalid XMCL account response')
  }
  return {
    accountId: value.accountId,
    status: value.status,
    createdAt: value.createdAt,
  }
}

function parseBackupStoragePolicy(value: unknown): XmclBackupStoragePolicy {
  if (
    !isRecord(value) ||
    Object.keys(value).some((key) => key !== 'freeBytes' && key !== 'policyVersion') ||
    value.freeBytes !== 1_073_741_824 ||
    value.policyVersion !== 1
  ) {
    throw new TypeError('Invalid shared v1 backup storage policy response')
  }
  return {
    freeBytes: 1_073_741_824,
    policyVersion: 1,
  }
}

function parseTogetherMoney(value: unknown) {
  if (
    !isRecord(value) ||
    typeof value.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(value.currency) ||
    !Number.isSafeInteger(value.amountMinor)
  ) {
    throw new TypeError('Invalid Together money response')
  }
  return { currency: value.currency, amountMinor: value.amountMinor }
}

function parseTogetherPassOptions(value: unknown): XmclTogetherPassOption[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) throw new TypeError('Invalid Together passOptions response')
  return value.map((item) => {
    if (
      !isRecord(item) ||
      (item.months !== 1 && item.months !== 3 && item.months !== 12) ||
      !Number.isSafeInteger(item.amountMinor)
    ) {
      throw new TypeError('Invalid Together passOption response')
    }
    return {
      months: item.months,
      amountMinor: item.amountMinor,
    }
  })
}

function parseTogetherCheckoutMode(value: unknown): XmclTogetherCheckoutMode {
  if (
    !isRecord(value) ||
    typeof value.enabled !== 'boolean' ||
    !Array.isArray(value.paymentMethods) ||
    !value.paymentMethods.every((m) => typeof m === 'string')
  ) {
    throw new TypeError('Invalid Together checkoutMode response')
  }
  return {
    enabled: value.enabled,
    paymentMethods: [...value.paymentMethods],
  }
}

function parseTogetherOffer(value: unknown): XmclTogetherOffer {
  if (
    !isRecord(value) ||
    value.offerId !== 'xmcl-plus' ||
    typeof value.displayName !== 'string' ||
    !Number.isSafeInteger(value.aiUnitsPerPeriod) ||
    !Number.isSafeInteger(value.turnEgressBytesPerPeriod) ||
    (value.aiEscalationsPerPeriod !== undefined && !Number.isSafeInteger(value.aiEscalationsPerPeriod))
  ) {
    throw new TypeError('Invalid Together offer response')
  }
  const passOptions = parseTogetherPassOptions(value.passOptions)
  let checkoutModes: XmclTogetherOffer['checkoutModes']
  if (value.checkoutModes !== undefined) {
    if (!isRecord(value.checkoutModes)) {
      throw new TypeError('Invalid Together checkoutModes response')
    }
    checkoutModes = {
      subscription: parseTogetherCheckoutMode(value.checkoutModes.subscription),
      directPass: parseTogetherCheckoutMode(value.checkoutModes.directPass),
    }
  }
  return {
    offerId: 'xmcl-plus',
    displayName: value.displayName,
    monthlyPrice: parseTogetherMoney(value.monthlyPrice),
    aiUnitsPerPeriod: value.aiUnitsPerPeriod,
    turnEgressBytesPerPeriod: value.turnEgressBytesPerPeriod,
    ...(value.aiEscalationsPerPeriod !== undefined
      ? { aiEscalationsPerPeriod: value.aiEscalationsPerPeriod as number }
      : {}),
    ...(passOptions !== undefined ? { passOptions } : {}),
    ...(checkoutModes !== undefined ? { checkoutModes } : {}),
  }
}

function parseTogetherTrial(value: unknown): XmclTogetherTrial {
  if (
    !isRecord(value) ||
    !['available', 'active', 'expired', 'unavailable'].includes(value.status) ||
    !Number.isSafeInteger(value.durationSeconds) ||
    !Number.isSafeInteger(value.turnEgressBytes) ||
    (value.claimedAt !== undefined && typeof value.claimedAt !== 'string') ||
    (value.expiresAt !== undefined && typeof value.expiresAt !== 'string')
  ) {
    throw new TypeError('Invalid Together trial response')
  }
  return {
    status: value.status as XmclTogetherTrial['status'],
    durationSeconds: value.durationSeconds,
    turnEgressBytes: value.turnEgressBytes,
    claimedAt: value.claimedAt,
    expiresAt: value.expiresAt,
  }
}

function parseTogetherSubscription(value: unknown): XmclTogetherSubscription {
  if (
    !isRecord(value) ||
    typeof value.subscriptionId !== 'string' ||
    typeof value.accountId !== 'string' ||
    !['active', 'payment_due', 'cancelled'].includes(value.status) ||
    typeof value.currentPeriodStartedAt !== 'string' ||
    typeof value.currentPeriodEndsAt !== 'string' ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string' ||
    (value.cancelAtPeriodEnd !== undefined && value.cancelAtPeriodEnd !== true) ||
    (value.billingSource !== undefined &&
      value.billingSource !== 'wallet' &&
      value.billingSource !== 'waffo_subscription') ||
    (value.providerOrderId !== undefined && typeof value.providerOrderId !== 'string') ||
    (value.paymentMethod !== undefined && typeof value.paymentMethod !== 'string') ||
    (value.paymentLast4 !== undefined && typeof value.paymentLast4 !== 'string')
  ) {
    throw new TypeError('Invalid Together subscription response')
  }
  return {
    subscriptionId: value.subscriptionId,
    accountId: value.accountId,
    status: value.status as XmclTogetherSubscription['status'],
    currentPeriodStartedAt: value.currentPeriodStartedAt,
    currentPeriodEndsAt: value.currentPeriodEndsAt,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    cancelAtPeriodEnd: value.cancelAtPeriodEnd,
    ...(value.billingSource !== undefined ? { billingSource: value.billingSource } : {}),
    ...(value.providerOrderId !== undefined ? { providerOrderId: value.providerOrderId } : {}),
    ...(value.paymentMethod !== undefined ? { paymentMethod: value.paymentMethod } : {}),
    ...(value.paymentLast4 !== undefined ? { paymentLast4: value.paymentLast4 } : {}),
  }
}

function parseTogetherAllowance(value: unknown): XmclTogetherAllowance {
  if (
    !isRecord(value) ||
    !Number.isSafeInteger(value.included) ||
    !Number.isSafeInteger(value.consumed) ||
    !Number.isSafeInteger(value.remaining) ||
    !['not_configured', 'active'].includes(value.meteringStatus as string)
  ) {
    throw new TypeError('Invalid Together allowance response')
  }
  return {
    included: value.included as number,
    consumed: value.consumed as number,
    remaining: value.remaining as number,
    meteringStatus: value.meteringStatus as XmclTogetherAllowance['meteringStatus'],
  }
}

function parseTogetherAllowances(value: unknown): XmclTogetherAllowances {
  if (!isRecord(value) || !Array.isArray(value.sources)) {
    throw new TypeError('Invalid Together allowances response')
  }
  const sources = value.sources.map((source) => {
    if (
      !isRecord(source) ||
      typeof source.source !== 'string' ||
      source.source.length === 0 ||
      typeof source.referenceId !== 'string' ||
      !Number.isSafeInteger(source.aiUnits) ||
      !Number.isSafeInteger(source.turnEgressBytes) ||
      (source.aiEscalations !== undefined && !Number.isSafeInteger(source.aiEscalations)) ||
      typeof source.periodStartedAt !== 'string' ||
      typeof source.periodEndsAt !== 'string'
    ) {
      throw new TypeError('Invalid Together allowance source response')
    }
    return {
      source: source.source as XmclTogetherAllowanceSource['source'],
      referenceId: source.referenceId,
      aiUnits: source.aiUnits as number,
      turnEgressBytes: source.turnEgressBytes as number,
      ...(source.aiEscalations !== undefined ? { aiEscalations: source.aiEscalations as number } : {}),
      periodStartedAt: source.periodStartedAt,
      periodEndsAt: source.periodEndsAt,
    }
  })
  let aiEscalations: XmclTogetherAllowances['aiEscalations']
  if (value.aiEscalations !== undefined) {
    const parsed = parseTogetherAllowance(value.aiEscalations)
    const rawEsc = value.aiEscalations as Record<string, unknown>
    if (rawEsc.perServicePerPeriod !== undefined && !Number.isSafeInteger(rawEsc.perServicePerPeriod)) {
      throw new TypeError('Invalid Together aiEscalations.perServicePerPeriod response')
    }
    if (rawEsc.perPlusPerPeriod !== undefined && !Number.isSafeInteger(rawEsc.perPlusPerPeriod)) {
      throw new TypeError('Invalid Together aiEscalations.perPlusPerPeriod response')
    }
    aiEscalations = {
      ...parsed,
      ...(rawEsc.perServicePerPeriod !== undefined
        ? { perServicePerPeriod: rawEsc.perServicePerPeriod as number }
        : {}),
      ...(rawEsc.perPlusPerPeriod !== undefined
        ? { perPlusPerPeriod: rawEsc.perPlusPerPeriod as number }
        : {}),
    }
  }
  return {
    sources,
    aiUnits: parseTogetherAllowance(value.aiUnits),
    turnEgressBytes: parseTogetherAllowance(value.turnEgressBytes),
    ...(aiEscalations ? { aiEscalations } : {}),
  }
}

function parseTogetherBalance(value: unknown): XmclTogetherBalance {
  if (!isRecord(value) || typeof value.accountId !== 'string') {
    throw new TypeError('Invalid Together balance response')
  }
  return {
    accountId: value.accountId,
    available: parseTogetherMoney(value.available),
    reserved: parseTogetherMoney(value.reserved),
  }
}

function parseTogetherOrderFulfillment(value: unknown): XmclTogetherOrderFulfillment | undefined {
  if (value === undefined) return undefined
  if (
    !isRecord(value) ||
    (value.status !== 'fulfilled' && value.status !== 'failed') ||
    typeof value.fulfilledAt !== 'string' ||
    (value.serviceId !== undefined && typeof value.serviceId !== 'string') ||
    (value.errorCode !== undefined && typeof value.errorCode !== 'string')
  ) {
    throw new TypeError('Invalid Together order fulfillment response')
  }
  return {
    status: value.status,
    fulfilledAt: value.fulfilledAt,
    ...(value.serviceId !== undefined ? { serviceId: value.serviceId } : {}),
    ...(value.errorCode !== undefined ? { errorCode: value.errorCode } : {}),
  }
}

function parseTogetherOrder(value: unknown): XmclTogetherOrder {
  if (
    !isRecord(value) ||
    typeof value.orderId !== 'string' ||
    !['pending', 'completed', 'failed'].includes(value.status) ||
    (value.approvalUrl !== undefined && typeof value.approvalUrl !== 'string') ||
    (value.intent !== undefined && !isRecord(value.intent)) ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new TypeError('Invalid Together order response')
  }
  const fulfillment = parseTogetherOrderFulfillment(value.fulfillment)
  return {
    orderId: value.orderId,
    cashAmount: parseTogetherMoney(value.cashAmount),
    approvalUrl: value.approvalUrl,
    status: value.status as XmclTogetherOrder['status'],
    ...(value.intent !== undefined ? { intent: value.intent } : {}),
    ...(fulfillment !== undefined ? { fulfillment } : {}),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
}

function parseIdentities(value: unknown): XmclAccountIdentity[] {
  if (!Array.isArray(value)) throw new TypeError('Invalid xmcl identities response')
  return value.map((identity) => {
    if (
      !isRecord(identity) ||
      !isProvider(identity.provider) ||
      !isLinkedBy(identity.linkedBy) ||
      typeof identity.linkedAt !== 'string' ||
      (identity.displayName !== undefined && typeof identity.displayName !== 'string')
    ) {
      throw new TypeError('Invalid xmcl identity response')
    }
    return {
      provider: identity.provider,
      displayName: identity.displayName,
      linkedBy: identity.linkedBy,
      linkedAt: identity.linkedAt,
    }
  })
}

function parseSession(value: unknown): XmclSessionCredential {
  if (
    !isRecord(value) ||
    typeof value.sessionId !== 'string' ||
    typeof value.accountId !== 'string' ||
    typeof value.accessToken !== 'string' ||
    !Array.isArray(value.scopes) ||
    !value.scopes.every((scope) => typeof scope === 'string') ||
    typeof value.issuedAt !== 'string' ||
    typeof value.expiresAt !== 'string' ||
    (value.refreshToken !== undefined && typeof value.refreshToken !== 'string') ||
    (value.tokenType !== undefined && value.tokenType !== 'DPoP' && value.tokenType !== 'Bearer')
  ) {
    throw new TypeError('Invalid xmcl session response')
  }
  return {
    sessionId: value.sessionId,
    accountId: value.accountId,
    accessToken: value.accessToken,
    refreshToken: value.refreshToken,
    tokenType: value.tokenType,
    scopes: [...value.scopes],
    issuedAt: value.issuedAt,
    expiresAt: value.expiresAt,
  }
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null
}

function isAccountStatus(value: unknown): value is XmclAccount['status'] {
  return (
    value === 'active' || value === 'merged' || value === 'deletion_pending' || value === 'deleted'
  )
}

function isProvider(value: unknown): value is XmclOAuthProvider {
  return value === 'microsoft' || value === 'modrinth' || value === 'google' || value === 'discord'
}

function isLinkedBy(value: unknown): value is XmclAccountIdentity['linkedBy'] {
  return value === 'launcher_bootstrap' || value === 'launcher_link' || value === 'web_link'
}

function isBindingDisposition(
  value: unknown,
): value is NonNullable<XmclAuthResult['bindingDisposition']> {
  return value === 'created' || value === 'restored' || value === 'linked'
}
