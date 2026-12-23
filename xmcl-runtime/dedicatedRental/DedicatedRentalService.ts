import {
  DedicatedRentalServiceKey,
  Exception,
  type DedicatedRentalAllocation,
  type DedicatedRentalBootstrapResult,
  type DedicatedRentalCatalog,
  type DedicatedRentalConsoleCommandResult,
  type DedicatedRentalConsoleSnapshot,
  type DedicatedRentalDeployInstanceResult,
  type DedicatedRentalDiagnosticsSnapshot,
  type DedicatedRentalFundingLinkResult,
  type DedicatedRentalLocalMigrationSummary,
  type DedicatedRentalOffer,
  type DedicatedRentalReconcileResult,
  type DedicatedRentalReleaseResult,
  type DedicatedRentalService as IDedicatedRentalService,
  type DedicatedRentalServiceDetail,
  type DedicatedRentalServiceRecord,
  type DedicatedRentalUpdateInput,
  type DedicatedRentalRecoveryDownload,
  type DedicatedRentalWorldDownloadResult,
  type DedicatedRentalWorldUploadResult,
} from '@xmcl/runtime-api'
import { ModrinthV2Client } from '@xmcl/modrinth'
import { createHash, randomUUID } from 'crypto'
import { createReadStream, createWriteStream } from 'fs'
import { mkdtemp, readdir, readFile, rm, stat } from 'fs/promises'
import { tmpdir } from 'os'
import { basename, join, relative } from 'path'
import { pipeline } from 'stream/promises'
import { pack } from 'tar-stream'
import { createGzip } from 'zlib'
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

  async getDedicatedRentalDiagnostics(serviceId: string): Promise<DedicatedRentalDiagnosticsSnapshot> {
    const res = await this.request<{ diagnostics?: DedicatedRentalDiagnosticsSnapshot } | DedicatedRentalDiagnosticsSnapshot>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/diagnostics`,
      { method: 'GET' },
    )
    if (res && typeof res === 'object' && 'diagnostics' in res && res.diagnostics) {
      return res.diagnostics
    }
    return res as DedicatedRentalDiagnosticsSnapshot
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

  async getDedicatedRentalWorldDownload(serviceId: string, recovery?: DedicatedRentalRecoveryDownload): Promise<DedicatedRentalWorldDownloadResult> {
    if (recovery !== undefined && (recovery?.source !== 'recovery' || !recovery.revisionId?.trim())) {
      throw new DedicatedRentalApiError(400, 'invalid_snapshot_source')
    }
    const result = await this.request<DedicatedRentalWorldDownloadResult>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/world/download${recovery ? '?source=recovery' : ''}`,
      { method: 'GET' },
    )
    // Older APIs may ignore the source query. Never label a different revision as the rescue.
    if (recovery ? result.source !== 'recovery' || result.revisionId !== recovery.revisionId
      : result.source !== undefined && result.source !== 'canonical') {
      throw new DedicatedRentalApiError(409, 'snapshot_source_changed')
    }
    return result
  }

  private async requireIdleWorld(serviceId: string) {
    const { service, activeAllocation } = await this.getDedicatedRentalService(serviceId)
    if (service.status !== 'active' || service.activeAllocationId || activeAllocation || service.activeAllocation
      || service.saveStatus === 'saving' || service.saveStatus === 'recovery_required'
      || (service.saveStatus === 'saved' && service.canonical?.generation !== service.generation)) {
      throw new DedicatedRentalApiError(409, 'world_save_pending')
    }
  }

  async resetDedicatedRentalWorld(serviceId: string): Promise<DedicatedRentalServiceRecord> {
    await this.requireIdleWorld(serviceId)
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
    generation?: number,
  ): Promise<DedicatedRentalAllocation> {
    if (generation !== undefined && (!Number.isSafeInteger(generation) || generation < 1)) {
      throw new DedicatedRentalApiError(400, 'invalid_generation')
    }
    const query = generation === undefined ? '' : `?generation=${generation}`
    try {
      return await this.request<DedicatedRentalAllocation>(
        `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/stop${query}`,
        { method: 'POST', idempotencyKey },
      )
    } catch (error) {
      if (generation === undefined || (error instanceof DedicatedRentalApiError && error.status < 500)) {
        throw error
      }
      // A dropped response is not proof of failure. Never replay a mutation against a
      // potentially newer run. Only accept a confirmed stop of the requested generation.
      const detail = await this.getDedicatedRentalService(serviceId).catch(() => undefined)
      const run = detail?.activeAllocation
      if (detail?.service?.serviceId === serviceId && detail.service.generation === generation
        && run?.serviceId === serviceId && run.generation === generation
        && run.desiredState === 'stop' && ['stopping', 'saved', 'releasing'].includes(run.stage)) {
        return run
      }
      throw error
    }
  }

  async releaseDedicatedRentalService(
    serviceId: string,
    forceEmergency = false,
  ): Promise<DedicatedRentalReleaseResult> {
    if (forceEmergency) throw new DedicatedRentalApiError(409, 'emergency_release_disabled')
    return await this.request<DedicatedRentalReleaseResult>(
      `/v1/dedicated-rental/services/${encodeURIComponent(serviceId)}/release`,
      {
        method: 'POST',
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

  private async computeDirectoryStats(dirPath: string): Promise<{ files: number; bytes: number }> {
    let files = 0
    let bytes = 0
    const walk = async (current: string) => {
      let entries
      try {
        entries = await readdir(current, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (entry.name === 'session.lock') continue
        const full = join(current, entry.name)
        if (entry.isDirectory()) {
          await walk(full)
        } else if (entry.isFile()) {
          const st = await stat(full).catch(() => undefined)
          if (st) {
            files += 1
            bytes += st.size
          }
        }
      }
    }
    await walk(dirPath)
    return { files, bytes }
  }

  private async collectWorldArchiveFiles(worldRoot: string): Promise<Array<{ source: string; target: string }>> {
    const collected: Array<{ source: string; target: string }> = []
    const walk = async (root: string, prefix: string, current: string) => {
      const entries = await readdir(current, { withFileTypes: true })
      entries.sort((a, b) => a.name.localeCompare(b.name))
      for (const entry of entries) {
        if (entry.name === 'session.lock') continue
        const full = join(current, entry.name)
        if (entry.isDirectory()) {
          await walk(root, prefix, full)
        } else if (entry.isFile()) {
          const rel = relative(root, full).replaceAll('\\', '/')
          collected.push({ source: full, target: `${prefix}/${rel}` })
        }
      }
    }
    await walk(worldRoot, 'world', worldRoot)
    // Also include sibling Bukkit/Paper dimension directories if archiving server/world
    if (basename(worldRoot) === 'world') {
      const parent = join(worldRoot, '..')
      for (const extra of ['world_nether', 'world_the_end']) {
        const extraDir = join(parent, extra)
        const st = await stat(extraDir).catch(() => undefined)
        if (st?.isDirectory()) {
          await walk(extraDir, extra, extraDir)
        }
      }
    }
    return collected
  }

  async inspectLocalServerMigration(instancePath: string): Promise<DedicatedRentalLocalMigrationSummary> {
    let serverConfig: {
      eula?: boolean
      motd?: string
      maxPlayers?: number
      onlineMode?: boolean
      mods?: string[]
    } | undefined
    try {
      const raw = JSON.parse(await readFile(join(instancePath, 'instance.json'), 'utf-8')) as {
        serverConfig?: typeof serverConfig
      }
      serverConfig = raw.serverConfig
    } catch {
      // instance.json missing or unreadable
    }

    let eulaAccepted = Boolean(serverConfig?.eula)
    if (!eulaAccepted) {
      for (const candidate of [join(instancePath, 'server', 'eula.txt'), join(instancePath, 'eula.txt')]) {
        try {
          const content = await readFile(candidate, 'utf-8')
          if (/^\s*eula\s*=\s*true\s*$/im.test(content)) {
            eulaAccepted = true
            break
          }
        } catch {
          // ignore
        }
      }
    }

    let motd = serverConfig?.motd
    let maxPlayers = serverConfig?.maxPlayers
    let onlineMode = serverConfig?.onlineMode
    if (motd === undefined || maxPlayers === undefined || onlineMode === undefined) {
      for (const candidate of [
        join(instancePath, 'server', 'server.properties'),
        join(instancePath, 'server.properties'),
      ]) {
        try {
          const content = await readFile(candidate, 'utf-8')
          for (const line of content.split(/\r?\n/)) {
            const trimmed = line.trim()
            if (!trimmed || trimmed.startsWith('#')) continue
            const eq = trimmed.indexOf('=')
            if (eq <= 0) continue
            const k = trimmed.slice(0, eq).trim()
            const v = trimmed.slice(eq + 1).trim()
            if (k === 'motd' && motd === undefined && v) motd = v
            if (k === 'max-players' && maxPlayers === undefined) {
              const parsed = Number.parseInt(v, 10)
              if (Number.isFinite(parsed) && parsed > 0) maxPlayers = parsed
            }
            if (k === 'online-mode' && onlineMode === undefined) {
              onlineMode = v.toLowerCase() === 'true'
            }
          }
          break
        } catch {
          // ignore
        }
      }
    }

    const configDirs = ['config', 'defaultconfigs', 'kubejs', 'scripts', 'datapacks']
    let configFileCount = 0
    for (const dir of configDirs) {
      const stats = await this.computeDirectoryStats(join(instancePath, dir))
      configFileCount += stats.files
    }

    let localServerWorld: DedicatedRentalLocalMigrationSummary['localServerWorld']
    const serverWorldPath = join(instancePath, 'server', 'world')
    const serverWorldStat = await stat(serverWorldPath).catch(() => undefined)
    if (serverWorldStat?.isDirectory()) {
      const levelDat = await stat(join(serverWorldPath, 'level.dat')).catch(() => undefined)
      if (levelDat?.isFile()) {
        const stats = await this.computeDirectoryStats(serverWorldPath)
        localServerWorld = {
          path: serverWorldPath,
          name: 'world',
          sizeBytes: stats.bytes,
        }
      }
    }

    const saves: DedicatedRentalLocalMigrationSummary['saves'] = []
    const savesRoot = join(instancePath, 'saves')
    try {
      const entries = await readdir(savesRoot, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const saveDir = join(savesRoot, entry.name)
        const levelDat = await stat(join(saveDir, 'level.dat')).catch(() => undefined)
        if (!levelDat?.isFile()) continue
        const stats = await this.computeDirectoryStats(saveDir)
        saves.push({
          path: saveDir,
          name: entry.name,
          sizeBytes: stats.bytes,
        })
      }
      saves.sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      // no saves dir
    }

    return {
      hasServerConfig: Boolean(serverConfig || eulaAccepted || localServerWorld),
      eulaAccepted,
      ...(Array.isArray(serverConfig?.mods) ? { selectedModCount: serverConfig.mods.length } : {}),
      ...(motd ? { motd } : {}),
      ...(maxPlayers !== undefined ? { maxPlayers } : {}),
      ...(onlineMode !== undefined ? { onlineMode } : {}),
      configFileCount,
      ...(localServerWorld ? { localServerWorld } : {}),
      saves,
    }
  }

  async uploadDedicatedRentalWorld(input: {
    serviceId: string
    sourcePath: string
  }): Promise<DedicatedRentalWorldUploadResult> {
    await this.requireIdleWorld(input.serviceId)
    const sourceStat = await stat(input.sourcePath).catch(() => undefined)
    if (!sourceStat?.isDirectory()) {
      throw new DedicatedRentalApiError(422, 'world_source_not_found', 'Local world directory not found.')
    }
    const files = await this.collectWorldArchiveFiles(input.sourcePath)
    if (files.length === 0) {
      throw new DedicatedRentalApiError(422, 'world_source_empty', 'Local world directory has no files to upload.')
    }

    const tempDir = await mkdtemp(join(tmpdir(), 'xmcl-world-upload-'))
    const archivePath = join(tempDir, 'world.tar.gz')
    try {
      const archive = pack()
      const output = pipeline(archive, createGzip({ level: 3 }), createWriteStream(archivePath))
      output.catch(() => undefined)
      try {
        for (const file of files) {
          const st = await stat(file.source)
          const entry = archive.entry({
            name: file.target,
            size: st.size,
            mode: st.mode & 0o777,
            mtime: st.mtime,
          })
          await pipeline(createReadStream(file.source), entry)
        }
        archive.finalize()
        await output
      } catch (err) {
        archive.destroy(err as Error)
        await output.catch(() => undefined)
        throw err
      }

      const archiveBytes = await readFile(archivePath)
      const sha256 = createHash('sha256').update(archiveBytes).digest('hex')
      const sizeBytes = archiveBytes.byteLength

      const grant = await this.request<{
        uploadId: string
        uploadUrl: string
        headers?: Record<string, string>
      }>(
        `/v1/dedicated-rental/services/${encodeURIComponent(input.serviceId)}/world/upload/prepare`,
        {
          method: 'POST',
          body: { sha256, sizeBytes },
        },
      )

      const putHeaders: Record<string, string> = {
        'Content-Type': 'application/gzip',
        ...grant.headers,
      }
      if (!putHeaders['x-ms-blob-type'] && grant.uploadUrl.includes('.blob.core.windows.net')) {
        putHeaders['x-ms-blob-type'] = 'BlockBlob'
      }
      const uploadResp = await this.app.fetch(grant.uploadUrl, {
        method: 'PUT',
        headers: putHeaders,
        body: new Uint8Array(archiveBytes),
      })
      if (!uploadResp.ok) {
        throw new DedicatedRentalApiError(
          uploadResp.status,
          'world_upload_failed',
          `Failed to upload world archive (HTTP ${uploadResp.status})`,
        )
      }

      const service = await this.request<DedicatedRentalServiceRecord>(
        `/v1/dedicated-rental/services/${encodeURIComponent(input.serviceId)}/world/upload/commit`,
        {
          method: 'POST',
          body: { uploadId: grant.uploadId },
        },
      )

      return {
        service,
        sizeBytes,
        sha256,
        revisionId: service.canonical?.revisionId,
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  async deployInstanceToDedicatedRental(input: {
    serviceId: string
    instancePath: string
    onlineMode?: boolean
    motd?: string
    maxPlayers?: number
    selectedModPaths?: string[]
  }): Promise<DedicatedRentalDeployInstanceResult> {
    await this.requireIdleWorld(input.serviceId)
    const manifestService = await this.app.registry.getOrCreate(InstanceManifestService)
    const manifest = await manifestService.getInstanceManifest({
      path: input.instancePath,
      hashes: ['sha1', 'sha256'],
    })

    // Inherit local instance.serverConfig if caller did not explicitly pass values
    let inheritedMods = input.selectedModPaths
    let inheritedOnlineMode = input.onlineMode
    let inheritedMotd = input.motd
    let inheritedMaxPlayers = input.maxPlayers
    try {
      const raw = JSON.parse(await readFile(join(input.instancePath, 'instance.json'), 'utf-8')) as {
        serverConfig?: {
          mods?: string[]
          onlineMode?: boolean
          motd?: string
          maxPlayers?: number
        }
      }
      if (!inheritedMods && Array.isArray(raw.serverConfig?.mods) && raw.serverConfig.mods.length > 0) {
        inheritedMods = raw.serverConfig.mods
      }
      if (inheritedOnlineMode === undefined && typeof raw.serverConfig?.onlineMode === 'boolean') {
        inheritedOnlineMode = raw.serverConfig.onlineMode
      }
      if (!inheritedMotd && typeof raw.serverConfig?.motd === 'string' && raw.serverConfig.motd.trim()) {
        inheritedMotd = raw.serverConfig.motd.trim()
      }
      if (inheritedMaxPlayers === undefined && typeof raw.serverConfig?.maxPlayers === 'number' && raw.serverConfig.maxPlayers > 0) {
        inheritedMaxPlayers = raw.serverConfig.maxPlayers
      }
    } catch {
      // ignore unreadable instance.json
    }

    const usedLocalModSelection = Boolean(inheritedMods && inheritedMods.length > 0)

    // Detect client-only mods from local jar metadata + Modrinth server_side === 'unsupported'
    const [clientOnlyModPaths, clientOnlyModrinthProjectIds] = usedLocalModSelection
      ? [new Set<string>(), new Set<string>()]
      : await Promise.all([
          detectClientOnlyModPaths(input.instancePath, manifest.files).catch(() => new Set<string>()),
          this.resolveClientOnlyModrinthProjectIds(manifest.files),
        ])

    const plan = planLeanServerBundle(manifest.runtime, manifest.files, {
      clientOnlyModPaths,
      clientOnlyModrinthProjectIds,
      ...(usedLocalModSelection ? { selectedModPaths: inheritedMods } : {}),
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
          ...(typeof inheritedOnlineMode === 'boolean' ? { onlineMode: inheritedOnlineMode } : {}),
          ...(inheritedMotd?.trim() ? { motd: inheritedMotd.trim() } : {}),
          ...(typeof inheritedMaxPlayers === 'number' && inheritedMaxPlayers > 0
            ? { maxPlayers: inheritedMaxPlayers }
            : {}),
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
      usedLocalModSelection,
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
