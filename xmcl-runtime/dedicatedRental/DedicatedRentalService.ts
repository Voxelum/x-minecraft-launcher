import {
  DedicatedRentalServiceKey,
  Exception,
  type DedicatedRentalAllocation,
  type DedicatedRentalBootstrapResult,
  type DedicatedRentalOffer,
  type DedicatedRentalReconcileResult,
  type DedicatedRentalReleaseResult,
  type DedicatedRentalService as IDedicatedRentalService,
  type DedicatedRentalServiceDetail,
  type DedicatedRentalServiceRecord,
} from '@xmcl/runtime-api'
import { randomUUID } from 'crypto'
import { Inject, LauncherApp, LauncherAppKey } from '~/app'
import { resolveXmclApiEndpoints, XMCL_API_ENVIRONMENT_FLIGHT } from '~/app/xmclApiBaseUrl'
import { kFlights } from '~/infra'
import { AbstractService, ExposeServiceKey } from '~/service'
import { kXmclSessionAuthorization, XmclAccountService } from '~/xmclAccount'

export class DedicatedRentalApiError extends Exception<{
  type: 'dedicatedRentalApi'
  status: number
  code: string
  requestId?: string
}> {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
    readonly requestId?: string,
  ) {
    super(
      {
        type: 'dedicatedRentalApi',
        status,
        code,
        ...(requestId ? { requestId } : {}),
      },
      message || code,
    )
    this.name = 'DedicatedRentalApiError'
  }
}

@ExposeServiceKey(DedicatedRentalServiceKey)
export class DedicatedRentalService extends AbstractService implements IDedicatedRentalService {
  constructor(
    @Inject(LauncherAppKey) app: LauncherApp,
    @Inject(XmclAccountService) private readonly account: XmclAccountService,
  ) {
    super(app)
  }

  private async resolveBaseUrl(): Promise<string> {
    const flights = await this.app.registry.get(kFlights).catch((): Record<string, unknown> => ({}))
    return resolveXmclApiEndpoints(
      flights.xmclBillingApiBaseUrl ?? flights.xmclApiBaseUrl,
      () =>
        this.app
          .getLogger('DedicatedRentalApi')
          .warn('Ignoring invalid API override flight; using default XMCL API origin.'),
      flights[XMCL_API_ENVIRONMENT_FLIGHT],
    ).common
  }

  private async request<T>(
    path: string,
    init: { method: 'GET' | 'POST'; body?: unknown; idempotencyKey?: string },
  ): Promise<T> {
    const baseUrl = await this.resolveBaseUrl()
    const url = new URL(path.replace(/^\/+/, ''), `${baseUrl.replace(/\/+$/, '')}/`).toString()
    const auth = await this.account[kXmclSessionAuthorization]({
      method: init.method,
      url,
    })
    if (!auth) {
      throw new DedicatedRentalApiError(401, 'xmcl_account_session_missing', 'Sign in to manage dedicated servers.')
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Request-Id': randomUUID(),
      Authorization:
        auth.tokenType === 'DPoP' && auth.dpopProof
          ? `DPoP ${auth.accessToken}`
          : `Bearer ${auth.accessToken}`,
    }
    if (auth.tokenType === 'DPoP' && auth.dpopProof) {
      headers.DPoP = auth.dpopProof
    }
    if (init.idempotencyKey) {
      headers['Idempotency-Key'] = init.idempotencyKey
    }
    let body: string | undefined
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(init.body)
    }

    const response = await this.app.fetch(url, {
      method: init.method,
      headers,
      body,
    })

    if (!response.ok) {
      let payload: { error?: string; message?: string; requestId?: string } | undefined
      try {
        payload = (await response.json()) as typeof payload
      } catch {
        // non-JSON response body
      }
      throw new DedicatedRentalApiError(
        response.status,
        payload?.error ?? `http_${response.status}`,
        payload?.message ?? payload?.error ?? `Request failed (${response.status})`,
        payload?.requestId,
      )
    }

    return (await response.json()) as T
  }

  async listDedicatedRentalOffers(): Promise<DedicatedRentalOffer[]> {
    const res = await this.request<{ offers: DedicatedRentalOffer[] }>('/v1/dedicated-rental/offers', {
      method: 'GET',
    })
    return res.offers ?? []
  }

  async listDedicatedRentalServices(): Promise<DedicatedRentalServiceRecord[]> {
    const res = await this.request<{ services: DedicatedRentalServiceRecord[] }>(
      '/v1/dedicated-rental/services',
      { method: 'GET' },
    )
    return res.services ?? []
  }

  async getDedicatedRentalService(serviceId: string): Promise<DedicatedRentalServiceDetail> {
    return await this.request<DedicatedRentalServiceDetail>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}`,
      { method: 'GET' },
    )
  }

  async createDedicatedRentalService(input: {
    offerId: string
    offerVersion: number
    name?: string
    idempotencyKey: string
  }): Promise<DedicatedRentalServiceRecord> {
    return await this.request<DedicatedRentalServiceRecord>('/v1/dedicated-rental/services', {
      method: 'POST',
      idempotencyKey: input.idempotencyKey,
      body: {
        offerId: input.offerId,
        offerVersion: input.offerVersion,
        ...(input.name?.trim() ? { name: input.name.trim() } : {}),
      },
    })
  }

  async startDedicatedRentalService(
    serviceId: string,
    idempotencyKey: string,
  ): Promise<DedicatedRentalAllocation> {
    return await this.request<DedicatedRentalAllocation>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/start`,
      {
        method: 'POST',
        idempotencyKey,
      },
    )
  }

  async reconcileDedicatedRentalService(serviceId: string): Promise<DedicatedRentalReconcileResult> {
    return await this.request<DedicatedRentalReconcileResult>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/reconcile`,
      { method: 'POST' },
    )
  }

  async bootstrapDedicatedRentalService(serviceId: string): Promise<DedicatedRentalBootstrapResult> {
    return await this.request<DedicatedRentalBootstrapResult>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/bootstrap`,
      { method: 'POST' },
    )
  }

  async stopDedicatedRentalService(
    serviceId: string,
    idempotencyKey: string,
  ): Promise<DedicatedRentalAllocation> {
    return await this.request<DedicatedRentalAllocation>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/stop`,
      {
        method: 'POST',
        idempotencyKey,
      },
    )
  }

  async releaseDedicatedRentalService(
    serviceId: string,
    forceEmergency = false,
  ): Promise<DedicatedRentalReleaseResult> {
    return await this.request<DedicatedRentalReleaseResult>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/release`,
      {
        method: 'POST',
        ...(forceEmergency ? { body: { forceEmergency: true } } : {}),
      },
    )
  }
}
