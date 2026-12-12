import {
  DedicatedRentalServiceKey,
  Exception,
  type DedicatedRentalAllocation,
  type DedicatedRentalBootstrapResult,
  type DedicatedRentalCatalog,
  type DedicatedRentalConsoleCommandResult,
  type DedicatedRentalConsoleSnapshot,
  type DedicatedRentalDeployInstanceResult,
  type DedicatedRentalFundingLinkResult,
  type DedicatedRentalOffer,
  type DedicatedRentalReconcileResult,
  type DedicatedRentalReleaseResult,
  type DedicatedRentalService as IDedicatedRentalService,
  type DedicatedRentalServiceDetail,
  type DedicatedRentalServiceRecord,
  type DedicatedRentalUpdateInput,
  type DedicatedRentalWorldDownloadResult,
} from '@xmcl/runtime-api'
import { ModrinthV2Client } from '@xmcl/modrinth'
import { randomUUID } from 'crypto'
import { Inject, LauncherApp, LauncherAppKey } from '~/app'
import { resolveXmclApiEndpoints, XMCL_API_ENVIRONMENT_FLIGHT } from '~/app/xmclApiBaseUrl'
import { kFlights } from '~/infra'
import { InstanceManifestService } from '~/instanceIO'
import { AbstractService, ExposeServiceKey } from '~/service'
import { kXmclSessionAuthorization, XmclAccountService } from '~/xmclAccount'
import { buildLeanServerBundleZip, detectClientOnlyModPaths, planLeanServerBundle } from './leanBundle'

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
    init: { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; idempotencyKey?: string },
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

  async getDedicatedRentalCatalog(): Promise<DedicatedRentalCatalog> {
    const baseUrl = await this.resolveBaseUrl()
    const res = await this.request<{
      offers?: DedicatedRentalOffer[]
      dnsBaseDomain?: string
      recommendedRegionCode?: string
      clientCountry?: string
    }>(
      '/v1/dedicated-rental/offers',
      { method: 'GET' },
    )
    const fallbackDomain = baseUrl.includes('staging')
      ? 'play-staging.xmcl.app'
      : 'play.xmcl.app'
    return {
      offers: res.offers ?? [],
      dnsBaseDomain: res.dnsBaseDomain || fallbackDomain,
      ...(res.recommendedRegionCode ? { recommendedRegionCode: res.recommendedRegionCode } : {}),
      ...(res.clientCountry ? { clientCountry: res.clientCountry } : {}),
    }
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
    subdomain?: string
    idempotencyKey: string
  }): Promise<DedicatedRentalServiceRecord> {
    return await this.request<DedicatedRentalServiceRecord>('/v1/dedicated-rental/services', {
      method: 'POST',
      idempotencyKey: input.idempotencyKey,
      body: {
        offerId: input.offerId,
        offerVersion: input.offerVersion,
        ...(input.name?.trim() ? { name: input.name.trim() } : {}),
        ...(input.subdomain?.trim() ? { subdomain: input.subdomain.trim() } : {}),
      },
    })
  }

  async updateDedicatedRentalSubdomain(
    serviceId: string,
    subdomain: string,
  ): Promise<DedicatedRentalServiceRecord> {
    return await this.request<DedicatedRentalServiceRecord>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/subdomain`,
      {
        method: 'PUT',
        body: { subdomain: subdomain.trim() },
      },
    )
  }

  async updateDedicatedRentalService(
    serviceId: string,
    input: DedicatedRentalUpdateInput,
  ): Promise<DedicatedRentalServiceRecord> {
    const body: Record<string, unknown> = {}
    if (input.name !== undefined) body.name = input.name.trim()
    if (input.subdomain !== undefined) body.subdomain = input.subdomain.trim()
    if (input.idleAutoStopMinutes !== undefined) body.idleAutoStopMinutes = input.idleAutoStopMinutes
    if (input.onlineMode !== undefined) body.onlineMode = input.onlineMode
    if (input.motd !== undefined) body.motd = input.motd
    if (input.maxPlayers !== undefined) body.maxPlayers = input.maxPlayers
    if (input.viewDistance !== undefined) body.viewDistance = input.viewDistance
    if (input.difficulty !== undefined) body.difficulty = input.difficulty
    if (input.gamemode !== undefined) body.gamemode = input.gamemode
    if (input.pvp !== undefined) body.pvp = input.pvp
    if (input.whitelistEnabled !== undefined) body.whitelistEnabled = input.whitelistEnabled
    return await this.request<DedicatedRentalServiceRecord>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}`,
      {
        method: 'PATCH',
        body,
      },
    )
  }

  async cancelDedicatedRentalService(serviceId: string): Promise<DedicatedRentalServiceRecord> {
    return await this.request<DedicatedRentalServiceRecord>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/cancel`,
      { method: 'POST' },
    )
  }

  async getDedicatedRentalConsole(serviceId: string): Promise<DedicatedRentalConsoleSnapshot> {
    return await this.request<DedicatedRentalConsoleSnapshot>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/console`,
      { method: 'GET' },
    )
  }

  async sendDedicatedRentalConsoleCommand(
    serviceId: string,
    command: string,
  ): Promise<DedicatedRentalConsoleCommandResult> {
    return await this.request<DedicatedRentalConsoleCommandResult>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/console`,
      {
        method: 'POST',
        body: { command: command.trim() },
      },
    )
  }

  async getDedicatedRentalWorldDownload(serviceId: string): Promise<DedicatedRentalWorldDownloadResult> {
    return await this.request<DedicatedRentalWorldDownloadResult>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/world/download`,
      { method: 'GET' },
    )
  }

  async resetDedicatedRentalWorld(serviceId: string): Promise<DedicatedRentalServiceRecord> {
    return await this.request<DedicatedRentalServiceRecord>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/world/reset`,
      { method: 'POST' },
    )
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

  private async resolveShareOrigin(): Promise<string> {
    const baseUrl = await this.resolveBaseUrl()
    return baseUrl.includes('staging') ? 'https://staging.xmcl.app' : 'https://www.xmcl.app'
  }

  private normalizeFundingLinkResult(
    raw: Partial<DedicatedRentalFundingLinkResult> & { enabled?: boolean },
    shareOrigin: string,
  ): DedicatedRentalFundingLinkResult {
    return {
      ...raw,
      shareEnabled: Boolean(raw.shareEnabled ?? raw.enabled),
      shareOrigin: raw.shareOrigin || shareOrigin,
    }
  }

  async getDedicatedRentalFundingLink(serviceId: string): Promise<DedicatedRentalFundingLinkResult> {
    const [result, shareOrigin] = await Promise.all([
      this.request<Partial<DedicatedRentalFundingLinkResult> & { enabled?: boolean }>(
        `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/funding-link`,
        { method: 'GET' },
      ),
      this.resolveShareOrigin(),
    ])
    return this.normalizeFundingLinkResult(result, shareOrigin)
  }

  async enableDedicatedRentalFundingLink(
    serviceId: string,
    options?: { rotate?: boolean },
  ): Promise<DedicatedRentalFundingLinkResult> {
    const [result, shareOrigin] = await Promise.all([
      this.request<Partial<DedicatedRentalFundingLinkResult> & { enabled?: boolean }>(
        `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/funding-link`,
        {
          method: 'POST',
          idempotencyKey: randomUUID(),
          body: options?.rotate ? { rotate: true } : {},
        },
      ),
      this.resolveShareOrigin(),
    ])
    return this.normalizeFundingLinkResult(result, shareOrigin)
  }

  async disableDedicatedRentalFundingLink(serviceId: string): Promise<DedicatedRentalFundingLinkResult> {
    const [result, shareOrigin] = await Promise.all([
      this.request<Partial<DedicatedRentalFundingLinkResult> & { enabled?: boolean }>(
        `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/funding-link`,
        {
          method: 'DELETE',
          idempotencyKey: randomUUID(),
        },
      ),
      this.resolveShareOrigin(),
    ])
    return this.normalizeFundingLinkResult(result, shareOrigin)
  }

  async deployInstanceToDedicatedRental(input: {
    serviceId: string
    instancePath: string
    onlineMode?: boolean
    motd?: string
  }): Promise<DedicatedRentalDeployInstanceResult> {
    const manifestService = await this.app.registry.getOrCreate(InstanceManifestService)
    const manifest = await manifestService.getInstanceManifest({
      path: input.instancePath,
      hashes: ['sha1', 'sha256'],
    })

    // Detect client-only mods from local jar metadata + Modrinth server_side === 'unsupported'
    const [clientOnlyModPaths, clientOnlyModrinthProjectIds] = await Promise.all([
      detectClientOnlyModPaths(input.instancePath, manifest.files).catch(() => new Set<string>()),
      this.resolveClientOnlyModrinthProjectIds(manifest.files),
    ])

    const plan = planLeanServerBundle(manifest.runtime, manifest.files, {
      clientOnlyModPaths,
      clientOnlyModrinthProjectIds,
    })

    let bundleId: string | undefined
    let bundleSizeBytes = 0
    if (plan.bundledConfigs.length > 0 || plan.bundledMods.length > 0) {
      const built = await buildLeanServerBundleZip(input.instancePath, plan)
      bundleSizeBytes = built.sizeBytes
      const grant = await this.request<{
        bundleId: string
        uploadUrl: string
        headers?: Record<string, string>
      }>(
        `/v1/dedicated-rental/services/${encodeURIComponent(input.serviceId)}/bundle/prepare`,
        {
          method: 'POST',
          body: {
            sha256: built.sha256,
            sizeBytes: built.sizeBytes,
          },
        },
      )

      const putHeaders: Record<string, string> = {
        'Content-Type': 'application/zip',
        ...grant.headers,
      }
      if (!putHeaders['x-ms-blob-type'] && grant.uploadUrl.includes('.blob.core.windows.net')) {
        putHeaders['x-ms-blob-type'] = 'BlockBlob'
      }
      const uploadResp = await this.app.fetch(grant.uploadUrl, {
        method: 'PUT',
        headers: putHeaders,
        body: new Uint8Array(built.zipBytes),
      })
      if (!uploadResp.ok) {
        throw new DedicatedRentalApiError(
          uploadResp.status,
          'bundle_upload_failed',
          `Failed to upload lean server bundle (HTTP ${uploadResp.status})`,
        )
      }
      bundleId = grant.bundleId
    }

    const service = await this.request<DedicatedRentalServiceRecord>(
      `/v1/dedicated-rental/services/${encodeURIComponent(input.serviceId)}/modpack`,
      {
        method: 'PUT',
        body: {
          minecraftVersion: plan.minecraftVersion,
          loaderKind: plan.loaderKind,
          ...(plan.loaderVersion ? { loaderVersion: plan.loaderVersion } : {}),
          remoteMods: plan.remoteMods,
          ...(bundleId ? { bundleId } : {}),
          ...(typeof input.onlineMode === 'boolean' ? { onlineMode: input.onlineMode } : {}),
          ...(input.motd?.trim() ? { motd: input.motd.trim() } : {}),
        },
      },
    )

    return {
      service,
      minecraftVersion: plan.minecraftVersion,
      loaderKind: plan.loaderKind,
      ...(plan.loaderVersion ? { loaderVersion: plan.loaderVersion } : {}),
      remoteModCount: plan.remoteMods.length,
      bundledModCount: plan.bundledMods.length,
      bundledConfigCount: plan.bundledConfigs.length,
      bundleSizeBytes,
      skippedClientOnlyMods: plan.skippedClientOnlyMods,
    }
  }

  private async resolveClientOnlyModrinthProjectIds(
    files: ReadonlyArray<{ modrinth?: { projectId?: string } }>,
  ): Promise<Set<string>> {
    const result = new Set<string>()
    const ids = Array.from(
      new Set(
        files
          .map((f) => f.modrinth?.projectId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    )
    if (ids.length === 0) return result
    try {
      const modrinth = await this.app.registry.get(ModrinthV2Client)
      const projects = await modrinth.getProjects(ids)
      for (const proj of projects) {
        if (proj && proj.server_side === 'unsupported' && proj.id) {
          result.add(proj.id)
        }
      }
    } catch {
      // Best-effort: fall back to jar metadata + curated client-only list
    }
    return result
  }
}
